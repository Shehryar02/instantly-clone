import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryRepository, DatabaseRepository } from '../lib/db/repository.js';
import { encryptCredentials, decryptCredentials } from '../lib/crypto/credentials.js';
import { createCampaign, updateCampaign, launchCampaign, assignLeadsToCampaign, previewLeadAssignment } from '../lib/campaigns/service.js';
import { runSchedulerTick } from '../lib/campaigns/scheduler.js';
import { classifyIncomingMessage, runReplyBounceWorker } from '../lib/campaigns/reply-worker.js';
import { sendWithRetry } from '../lib/email/transport.js';
import { pollViaGmail } from '../lib/email/gmail.js';

import { isHeartbeatStale } from '../lib/campaigns/worker-state.js';

const now = new Date('2026-12-02T12:00:00Z');
async function setup() {
  const repo = new InMemoryRepository({
    inboxes: [{ id: 'inbox', email: 'sender@example.com', status: 'active', daily_cap: 1 }],
    leads: [{ id: 'lead', email: 'lead@example.com', verification: 'Valid' }],
  });
  const { campaign } = await createCampaign({ name: 'Regression', physical_address: 'Office', inbox_ids: ['inbox'],
    timezone: 'UTC', window_start: '00:00', window_end: '23:59', min_delay_sec: 0, max_delay_sec: 0,
    sending_days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    sending_days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    steps: [{ subject: 'Hello', body: 'First' }, { body: 'Second' }, { body: 'Third' }] }, repo);
  await assignLeadsToCampaign(campaign.id, {}, repo, now);
  return { repo, campaign };
}

test('enrollment skip report names the unverified lead and a dry run does not enroll anyone', async () => {
  const repo = new InMemoryRepository({
    leads: [
      { id: 'ok', name: 'Ada', email: 'ada@example.com', verification: 'Valid' },
      { id: 'no', name: 'Bea', email: 'bea@example.com', verification: 'Unverified' },
    ],
  });
  const { campaign } = await createCampaign({
    name: 'Loop',
    physical_address: 'Office',
    steps: [{ subject: 'Hi', body: 'Hello' }, { body: 'Follow up' }],
  }, repo);
  const res = await assignLeadsToCampaign(campaign.id, {}, repo, now);
  assert.equal(res.added, 1);
  assert.equal(res.skipped.unverified_or_invalid, 1);
  assert.equal(res.skipped_leads.find((lead) => lead.email === 'bea@example.com').name, 'Bea');
  const preview = await previewLeadAssignment(campaign.id, {}, repo);
  assert.equal(preview.dry_run, true);
  assert.equal(preview.added, 0);
  assert.equal(preview.skipped.already_in_campaign, 1);
  assert.equal((await repo.getAll('campaign_leads')).length, 1);
});

test('step 1 is logged, the follow-up stays on the same thread, and a reply stops later sends', async () => {
  const { repo, campaign } = await setup();
  await launchCampaign(campaign.id, {}, repo);
  repo.tables.campaign_leads[0].next_send_at = "";
  const payloads = [];
  const sender = async (payload) => {
    payloads.push(payload);
    return { messageId: `<${payloads.length}@example.com>`, threadId: '<thread@example.com>' };
  };
  await runSchedulerTick({ repo, now, sender });
  let lead = (await repo.getAll('campaign_leads'))[0];
  assert.equal(lead.current_step, 1);
  assert.ok(lead.next_send_at);
  assert.equal((await repo.getAll('send_log')).filter((row) => row.event_type === 'sent').length, 1);
  const followAt = new Date(lead.next_send_at);
  await runSchedulerTick({ repo, now: followAt, sender, replyLookup: async () => null });
  lead = (await repo.getAll('campaign_leads'))[0];
  assert.equal(lead.current_step, 2);
  assert.equal(payloads[1].inReplyTo, '<1@example.com>');
  assert.equal(payloads[1].threadId, '<thread@example.com>');
  await runReplyBounceWorker({
    repo,
    now: followAt,
    poller: async () => [{ messageId: '<reply>', inReplyTo: '<2@example.com>', fromEmail: 'lead@example.com', text: 'Thanks, let us talk' }],
  });
  assert.equal((await repo.getAll('campaign_leads'))[0].status, 'replied');
  let extra = 0;
  await runSchedulerTick({
    repo,
    now: new Date(followAt.getTime() + 10 * 86_400_000),
    sender: async () => { extra += 1; return { messageId: '<no>' }; },
  });
  assert.equal(extra, 0);
});

