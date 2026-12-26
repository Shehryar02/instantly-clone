import test from 'node:test';
import assert from 'node:assert/strict';
import { handleTestInbox } from '../app/api/inboxes/test/route.js';
import { hashPassword, signSession, verifyPassword, verifySessionToken } from '../lib/auth/session.js';
import { handleLogin } from '../app/api/auth/login/route.js';
import { resetLoginLimits } from '../lib/auth/login-limit.js';
import { verifyCronAuth } from '../lib/api/auth.js';
import { getEnv, resetEnvCache } from '../lib/env.js';
import { classifyIncomingMessage, runReplyBounceWorker } from '../lib/campaigns/reply-worker.js';
import { inboxDayKey, inboxHourKey, runSchedulerTick } from '../lib/campaigns/scheduler.js';
import { InMemoryRepository } from '../lib/db/repository.js';
import { launchCampaign, resumeCampaign, stopCampaign } from '../lib/campaigns/service.js';
import { classifyLeadRows } from '../lib/leads/import.js';

function request(headers = {}) {
  return { headers: { get: (name) => headers[name.toLowerCase()] || '' } };
}

test('session cookie rejects a missing or bad token and accepts a signed one', () => {
  assert.equal(verifySessionToken(''), null);
  assert.equal(verifySessionToken('not-a-token'), null);
  assert.ok(verifySessionToken(signSession()));
});

test('password hashing uses unique salts and login verifies email + password with rate limiting', async () => {
  resetLoginLimits();
  const h1 = hashPassword('correct-horse-battery');
  const h2 = hashPassword('correct-horse-battery');
  assert.notEqual(h1, h2);
  assert.equal(verifyPassword('correct-horse-battery', h1), true);
  assert.equal(verifyPassword('wrong-password', h1), false);

  const user = { id: 'u1', email: 'admin@example.com', password_hash: h1, role: 'admin' };
  const findUser = async (email) => (email === user.email ? user : null);
  const makeReq = (body) => new Request('https://example.com/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

  const okRes = await handleLogin(makeReq({ email: 'ADMIN@example.com', password: 'correct-horse-battery' }), { findUser });
  assert.equal(okRes.status, 200);
  assert.match(okRes.headers.get('set-cookie') || '', /of_session=/);

  for (let i = 0; i < 5; i++) {
    const badRes = await handleLogin(makeReq({ email: 'admin@example.com', password: 'wrong' }), { findUser });
    assert.equal(badRes.status, 401);
  }
  const limitedRes = await handleLogin(makeReq({ email: 'admin@example.com', password: 'correct-horse-battery' }), { findUser });
  assert.equal(limitedRes.status, 429);
  resetLoginLimits();
});

test('inbox test connection endpoint verifies saved or unsaved mailbox without sending', async () => {
  const repo = new InMemoryRepository({
    inboxes: [{ id: 'i1', email: 'sender@example.com', provider: 'smtp_imap', credentials_json: { smtp_host: 'smtp.example.com' } }],
  });
  let tested = null;
  const tester = async (inbox) => {
    tested = inbox;
    return { ok: true, provider: inbox.provider, details: 'SMTP and IMAP verified' };
  };
  const savedRes = await handleTestInbox(new Request('https://example.com/api/inboxes/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'i1' }),
  }), { repo, tester });
  assert.equal(savedRes.status, 200);
  assert.equal(tested.email, 'sender@example.com');

  const missingRes = await handleTestInbox(new Request('https://example.com/api/inboxes/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'missing' }),
  }), { repo, tester });
  assert.equal(missingRes.status, 404);
});

test('cron auth rejects a missing secret and a wrong bearer', () => {
  getEnv();
  const previous = process.env.CRON_SECRET;
  delete process.env.CRON_SECRET;
  resetEnvCache();
  const missing = verifyCronAuth(request({ authorization: 'Bearer something' }));
  assert.equal(missing.status, 401);
  process.env.CRON_SECRET = previous;
  resetEnvCache();
  const wrong = verifyCronAuth(request({ authorization: 'Bearer wrong' }));
  assert.equal(wrong.status, 401);
  const ok = verifyCronAuth(request({ authorization: `Bearer ${previous}` }));
  assert.equal(ok, null);
});

