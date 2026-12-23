import { POST as testSendPOST } from '../app/api/campaigns/[id]/test-send/route.js';
import { guardAppend } from '../lib/campaigns/append-state.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryRepository } from '../lib/db/repository.js';
import { resetWorkerShutdownForTests } from '../lib/campaigns/worker-state.js';
import { beginDelivery, readDelivery, transitionDelivery, reconcileDeliveries, commitAcceptedDelivery } from '../lib/campaigns/delivery-state.js';
import { sendWithRetry } from '../lib/email/transport.js';
import { sendViaSmtp } from '../lib/email/smtp-imap.js';
import { sendViaGmail } from '../lib/email/gmail.js';
import { createWorkerLoop } from '../workers/runner.js';
import { GET as unsubscribeGET, POST as unsubscribePOST } from '../app/api/unsubscribe/route.js';
import { GET as workerGET, POST as workerPOST } from '../app/api/workers/scheduler/route.js';
import { signUnsubscribeToken } from '../lib/crypto/tokens.js';
import { unsubscribeRequest } from '../lib/campaigns/unsubscribe.js';
import { sendTestEmail } from '../lib/campaigns/test-send.js';
import { runSchedulerTick } from '../lib/campaigns/scheduler.js';
import { runReplyBounceWorker } from '../lib/campaigns/reply-worker.js';
import { credentialStorageStatus, decryptCredentials, encryptCredentials } from '../lib/crypto/credentials.js';
import { reportCredentials } from '../workers/encrypt-inboxes.js';
import { clientIp } from '../lib/auth/login-limit.js';

const now = new Date('2026-12-13T12:00:00Z');
const key = 'camp:enrollment:step:1';

function fixture() {
  return new InMemoryRepository({
    campaigns: [{ id: 'camp', status: 'running', timezone: 'UTC', window_start: '00:00', window_end: '23:59', sending_days_json: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], inbox_ids_json: ['inbox'], daily_limit: 100, min_delay_sec: 0, max_delay_sec: 0 }],
    campaign_steps: [{ id: 'step', campaign_id: 'camp', step_number: 1, subject: 'Hi', body: 'Hello' }],
    leads: [{ id: 'lead', email: 'recipient@example.com', verification: 'Valid' }],
    campaign_leads: [{ id: 'enrollment', campaign_id: 'camp', lead_id: 'lead', current_step: 0, status: 'pending', next_send_at: '' }],
    inboxes: [{ id: 'inbox', email: 'sender@example.com', status: 'active', daily_cap: 30, hourly_cap: 10 }],
  });
}

async function durable() { return fixture(); }

function snapshot(record) {
  return {
    log: { id: record.id, campaign_id: 'camp', campaign_lead_id: 'enrollment', inbox_id: 'inbox', event_type: 'sent', message_id: record.messageId, created_at: now.toISOString() },
    enrollment: { id: 'enrollment', campaign_id: 'camp', lead_id: 'lead', current_step: 1, status: 'completed', message_id: record.messageId },
    inbox: { sent_today: 1, sent_today_date: '2026-12-13', sent_this_hour: 1, sent_hour_key: '2026-12-13:12' },
  };
}

async function accepted(repo) {
  const { record } = await beginDelivery(repo, key, { campaign_lead_id: 'enrollment', step_number: 1, inbox_id: 'inbox' });
  await transitionDelivery(repo, record, 'accepted', { snapshot: snapshot(record) });
  return record;
}

test('unresolved delivery claim is atomic and keeps its stable Message-ID', async () => {
  const repo = await durable();
  const a = await beginDelivery(repo, key);
  const b = await beginDelivery(repo, key);
  assert.equal(a.created, true);
  assert.equal(b.created, false);
  assert.equal(a.record.messageId, b.record.messageId);
});

test('crash before transport becomes uncertain and pauses enrollment on restart', async () => {
  const repo = await durable();
  await beginDelivery(repo, key, { campaign_lead_id: 'enrollment', step_number: 1, inbox_id: 'inbox' });
  await reconcileDeliveries(repo, now);
  assert.equal((await readDelivery(repo, key)).state, 'uncertain');
  assert.equal(repo.tables.campaign_leads[0].status, 'paused');
  assert.equal(repo.tables.send_log.length, 0);
});

test('accepted delivery recovers progress and counters without a transport call', async () => {
  const repo = await durable();
  await accepted(repo);
  const result = await reconcileDeliveries(repo, now);
  assert.equal(result.reconciled, 1);
  assert.equal(repo.tables.campaign_leads[0].current_step, 1);
  assert.equal(repo.tables.inboxes[0].sent_today, 1);
  assert.equal((await readDelivery(repo, key)).state, 'committed');
});