test('worker heartbeat is stale when it is missing or older than a few minutes', () => {
  const at = Date.parse('2026-12-02T12:00:00Z');
  assert.equal(isHeartbeatStale(null, at), true);
  assert.equal(isHeartbeatStale({ updated_at: '2026-12-02T11:50:00Z' }, at), true);
  assert.equal(isHeartbeatStale({ updated_at: '2026-12-02T11:58:00Z' }, at), false);
});

test('removed follow-up steps do not survive a sequence edit', async () => {
  const { repo, campaign } = await setup();
  await updateCampaign(campaign.id, { steps: [{ subject: 'Hello', body: 'Only email' }] }, repo);
  assert.equal((await repo.getAll('campaign_steps')).length, 1);
});

test('scheduled campaigns start only after their persisted start time', async () => {
  const { repo, campaign } = await setup();
  await launchCampaign(campaign.id, { scheduled_at: '2099-01-01T12:00:00Z' }, repo);
  let sends = 0;
  const sender = async () => { sends++; return { messageId: '<sent>' }; };
  await runSchedulerTick({ repo, now, sender });
  assert.equal(sends, 0);
  await runSchedulerTick({ repo, now: new Date('2099-01-01T12:00:00Z'), sender });
  assert.equal(sends, 1);
  assert.equal((await repo.getAll('campaigns'))[0].status, 'running');
});

test('quoted unsubscribe footer and OOO history do not classify a positive reply', () => {
  assert.equal(classifyIncomingMessage({ text: 'Yes, send details.\n\nOn Monday you wrote:\nUnsubscribe: https://example.com' }).kind, 'reply');
  assert.equal(classifyIncomingMessage({ text: 'Please remove me.\n\nOn Monday you wrote:\nHello' }).kind, 'unsubscribe');
  assert.equal(classifyIncomingMessage({ text: 'Sounds good.\n> I am out of office' }).kind, 'reply');
});

test('stop_on_reply false preserves follow-ups without global warm suppression', async () => {
  const { repo, campaign } = await setup();
  repo.tables.campaigns[0].stop_on_reply = false;
  Object.assign(repo.tables.campaign_leads[0], { assigned_inbox_id: 'inbox', message_id: '<out>', status: 'in_progress' });
  await runReplyBounceWorker({ repo, now, poller: async () => [{ messageId: '<reply>', inReplyTo: '<out>', fromEmail: 'lead@example.com', text: 'Yes please' }] });
  assert.equal((await repo.getAll('suppression_list')).length, 0);
  assert.equal((await repo.getAll('campaign_leads'))[0].status, 'in_progress');
  assert.equal((await repo.getAll('send_log'))[0].campaign_id, campaign.id);
});

test('parallel scheduler ticks cannot send the same recipient twice', async () => {
  const { repo, campaign } = await setup();
  await launchCampaign(campaign.id, {}, repo);
  repo.tables.campaign_leads[0].next_send_at = "";
  repo.tables.campaign_leads[0].next_send_at = '';
  let sends = 0;
  let unblock;
  const barrier = new Promise((resolve) => { unblock = resolve; });
  const first = runSchedulerTick({ repo, now, sender: async () => { sends++; await barrier; return { messageId: '<out>' }; } });
  const second = await runSchedulerTick({ repo, now, sender: async () => { sends++; } });
  assert.equal(second.busy, true);
  unblock();
  await first;
  assert.equal(sends, 1);
  assert.equal((await repo.getAll('send_log')).filter((row) => row.event_type === 'sent').length, 1);
});