test('bounce classification separates hard and soft failures', () => {
  const hard = classifyIncomingMessage({
    fromEmail: 'mailer-daemon@example.com',
    subject: 'Undeliverable',
    text: '550 5.1.1 user unknown',
    headers: {},
  });
  assert.equal(hard.kind, 'bounce');
  assert.equal(hard.bounceClass, 'hard');

  const soft = classifyIncomingMessage({
    fromEmail: 'mailer-daemon@example.com',
    subject: 'Delivery delayed',
    text: '450 4.2.2 mailbox full',
    headers: { 'content-type': 'multipart/report; report-type=delivery-status' },
  });
  assert.equal(soft.bounceClass, 'soft');
});

test('the third soft bounce pauses the lead and does not suppress', async () => {
  const repo = new InMemoryRepository({
    campaigns: [{ id: 'c1', status: 'running', stop_on_bounce: true }],
    leads: [{ id: 'l1', email: 'a@b.com', verification: 'Valid' }],
    inboxes: [{ id: 'i1', email: 'from@b.com', status: 'active', provider: 'smtp_imap', credentials_json: {} }],
    campaign_leads: [{ id: 'cl1', campaign_id: 'c1', lead_id: 'l1', assigned_inbox_id: 'i1', status: 'in_progress', current_step: 1, message_id: '<m1>', soft_bounce_count: 2 }],
    suppression_list: [],
    send_log: [],
  });
  await runReplyBounceWorker({
    repo,
    poller: async () => [{
      messageId: '<bounce-3>',
      fromEmail: 'mailer-daemon@example.com',
      subject: 'Delivery delayed',
      text: '450 4.2.2 mailbox full for a@b.com',
      inReplyTo: '<m1>',
      references: [],
      headers: { 'content-type': 'multipart/report; report-type=delivery-status' },
    }],
  });
  const { campaign_leads, suppression_list } = await repo.loadTables(['campaign_leads', 'suppression_list']);
  assert.equal(campaign_leads[0].status, 'paused');
  assert.equal(campaign_leads[0].soft_bounce_count, 3);
  assert.equal(suppression_list.length, 0);
});

function sendingCampaign(inboxPatch = {}) {
  return {
    campaigns: [{
      id: 'camp-1', name: 'Cap', status: 'running', inbox_ids_json: ['inb-1'], per_inbox_daily_cap: 30,
      rotation_rule: 'round_robin', timezone: 'UTC', timezone_mode: 'fixed',
      sending_days_json: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      window_start: '00:00', window_end: '23:59', daily_limit: 50, min_delay_sec: 0, max_delay_sec: 0,
      bounce_threshold_pct: 100, physical_address: '1 Main', rr_cursor: 0,
    }],
    campaign_steps: [{ id: 's1', campaign_id: 'camp-1', step_number: 1, delay_days_min: 0, delay_days_max: 0, subject: 'Hi', body: 'Hello', variants_json: [] }],
    leads: [
      { id: 'lead-1', name: 'Ann', first_name: 'Ann', email: 'ann@ex.com', verification: 'Valid', business: 'A' },
      { id: 'lead-2', name: 'Ben', first_name: 'Ben', email: 'ben@ex.com', verification: 'Valid', business: 'B' },
    ],
    inboxes: [{
      id: 'inb-1', email: 'sender@ex.com', status: 'active', provider: 'smtp_imap', credentials_json: {},
      daily_cap: 30, hourly_cap: 1, timezone: 'UTC', sent_today: 0, sent_today_date: '', sent_this_hour: 0, sent_hour_key: '',
      ...inboxPatch,
    }],
    campaign_leads: [],
    suppression_list: [],
    send_log: [],
  };
}

test('hourly cap blocks a second send in the same hour', async () => {
  const now = new Date('2026-12-02T15:00:00.000Z');
  const repo = new InMemoryRepository(sendingCampaign({
    sent_this_hour: 1,
    sent_hour_key: inboxHourKey({ timezone: 'UTC' }, now),
    hourly_cap: 1,
  }));
  const { assignLeadsToCampaign } = await import('../lib/campaigns/service.js');
  await assignLeadsToCampaign('camp-1', {}, repo, now);
  let sent = 0;
  const stats = await runSchedulerTick({ repo, now, sender: async () => ({ messageId: `<${++sent}>` }), rng: () => 0, replyLookup: async () => null });
  assert.equal(stats.sent, 0);
});

