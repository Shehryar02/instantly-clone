import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { InMemoryRepository } from '../lib/db/repository.js';
import { deleteLeadsSafely } from '../lib/leads/delete.js';
import { processUnsubscribe } from '../lib/campaigns/unsubscribe.js';
import { signUnsubscribeToken } from '../lib/crypto/tokens.js';
import { computeCampaignAnalytics } from '../lib/campaigns/analytics.js';

test('Side effect A: unsubscribe link still suppresses email even if lead was removed from workspace', async () => {
  const repo = new InMemoryRepository({
    leads: [{ id: 'lead-1', email: 'past@example.com', name: 'Past Lead' }],
    campaigns: [{ id: 'camp-1', name: 'Draft Camp', status: 'draft' }],
    campaign_leads: [{ id: 'cl-1', campaign_id: 'camp-1', lead_id: 'lead-1', status: 'pending' }],
    suppression_list: [],
    send_log: [],
  });

  // 1. Delete the lead (draft-only, no send history)
  const del = await deleteLeadsSafely(repo, ['lead-1']);
  assert.equal(del.deleted_count, 1);
  assert.equal((await repo.getAll('leads')).length, 0);
  assert.equal((await repo.getAll('campaign_leads')).length, 0);

  // 2. Recipient clicks an unsubscribe link later -> still suppressed
  const token = signUnsubscribeToken({ email: 'past@example.com', cid: 'camp-1', lid: 'lead-1', clid: 'cl-1' });
  const unsub = await processUnsubscribe(token, repo);
  assert.equal(unsub.ok, true);
  assert.equal(unsub.email, 'past@example.com');

  const suppressed = await repo.getAll('suppression_list');
  assert.equal(suppressed.length, 1);
  assert.equal(suppressed[0].email, 'past@example.com');
  assert.equal(suppressed[0].reason, 'unsubscribed');
});

test('Side effect B (Modified Option 1): completed campaign leads cannot be deleted, preserving past campaign analytics', async () => {
  const repo = new InMemoryRepository({
    leads: [{ id: 'lead-1', email: 'done@example.com', name: 'Done Lead' }],
    campaigns: [{ id: 'camp-1', name: 'Past Camp', status: 'completed' }],
    campaign_leads: [{ id: 'cl-1', campaign_id: 'camp-1', lead_id: 'lead-1', status: 'completed' }],
    send_log: [
      { id: 'log-1', campaign_id: 'camp-1', lead_id: 'lead-1', inbox_id: 'inb-1', event_type: 'sent' },
      { id: 'log-2', campaign_id: 'camp-1', lead_id: 'lead-1', inbox_id: 'inb-1', event_type: 'replied' },
    ],
    inboxes: [{ id: 'inb-1', email: 'sender@example.com' }],
  });

  const del = await deleteLeadsSafely(repo, ['lead-1']);
  assert.equal(del.deleted_count, 0);
  assert.equal(del.blocked_count, 1);
  assert.match(del.blocked[0].reason, /Suppression/i);

  const after = computeCampaignAnalytics('camp-1', {
    campaignLeads: await repo.getAll('campaign_leads'),
    sendLogs: await repo.getAll('send_log'),
    inboxes: await repo.getAll('inboxes'),
  });
  assert.equal(after.total_leads, 1);
  assert.equal(after.completed, 1);
  assert.equal(after.sent, 1);
  assert.equal(after.replied, 1);
  assert.equal(after.reply_rate_pct, 100);
});

test('Batch 2 (UX-03, UX-04, UX-05, UX-09, UX-10, UX-15): wizard validation, enrollment check, safe mode, skip reasons, review links, draft preservation, and discard copy', async () => {
  const wizardSrc = await fs.readFile(
    path.join(process.cwd(), 'src/components/CampaignWizardModal.jsx'),
    'utf8'
  );
  const dashSrc = await fs.readFile(
    path.join(process.cwd(), 'src/app/dashboard/page.jsx'),
    'utf8'
  );

  // UX-03 & UX-10: cross-step validation with focus + toast + Review jump buttons
  assert.match(wizardSrc, /validateSteps\(\[1, 2, 4\]/);
  assert.match(wizardSrc, /focusFieldById\(firstFieldId\)/);
  assert.match(wizardSrc, /Fix in Details/);
  assert.match(wizardSrc, /Review Leads/);

  // UX-04: enrollment failure blocks launch and throws clear error
  assert.match(wizardSrc, /if \(!enrollRes\.ok\)/);

  // UX-05: safe mode notice in Review, launch toast, and mobile top bar
  assert.match(wizardSrc, /Safe mode is active:/);
  assert.match(wizardSrc, /outboundSendingEnabled\s*\?\s*'Campaign launched\.'/);
  assert.match(dashSrc, /Safe mode/);

  // UX-09: skip reasons breakdown in plain language
  assert.match(wizardSrc, /unverified or invalid/);
  assert.match(wizardSrc, /on suppression list/);
  assert.match(wizardSrc, /already in another active campaign/);

  // UX-15: ref double-submit guard + Step 3 persistence + existing draft targeting preservation
  assert.match(wizardSrc, /submitBusyRef\.current/);
  assert.match(wizardSrc, /selectedLists,\s*verifiedOnly/);
  assert.match(wizardSrc, /loadedCampaign\.lead_filter_json/);
  assert.match(wizardSrc, /targetingDirty/);

  // Discard copy when Send test already saved a draft
  assert.match(wizardSrc, /the draft already saved by Send test will remain in Campaigns/);
});
