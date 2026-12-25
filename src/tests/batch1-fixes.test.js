import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { InMemoryRepository } from '../lib/db/repository.js';
import { testSendSchema } from '../lib/api/schemas.js';
import { sendTestEmail } from '../lib/campaigns/test-send.js';
import { deleteLeadsSafely } from '../lib/leads/delete.js';
import { classifyTestSendFailure, generateUuid } from '../lib/idempotency.js';

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

test('UX-01: generateUuid produces valid v4 UUIDs even without crypto.randomUUID (plain HTTP fallback)', () => {
  const originalCrypto = globalThis.crypto;
  // Normal environment
  assert.match(generateUuid(), UUID_V4_RE);

  // Plain HTTP browser where crypto.randomUUID is undefined but getRandomValues exists
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: {
      getRandomValues: (arr) => {
        for (let i = 0; i < arr.length; i += 1) arr[i] = (i * 37 + 13) & 0xff;
        return arr;
      },
    },
  });
  try {
    const httpUuid = generateUuid();
    assert.match(httpUuid, UUID_V4_RE);
  } finally {
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: originalCrypto,
    });
  }
});

test('UX-01: testSendSchema accepts to_email + request_id and rejects legacy { to } payload', () => {
  const valid = testSendSchema.safeParse({
    to_email: 'qa@example.com',
    request_id: generateUuid(),
    step_number: 1,
  });
  assert.equal(valid.success, true);

  const legacy = testSendSchema.safeParse({
    to: 'qa@example.com',
    step_number: 1,
  });
  assert.equal(legacy.success, false);
});

test('UX-01: sendTestEmail is idempotent per request_id and allows a new deliberate test with a new request_id', async () => {
  const prevOutbound = process.env.OUTBOUND_SENDING_ENABLED;
  const prevAllow = process.env.SEND_ALLOWLIST;
  process.env.OUTBOUND_SENDING_ENABLED = 'true';
  process.env.SEND_ALLOWLIST = 'qa@example.com';

  try {
    const inbox = {
      id: 'inb-1',
      email: 'sender@example.com',
      provider: 'smtp_imap',
      status: 'active',
      daily_cap: 30,
      hourly_cap: 10,
      timezone: 'UTC',
      sent_today: 0,
      sent_today_date: '',
      sent_this_hour: 0,
      sent_hour_key: '',
    };
    const campaign = { id: 'camp-1', name: 'Test Camp', per_inbox_daily_cap: 30 };
    const repo = new InMemoryRepository({ inboxes: [inbox], campaigns: [campaign] });

    let sendCalls = 0;
    const mockSender = async () => {
      sendCalls += 1;
      return { ok: true, messageId: `<msg-${sendCalls}@example.com>`, threadId: `thr-${sendCalls}` };
    };

    const req1 = generateUuid();
    const res1 = await sendTestEmail({
      repo,
      campaign,
      requestId: req1,
      sender: mockSender,
      payload: { inbox, to: 'qa@example.com', subject: '[TEST] Hello', text: 'Hi', html: '<p>Hi</p>' },
    });
    assert.equal(res1.ok, true);
    assert.equal(sendCalls, 1);

    // Retrying the exact same request_id must be blocked and must NOT call sender again
    await assert.rejects(
      () =>
        sendTestEmail({
          repo,
          campaign,
          requestId: req1,
          sender: mockSender,
          payload: { inbox, to: 'qa@example.com', subject: '[TEST] Hello', text: 'Hi', html: '<p>Hi</p>' },
        }),
      /already exists/i
    );
    assert.equal(sendCalls, 1);

    // A new deliberate test with a fresh request_id succeeds
    const req2 = generateUuid();
    const res2 = await sendTestEmail({
      repo,
      campaign,
      requestId: req2,
      sender: mockSender,
      payload: { inbox, to: 'qa@example.com', subject: '[TEST] Hello', text: 'Hi', html: '<p>Hi</p>' },
    });
    assert.equal(res2.ok, true);
    assert.equal(sendCalls, 2);
  } finally {
    if (prevOutbound === undefined) delete process.env.OUTBOUND_SENDING_ENABLED;
    else process.env.OUTBOUND_SENDING_ENABLED = prevOutbound;
    if (prevAllow === undefined) delete process.env.SEND_ALLOWLIST;
    else process.env.SEND_ALLOWLIST = prevAllow;
  }
});