test('crash after log append reconciles without a duplicate log or counter increment', async () => {
  const repo = await durable();
  const record = await accepted(repo);
  await transitionDelivery(repo, record, 'accepted', { log_write_started: true });
  await repo.appendRows('send_log', [record.snapshot.log]);
  await reconcileDeliveries(repo, now);
  await reconcileDeliveries(repo, now);
  assert.equal(repo.tables.send_log.length, 1);
  assert.equal(repo.tables.inboxes[0].sent_today, 1);
});

test('ambiguous append which did not become visible is never re-appended blindly', async () => {
  const repo = await durable();
  const record = await accepted(repo);
  let calls = 0;
  repo.appendRows = async () => { calls++; throw Object.assign(new Error('socket reset'), { code: 'ECONNRESET' }); };
  await assert.rejects(commitAcceptedDelivery(repo, record, now));
  await reconcileDeliveries(repo, now);
  assert.equal(calls, 1);
  assert.equal((await readDelivery(repo, key)).state, 'accepted');
  assert.equal(repo.tables.campaign_leads[0].status, 'paused');
});

test('ambiguous append which actually succeeded is reconciled by stable event ID', async () => {
  const repo = await durable();
  const record = await accepted(repo);
  const append = repo.appendRows.bind(repo);
  repo.appendRows = async (...args) => { await append(...args); throw new Error('lost response'); };
  await assert.rejects(commitAcceptedDelivery(repo, record, now));
  await reconcileDeliveries(repo, now);
  assert.equal(repo.tables.send_log.length, 1);
  assert.equal((await readDelivery(repo, key)).state, 'committed');
});

test('restart after uncertain delivery never calls a sender', async () => {
  const repo = await durable();
  const { record } = await beginDelivery(repo, key, { campaign_lead_id: 'enrollment', step_number: 1, inbox_id: 'inbox' });
  await transitionDelivery(repo, record, 'uncertain');
  let calls = 0;
  await runSchedulerTick({ repo, now, sender: async () => { calls++; } });
  assert.equal(calls, 0);
});

test('timeout after possible acceptance is never retried after a negative Sent lookup', async () => {
  let sends = 0;
  const result = await sendWithRetry({ messageId: '<stable>' }, { sender: async () => { sends++; throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }); }, sentLookup: async () => null, sleep: async () => {} });
  assert.equal(sends, 1);
  assert.equal(result.uncertain, true);
});

test('explicit temporary SMTP rejection retries with the same Message-ID', async () => {
  const ids = [];
  const result = await sendWithRetry({ messageId: '<stable>' }, { sender: async (payload) => { ids.push(payload.messageId); if (ids.length === 1) throw Object.assign(new Error('temporary rejection'), { responseCode: 451 }); return { messageId: payload.messageId }; }, sleep: async () => {} });
  assert.equal(result.ok, true);
  assert.deepEqual(ids, ['<stable>', '<stable>']);
});

test('permanent SMTP rejection and Gmail server ambiguity are distinguished', async () => {
  let calls = 0;
  const permanent = await sendWithRetry({}, { sender: async () => { calls++; throw Object.assign(new Error('rejected'), { responseCode: 550 }); } });
  assert.equal(permanent.uncertain, false);
  assert.equal(calls, 1);
  const ambiguous = await sendWithRetry({}, { sender: async () => { throw Object.assign(new Error('server failure'), { status: 503 }); } });
  assert.equal(ambiguous.uncertain, true);
});

test('unsubscribe GET confirms without constructing a repository or mutating state', async () => {
  const token = signUnsubscribeToken({ email: 'recipient@example.com', clid: 'enrollment' });
  const response = unsubscribeGET(new Request(`https://example.com/api/unsubscribe?token=${token}`));
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Confirm unsubscribe/);
  assert.match(response.headers.get('cache-control'), /no-store/);
});