test('a timeout is reconciled only with positive Sent evidence and is never retransmitted', async () => {
  let sends = 0;
  const result = await sendWithRetry({}, {
    sender: async () => { sends++; throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT', attemptedMessageId: '<m>' }); },
    sentLookup: async () => null,
  });
  assert.equal(result.ok, false);
  assert.equal(result.uncertain, true);
  assert.equal(sends, 1);

  sends = 0;
  const reconciled = await sendWithRetry({}, {
    sender: async () => { sends++; throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT', attemptedMessageId: '<m>' }); },
    sentLookup: async () => ({ messageId: '<m>' }),
  });
  assert.equal(reconciled.ok, true);
  assert.equal(sends, 1);
});

test('DatabaseRepository email upsert preserves the canonical lead ID', async () => {
  const updated = [];
  const prisma = {
    lead: {
      findUnique: async () => ({ id: 'original', email: 'lead@example.com' }),
      update: async (args) => updated.push(args),
    },
  };
  const repo = new DatabaseRepository({ prisma });
  await repo._upsertRows('leads', [{ id: 'imported', email: 'LEAD@example.com', name: '=1+1' }], 'email');
  assert.equal(updated.length, 1);
  assert.equal(updated[0].where.id, 'original');
  assert.equal(updated[0].data.email, 'lead@example.com');
  assert.equal(updated[0].data.name, '=1+1');
});

test('inbox secrets are encrypted on write and decrypted on load', async () => {
  process.env.CREDENTIALS_ENCRYPTION_KEY = '11'.repeat(32);
  let stored = null;
  const prisma = {
    inbox: {
      findUnique: async () => null,
      create: async ({ data }) => { stored = data; },
      findMany: async () => [stored],
    },
    appendJournal: {
      findUnique: async () => null,
      create: async () => {},
    },
  };
  const repo = new DatabaseRepository({ prisma });
  await repo._upsertRows('inboxes', [{ id: 'inbox', email: 'a@example.com', credentials_json: { smtp_pass: 'secret-password' } }]);
  assert.equal(JSON.stringify(stored).includes('secret-password'), false);
  const loaded = await repo.getAll('inboxes');
  assert.equal(loaded[0].credentials_json.smtp_pass, 'secret-password');
  delete process.env.CREDENTIALS_ENCRYPTION_KEY;
});

test('shared inbox caps use a fixed UTC date across campaign timezones', async () => {
  const { repo, campaign } = await setup();
  await launchCampaign(campaign.id, {}, repo);
  repo.tables.campaign_leads[0].next_send_at = "";
  const other = structuredClone(repo.tables.campaigns[0]);
  Object.assign(other, { id: 'other', timezone: 'America/Los_Angeles' });
  repo.tables.campaigns[0].timezone = 'Asia/Karachi';
  repo.tables.campaigns.push(other);
  repo.tables.campaign_steps.push({ id: 'other-step', campaign_id: 'other', step_number: 1, subject: 'Hi', body: 'Hello' });
  repo.tables.leads.push({ id: 'second', email: 'second@example.com', verification: 'Valid' });
  repo.tables.campaign_leads.push({ id: 'second-cl', campaign_id: 'other', lead_id: 'second', status: 'pending', current_step: 0 });
  repo.tables.campaign_leads[0].next_send_at = '';
  let sends = 0;
  await runSchedulerTick({ repo, now: new Date('2026-12-02T01:00:00Z'), sender: async () => ({ messageId: `<${++sends}>` }) });
  assert.equal(sends, 1);
});

test('Gmail polling drains all pages before returning a checkpointable result', async () => {
  const pages = [];
  const gmailClient = { users: { messages: {
    list: async ({ pageToken }) => {
      pages.push(pageToken);
      return { data: pageToken ? { messages: [{ id: 'last' }] } : { messages: Array.from({ length: 100 }, (_, i) => ({ id: String(i) })), nextPageToken: 'page-2' } };
    },
    get: async ({ id }) => ({ data: { id, internalDate: String(now.getTime()), payload: { headers: [{ name: 'From', value: 'lead@example.com' }, { name: 'Message-ID', value: `<${id}>` }] } } }),
  } } };
  const messages = await pollViaGmail({ inbox: { email: 'sender@example.com' }, sinceDate: now.toISOString(), gmailClient });
  assert.equal(messages.length, 101);
  assert.deepEqual(pages, [undefined, 'page-2']);
});

test('failed send checkpoint cannot cause an automatic duplicate on retry', async () => {
  const { repo, campaign } = await setup();
  await launchCampaign(campaign.id, {}, repo);
  repo.tables.campaign_leads[0].next_send_at = "";
  repo.tables.campaign_leads[0].next_send_at = '';
  const flush = repo.flushBatch.bind(repo);
  repo.flushBatch = async () => { throw new Error('storage unavailable after delivery'); };
  let sends = 0;
  const sender = async () => ({ messageId: `<${++sends}>` });
  await assert.rejects(runSchedulerTick({ repo, now, sender }), /storage unavailable/);
  repo.flushBatch = flush;
  await runSchedulerTick({ repo, now, sender });
  assert.equal(sends, 1);
  assert.equal((await repo.getAll('campaign_leads'))[0].status, 'in_progress');
});

test('DatabaseRepository deleteWhere removes matching records by id', async () => {
  const deletedArgs = [];
  const prisma = {
    lead: {
      findMany: async () => [{ id: 'keep', email: 'keep@example.com' }, { id: 'remove', email: 'remove@example.com' }],
      deleteMany: async (args) => { deletedArgs.push(args); return { count: args.where.id.in.length }; },
    },
  };
  const repo = new DatabaseRepository({ prisma });
  const res = await repo._deleteWhere('leads', (lead) => lead.id === 'remove');
  assert.equal(res.deleted, 1);
  assert.deepEqual(deletedArgs[0], { where: { id: { in: ['remove'] } } });
});

test('xlsx import and export round-trip with patched SheetJS', async (t) => {
  const XLSX = await import('xlsx');
  const fsSync = await import('node:fs');
  XLSX.set_fs(fsSync);
  const { parseSpreadsheetFile, mapRowsToLeads, downloadSuppressionExcel } = await import('../lib/spreadsheet.js');
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
    { Name: 'Alice Smith', Business: 'Acme', Email: 'ALICE@EXAMPLE.COM', Verification: 'Valid' },
  ]), 'Sheet1');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });

  const parsed = await parseSpreadsheetFile({ name: 'leads.xlsx', arrayBuffer: async () => buf });
  assert.deepEqual(parsed.sheetNames, ['Sheet1']);
  const mapped = mapRowsToLeads(parsed.sheets.Sheet1.rows, {
    name: 'Name', business: 'Business', email: 'Email', verification: 'Verification',
  });
  assert.equal(mapped.length, 1);
  assert.equal(mapped[0].email, 'alice@example.com');
  assert.equal(mapped[0].verification, 'Valid');

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'outreach-xlsx-'));
  t.after(() => fs.rm(tmpDir, { recursive: true, force: true }));
  const outFile = path.join(tmpDir, 'suppression.xlsx');
  downloadSuppressionExcel([
    { email: 'warm@example.com', reason: 'warm_lead', lead_name: 'Warm', created_at: '2026-12-23T00:00:00Z' },
    { email: 'bounced@example.com', reason: 'bounced', lead_name: 'Bounce', created_at: '2026-12-23T00:00:00Z' },
  ], { filename: outFile });
  const exported = XLSX.read(await fs.readFile(outFile), { type: 'buffer' });
  assert.deepEqual(exported.SheetNames, ['Warm Leads', 'Suppressed Leads']);
  assert.equal(XLSX.utils.sheet_to_json(exported.Sheets['Warm Leads']).length, 1);
  assert.equal(XLSX.utils.sheet_to_json(exported.Sheets['Suppressed Leads']).length, 2);
});