test('UX-01: classifyTestSendFailure returns clear messages and preserves request_id only on uncertain/5xx errors', () => {
  const disabled = classifyTestSendFailure(400, {
    error: { code: 'bad_request', message: 'Outbound sending is disabled.' },
  });
  assert.match(disabled.message, /OUTBOUND_SENDING_ENABLED=true/i);
  assert.equal(disabled.shouldResetRequestId, true);

  const allowlist = classifyTestSendFailure(400, {
    error: { code: 'bad_request', message: 'Recipient x@y.com is blocked by SEND_ALLOWLIST' },
  });
  assert.match(allowlist.message, /SEND_ALLOWLIST/i);
  assert.equal(allowlist.shouldResetRequestId, true);

  const cap = classifyTestSendFailure(400, {
    error: { code: 'bad_request', message: 'Test-send inbox is inactive or has reached its sending limit' },
  });
  assert.match(cap.message, /sending cap/i);
  assert.equal(cap.shouldResetRequestId, true);

  const validation = classifyTestSendFailure(422, {
    error: { code: 'validation', message: 'Missing required template variables', fields: ['company'] },
  });
  assert.match(validation.message, /company/i);
  assert.equal(validation.shouldResetRequestId, true);

  const uncertain = classifyTestSendFailure(502, {
    error: { code: 'send_failed', message: 'Test delivery uncertain; reconcile before another attempt' },
  });
  assert.equal(uncertain.shouldResetRequestId, false);
});

test('UX-02: deleteLeadsSafely blocks leads in any launched campaign or with send history, allows draft/unassigned leads, suggests Suppression, and preserves suppression + send history', async () => {
  const repo = new InMemoryRepository({
    leads: [
      { id: 'l-safe', email: 'safe@example.com', name: 'Safe Lead' },
      { id: 'l-draft', email: 'draft@example.com', name: 'Draft Lead' },
      { id: 'l-running', email: 'running@example.com', name: 'Running Lead' },
      { id: 'l-paused', email: 'paused@example.com', name: 'Paused Lead' },
      { id: 'l-completed', email: 'done@example.com', name: 'Done Lead' },
      { id: 'l-history', email: 'emailed@example.com', name: 'Emailed Lead' },
    ],
    campaigns: [
      { id: 'c-draft', name: 'Never Launched', status: 'draft' },
      { id: 'c-run', name: 'Active Outreach', status: 'running' },
      { id: 'c-pause', name: 'Paused Outreach', status: 'paused' },
      { id: 'c-done', name: 'Finished Outreach', status: 'completed' },
    ],
    campaign_leads: [
      { id: 'cl-draft', campaign_id: 'c-draft', lead_id: 'l-draft', status: 'pending' },
      { id: 'cl-1', campaign_id: 'c-run', lead_id: 'l-running', status: 'in_progress' },
      { id: 'cl-2', campaign_id: 'c-pause', lead_id: 'l-paused', status: 'pending' },
      { id: 'cl-3', campaign_id: 'c-done', lead_id: 'l-completed', status: 'completed' },
    ],
    suppression_list: [
      { id: 'sup-1', email: 'safe@example.com', reason: 'unsubscribed' },
    ],
    send_log: [
      { id: 'log-1', campaign_id: 'c-done', lead_id: 'l-history', event_type: 'sent' },
    ],
  });

  const outcome = await deleteLeadsSafely(repo, [
    'l-safe',
    'l-draft',
    'l-running',
    'l-paused',
    'l-completed',
    'l-history',
  ]);
  assert.equal(outcome.deleted_count, 2);
  assert.equal(outcome.blocked_count, 4);
  assert.deepEqual(outcome.deleted_ids.sort(), ['l-draft', 'l-safe']);
  for (const item of outcome.blocked) {
    assert.match(item.reason, /Suppression/i);
  }
  assert.match(outcome.blocked.find((b) => b.id === 'l-running').reason, /Active Outreach/);
  assert.match(outcome.blocked.find((b) => b.id === 'l-paused').reason, /Paused Outreach/);
  assert.match(outcome.blocked.find((b) => b.id === 'l-completed').reason, /Finished Outreach/);
  assert.match(outcome.blocked.find((b) => b.id === 'l-history').reason, /send history/i);

  const remainingLeads = await repo.getAll('leads');
  assert.deepEqual(remainingLeads.map((l) => l.id).sort(), ['l-completed', 'l-history', 'l-paused', 'l-running']);

  // Draft campaign_lead cascaded; launched campaign_leads kept intact
  const remainingCl = await repo.getAll('campaign_leads');
  assert.deepEqual(remainingCl.map((c) => c.id).sort(), ['cl-1', 'cl-2', 'cl-3']);

  // Suppression list and send history MUST remain untouched
  assert.equal((await repo.getAll('suppression_list')).length, 1);
  assert.equal((await repo.getAll('send_log')).length, 1);
});

test('UX-06: CampaignWizardModal reuses savedCampaignId across Send test, Save draft, Launch, and reload', async () => {
  const src = await fs.readFile(
    path.join(process.cwd(), 'src/components/CampaignWizardModal.jsx'),
    'utf8'
  );
  assert.match(src, /const \[savedCampaignId, setSavedCampaignId\] = useState/);
  assert.match(src, /const effectiveCampaignId = editingCampaignId \|\| savedCampaignId/);
  assert.match(src, /if \(saved\.savedCampaignId\) setSavedCampaignId\(saved\.savedCampaignId\)/);
  assert.match(src, /saveWizardDraft\(\{\s*draft,\s*step,\s*savedCampaignId:\s*campId/);
  assert.match(src, /to_email:\s*cleaned/);
  assert.match(src, /request_id:\s*requestId/);
});