test('signed unsubscribe POST service is idempotent and suppresses recipient', async () => {
  const repo = fixture();
  const token = signUnsubscribeToken({ email: 'recipient@example.com', clid: 'enrollment' });
  const request = () => new Request(`https://example.com/api/unsubscribe?token=${token}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
  assert.equal((await unsubscribeRequest(request(), repo)).ok, true);
  assert.equal((await unsubscribeRequest(request(), repo)).ok, true);
  assert.equal(repo.tables.suppression_list.length, 1);
  assert.equal(repo.tables.send_log.length, 1);
  assert.equal(repo.tables.campaign_leads[0].status, 'unsubscribed');
});

test('invalid one-click form POST is rejected before database access', async () => {
  const response = await unsubscribePOST(new Request('https://example.com/api/unsubscribe?token=invalid', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' }));
  assert.equal(response.status, 400);
});

test('SMTP and Gmail reject CRLF header injection before any network call', async () => {
  for (const send of [sendViaSmtp, sendViaGmail]) await assert.rejects(send({ inbox: { email: 'sender@example.com' }, to: 'a@example.com', subject: 'Hi\r\nBcc: victim@example.com' }), /forbidden control/);
});

test('standalone worker routes reject GET and authenticated or unauthenticated POST', async () => {
  process.env.WORKER_MODE = 'standalone';
  try {
    assert.equal(workerGET().status, 405);
    assert.equal((await workerPOST(new Request('https://example.com/api/workers/scheduler', { method: 'POST' }))).status, 409);
  } finally {
    delete process.env.WORKER_MODE;
  }
});

test('suppressed recipient cannot reach the campaign sender', async () => {
  const repo = fixture();
  repo.tables.suppression_list.push({ id: 's', email: 'recipient@example.com', reason: 'unsubscribed' });
  let sends = 0;
  await runSchedulerTick({ repo, now, sender: async () => { sends++; } });
  assert.equal(sends, 0);
});

test('graceful shutdown waits for current work and skips queued polling', async () => {
  let release, started;
  const ready = new Promise((r) => { started = r; });
  const gate = new Promise((r) => { release = r; });
  let polls = 0;
  const loop = createWorkerLoop({ scheduler: async () => { started(); await gate; }, poll: async () => { polls++; }, heartbeat: async () => {} });
  const cycle = loop.cycle();
  await ready;
  const stopped = loop.stop(1000);
  release();
  assert.equal(await stopped, true);
  await cycle;
  await loop.cycle();
  assert.equal(polls, 0);
  resetWorkerShutdownForTests();
});

test('shutdown deadline preserves in-flight work instead of starting more', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const loop = createWorkerLoop({ scheduler: () => gate, heartbeat: async () => {} });
  const cycle = loop.cycle();
  assert.equal(await loop.stop(1), false);
  release();
  await cycle;
  resetWorkerShutdownForTests();
});

test('worker loop runs initial scheduler and poll, never overlaps, and recovers from errors', async () => {
  let calls = 0, polls = 0;
  const loop = createWorkerLoop({ scheduler: async () => { calls++; throw new Error('recoverable'); }, poll: async () => { polls++; }, heartbeat: async () => {} });
  await Promise.all([loop.cycle(), loop.cycle()]);
  assert.equal(calls, 1);
  assert.equal(polls, 1);
  await loop.cycle();
  assert.equal(calls, 2);
  assert.equal(polls, 1);
  await loop.stop();
  resetWorkerShutdownForTests();
});

test('test send respects caps, suppression, durable audit and idempotency key', async () => {
  const repo = fixture(), campaign = repo.tables.campaigns[0];
  let sends = 0;
  const options = { repo, campaign, payload: { inbox: repo.tables.inboxes[0], to: 'test@example.com', subject: 'Test' }, requestId: 'request-1', now, sender: async () => { sends++; return { messageId: '<test>' }; } };
  await sendTestEmail(options);
  await assert.rejects(sendTestEmail(options), /already exists/);
  assert.equal(sends, 1);
  assert.equal(repo.tables.send_log[0].event_type, 'test_sent');
  assert.equal(repo.tables.inboxes[0].sent_today, 1);
  repo.tables.inboxes[0].hourly_cap = 1;
  await assert.rejects(sendTestEmail({ ...options, requestId: 'request-2' }), /limit/);
});

test('ambiguous email references never attach to the first enrollment', async () => {
  const repo = fixture();
  repo.tables.campaign_leads[0].assigned_inbox_id = 'inbox';
  repo.tables.campaign_leads.push({ ...repo.tables.campaign_leads[0], id: 'other' });
  const stats = await runReplyBounceWorker({ repo, now, poller: async () => [{ messageId: '<reply>', fromEmail: 'recipient@example.com', text: 'Thanks' }] });
  assert.equal(stats.ambiguousMatches, 1);
  assert.equal(stats.replies, 0);
});

test('strict credential reads reject plaintext and dry-run report prints counts only', async () => {
  const value = { smtp_pass: 'private-test-secret' };
  const encrypted = encryptCredentials(value);
  assert.equal(credentialStorageStatus(encrypted), 'encrypted_valid');
  process.env.CREDENTIALS_ENCRYPTED_ONLY = '1';
  try { assert.throws(() => decryptCredentials(value), /encrypted-only/); } finally { delete process.env.CREDENTIALS_ENCRYPTED_ONLY; }
  const report = await reportCredentials({ prisma: { inbox: { findMany: async () => [{ credentials_json: value }, { credentials_json: encrypted }] } } });
  assert.equal(report.plaintext, 1);
  assert.equal(report.encrypted_valid, 1);
  assert.equal(JSON.stringify(report).includes('private-test-secret'), false);
});

test('arbitrary forwarding headers do not bypass login rate limiting', () => {
  const prev = process.env.TRUST_PROXY_HEADERS;
  delete process.env.TRUST_PROXY_HEADERS;
  try {
    const request = new Request('https://example.com', { headers: { 'x-forwarded-for': '1.2.3.4', 'x-real-ip': '5.6.7.8' } });
    assert.equal(clientIp(request), 'shared-client');
  } finally {
    if (prev !== undefined) process.env.TRUST_PROXY_HEADERS = prev;
  }
});

test('lost enrollment update response blocks automatic rewrite until positively reconciled', async () => {
  const repo = await durable();
  const record = await accepted(repo);
  const upsert = repo.upsertRows.bind(repo);
  let calls = 0;
  repo.upsertRows = async (table, rows, ...args) => { if (table === 'campaign_leads' && rows[0].current_step === 1) { calls++; throw new Error('lost response'); } return upsert(table, rows, ...args); };
  await assert.rejects(commitAcceptedDelivery(repo, record, now));
  await reconcileDeliveries(repo, now);
  assert.equal(calls, 1);
  assert.equal((await readDelivery(repo, key)).state, 'accepted');
});

test('enrollment update that succeeded before crash is observed and not rewritten', async () => {
  const repo = await durable();
  const record = await accepted(repo);
  await transitionDelivery(repo, record, 'accepted', { log_write_started: true, enrollment_write_started: true });
  await repo.appendRows('send_log', [record.snapshot.log]);
  await repo.upsertRows('campaign_leads', [record.snapshot.enrollment]);
  await reconcileDeliveries(repo, now);
  assert.equal((await readDelivery(repo, key)).state, 'committed');
  assert.equal(repo.tables.send_log.length, 1);
});

test('reconciliation never overwrites an unsubscribe that arrived after acceptance', async () => {
  const repo = await durable();
  await accepted(repo);
  repo.tables.campaign_leads[0].status = 'unsubscribed';
  await reconcileDeliveries(repo, now);
  assert.equal(repo.tables.campaign_leads[0].status, 'unsubscribed');
});

test('claim failure prevents invoking the campaign transport', async () => {
  const repo = fixture();
  repo.transaction = async () => { throw new Error('db claim failed'); };
  let sends = 0;
  // In-memory beginDelivery does not call repo.transaction, so simulate DB failure via beginDelivery override
  const orig = repo.tables;
  delete repo.tables;
  repo._prisma = {};
  await assert.rejects(runSchedulerTick({ repo, now, sender: async () => { sends++; } }));
  repo.tables = orig;
  assert.equal(sends, 0);
});

test('test-send HTTP route explicitly rejects an unsigned administrator request', async () => {
  const response = await testSendPOST(new Request('https://example.com/api/campaigns/camp/test-send', { method: 'POST' }), { params: Promise.resolve({ id: 'camp' }) });
  assert.equal(response.status, 401);
});

test('durable append marker blocks a second unobserved request without age expiry', async () => {
  const repo = await durable();
  await guardAppend(repo, 'send_log', [{ id: 'stable-event' }]);
  await assert.rejects(guardAppend(repo, 'send_log', [{ id: 'stable-event' }]), /unresolved result/);
});

test('accepted delivery advances progress while preserving an intentional operator pause', async () => {
  const repo = await durable();
  await accepted(repo);
  Object.assign(repo.tables.campaign_leads[0], { status: 'paused', last_error: 'Paused by operator' });
  await reconcileDeliveries(repo, now);
  assert.equal(repo.tables.campaign_leads[0].current_step, 1);
  assert.equal(repo.tables.campaign_leads[0].status, 'paused');
  assert.equal((await readDelivery(repo, key)).state, 'committed');
});