test('inbox daily count resets at midnight in the inbox timezone', async () => {
  const now = new Date('2026-12-02T03:30:00.000Z');
  const inbox = { timezone: 'America/New_York' };
  assert.equal(inboxDayKey(inbox, now), '2026-12-01');
  const repo = new InMemoryRepository(sendingCampaign({
    timezone: 'America/New_York',
    daily_cap: 5,
    sent_today: 5,
    sent_today_date: '2026-12-01',
    hourly_cap: 10,
  }));
  const { assignLeadsToCampaign } = await import('../lib/campaigns/service.js');
  await assignLeadsToCampaign('camp-1', {}, repo, now);
  const stats = await runSchedulerTick({ repo, now, sender: async () => ({ messageId: '<x>' }), rng: () => 0, replyLookup: async () => null });
  assert.equal(stats.sent, 0);
  const { inboxes } = await repo.loadTables(['inboxes']);
  assert.equal(inboxes[0].sent_today, 5);
});

test('stop ends the campaign and resume is rejected', async () => {
  const repo = new InMemoryRepository({
    campaigns: [{ id: 'camp-1', status: 'running', name: 'Stop me' }],
    campaign_leads: [{ id: 'cl1', campaign_id: 'camp-1', lead_id: 'l1', status: 'pending' }, { id: 'cl2', campaign_id: 'camp-1', lead_id: 'l2', status: 'in_progress' }],
  });
  await stopCampaign('camp-1', repo);
  const tables = await repo.loadTables(['campaigns', 'campaign_leads']);
  assert.equal(tables.campaigns[0].status, 'stopped');
  assert.ok(tables.campaign_leads.every((row) => row.status === 'stopped'));
  await assert.rejects(() => resumeCampaign('camp-1', repo), /stopped/);
});

test('launch preflight names the lead and the missing variable', async () => {
  const repo = new InMemoryRepository({
    campaigns: [{
      id: 'camp-1', status: 'draft', inbox_ids_json: ['inb-1'], physical_address: '1 Main St',
      sending_days_json: ['Mon'], window_start: '09:00', window_end: '17:00', min_delay_sec: 1, max_delay_sec: 2, daily_limit: 10, per_inbox_daily_cap: 10, bounce_threshold_pct: 4, timezone: 'UTC',
    }],
    campaign_steps: [{ id: 's1', campaign_id: 'camp-1', step_number: 1, subject: 'Hi {{first_name}}', body: 'Body', variants_json: [] }],
    campaign_leads: [{ id: 'cl1', campaign_id: 'camp-1', lead_id: 'l1', status: 'pending' }],
    leads: [{ id: 'l1', email: 'no-name@ex.com', name: '', first_name: '', verification: 'Valid' }],
    inboxes: [{ id: 'inb-1', email: 'sender@ex.com', status: 'active' }],
  });
  await assert.rejects(() => launchCampaign('camp-1', {}, repo), (error) => {
    assert.equal(error.code, 'preflight');
    assert.equal(error.fields[0].email, 'no-name@ex.com');
    assert.equal(error.fields[0].variable, 'first_name');
    return true;
  });
});

test('import dedupe collapses email case', () => {
  const { accepted, rejected } = classifyLeadRows([
    { email: 'A@x.com', name: 'A' },
    { email: 'a@x.com', name: 'B' },
    { email: 'not-an-email', name: 'C' },
  ]);
  assert.equal(accepted.length, 1);
  assert.equal(accepted[0].email, 'a@x.com');
  assert.equal(rejected.length, 2);
});

test('follow-up does not send when a reply is found or the check throws', async () => {
  const now = new Date('2026-12-02T15:00:00.000Z');
  const seed = sendingCampaign({ hourly_cap: 10, daily_cap: 30 });
  seed.campaign_steps.push({ id: 's2', campaign_id: 'camp-1', step_number: 2, delay_days_min: 0, delay_days_max: 0, delay_hours_min: 0, delay_hours_max: 0, subject: '', body: 'Again', variants_json: [] });
  seed.campaign_leads = [{
    id: 'cl1', campaign_id: 'camp-1', lead_id: 'lead-1', status: 'in_progress', current_step: 1,
    assigned_inbox_id: 'inb-1', next_send_at: now.toISOString(), message_id: '<m1>', thread_id: '<m1>',
  }];
  const repo = new InMemoryRepository(seed);
  let sent = 0;
  const found = await runSchedulerTick({ repo, now, sender: async () => { sent += 1; return { messageId: '<n>' }; }, rng: () => 0, replyLookup: async () => ({ messageId: '<reply>' }) });
  assert.equal(found.sent, 0);
  assert.equal(sent, 0);
  const after = await repo.loadTables(['campaign_leads']);
  assert.equal(after.campaign_leads[0].status, 'replied');

  after.campaign_leads[0].status = 'in_progress';
  await repo.upsertRows('campaign_leads', after.campaign_leads);
  const failed = await runSchedulerTick({ repo, now, sender: async () => { sent += 1; return { messageId: '<n>' }; }, rng: () => 0, replyLookup: async () => { throw new Error('imap down'); } });
  assert.equal(failed.sent, 0);
  assert.equal(sent, 0);
});

test('SEND_ALLOWLIST blocks non-allowlisted recipients at lowest send functions, test sends, and campaigns', async () => {
  const { assertRecipientAllowed } = await import('../lib/campaigns/sending-policy.js');
  const { sendViaSmtp } = await import('../lib/email/smtp-imap.js');
  const { sendViaGmail } = await import('../lib/email/gmail.js');
  const { dispatchSend, sendWithRetry } = await import('../lib/email/transport.js');
  const { sendTestEmail } = await import('../lib/campaigns/test-send.js');

  process.env.SEND_ALLOWLIST = 'allowed1@example.com, Allowed2@Example.com ';
  try {
    assert.doesNotThrow(() => assertRecipientAllowed('ALLOWED1@example.com'));
    assert.doesNotThrow(() => assertRecipientAllowed('Name <allowed2@example.com>'));
    assert.throws(() => assertRecipientAllowed('blocked@example.com'), /SEND_ALLOWLIST/);

    await assert.rejects(
      sendViaSmtp({ inbox: { email: 'sender@example.com' }, to: 'blocked@example.com', subject: 'Hi', text: 'Hi', html: 'Hi' }),
      /SEND_ALLOWLIST/
    );
    await assert.rejects(
      sendViaGmail({ inbox: { email: 'sender@example.com' }, to: 'blocked@example.com', subject: 'Hi', text: 'Hi', html: 'Hi' }),
      /SEND_ALLOWLIST/
    );
    await assert.rejects(
      dispatchSend({ inbox: { email: 'sender@example.com' }, to: 'blocked@example.com', subject: 'Hi' }),
      /SEND_ALLOWLIST/
    );
    let sends = 0;
    const blockedRes = await sendWithRetry(
      { to: 'blocked@example.com', subject: 'Hi' },
      { sender: async () => { sends += 1; return { messageId: '<x>' }; } }
    );
    assert.equal(blockedRes.ok, false);
    assert.equal(blockedRes.uncertain, false);
    assert.match(blockedRes.error, /SEND_ALLOWLIST/);
    assert.equal(sends, 0);

    const now = new Date('2026-12-02T15:00:00.000Z');
    const seed = sendingCampaign({ hourly_cap: 10, daily_cap: 30 });
    seed.leads = [
      { id: 'lead-1', email: 'blocked@example.com', verification: 'Valid' },
      { id: 'lead-2', email: 'allowed1@example.com', verification: 'Valid' },
    ];
    seed.campaign_leads = [
      { id: 'cl-1', campaign_id: 'camp-1', lead_id: 'lead-1', status: 'pending', current_step: 0, next_send_at: now.toISOString() },
      { id: 'cl-2', campaign_id: 'camp-1', lead_id: 'lead-2', status: 'pending', current_step: 0, next_send_at: now.toISOString() },
    ];
    const repo = new InMemoryRepository(seed);
    await assert.rejects(
      sendTestEmail({ repo, campaign: seed.campaigns[0], payload: { inbox: seed.inboxes[0], to: 'blocked@example.com', subject: 'Test' }, requestId: 'req-blocked', now, sender: async () => { sends += 1; return { messageId: '<t>' }; } }),
      /SEND_ALLOWLIST/
    );
    assert.equal(sends, 0);

    const sentTo = [];
    const res = await runSchedulerTick({
      repo,
      now,
      sender: async (p) => { sentTo.push(p.to); return { messageId: `<${p.to}>` }; },
      rng: () => 0,
    });
    assert.equal(res.sent, 1);
    assert.equal(res.failed, 0);
    assert.equal(res.allowlistBlocked, 1);
    assert.equal(res.deferred, 1);
    assert.deepEqual(sentTo, ['allowed1@example.com']);
    const { inboxes } = await repo.loadTables(['inboxes']);
    assert.equal(inboxes[0].status, 'active');
    assert.equal(inboxes[0].consecutive_errors, 0);
  } finally {
    delete process.env.SEND_ALLOWLIST;
  }
});
