import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { DatabaseRepository, InMemoryRepository } from '../lib/db/repository.js';
import {
  DEFAULT_EARLY_STOP_BOUNCES,
  evaluateBounceThreshold,
  runSchedulerTick,
} from '../lib/campaigns/scheduler.js';
import {
  beginDelivery,
  commitAcceptedDelivery,
  transitionDelivery,
} from '../lib/campaigns/delivery-state.js';
import {
  createCampaign,
  launchCampaign,
  resumeCampaign,
} from '../lib/campaigns/service.js';
import {
  PG_LOCK_CLIENT_OPTIONS,
  acquireWorkerOwnership,
  withWorkerLock,
} from '../lib/campaigns/worker-state.js';
import { createWorkerLoop } from '../workers/runner.js';
import { processUnsubscribe, unsubscribeRequest } from '../lib/campaigns/unsubscribe.js';
import { handleUnsubscribePost } from '../app/api/unsubscribe/route.js';
import { signUnsubscribeToken } from '../lib/crypto/tokens.js';
import {
  isAuthError,
  isRateLimitOrQuotaError,
  isTransientError,
  isUncertainError,
} from '../lib/email/transport.js';
import { buildSmtpTransportOptions } from '../lib/email/smtp-imap.js';
import { checkDomainDeliverability } from '../lib/email/dns-check.js';
import { handleTestInbox } from '../app/api/inboxes/test/route.js';
import { handleTestSend } from '../app/api/campaigns/[id]/test-send/route.js';

function makeSmallCampaignFixture(leadCount = 10) {
  const now = new Date('2026-11-30T15:00:00.000Z');
  const leads = Array.from({ length: leadCount }, (_, idx) => ({
    id: `lead-${idx + 1}`,
    name: `Lead ${idx + 1}`,
    first_name: `Lead${idx + 1}`,
    business: `Co${idx + 1}`,
    email: `lead${idx + 1}@example.test`,
    verification: 'Valid',
    timezone: 'UTC',
  }));
  const campaignLeads = leads.map((lead, idx) => ({
    id: `cl-${idx + 1}`,
    campaign_id: 'camp-1',
    lead_id: lead.id,
    assigned_inbox_id: '',
    current_step: 0,
    status: 'pending',
    next_send_at: now.toISOString(),
    error_count: 0,
    soft_bounce_count: 0,
    last_error: '',
    thread_id: '',
    message_id: '',
    step1_subject: '',
    variant_id: '',
    updated_at: now.toISOString(),
  }));
  return {
    now,
    seed: {
      campaigns: [
        {
          id: 'camp-1',
          name: 'Small List Campaign',
          status: 'running',
          lead_filter_json: {},
          inbox_ids_json: ['inb-1'],
          per_inbox_daily_cap: 100,
          rotation_rule: 'round_robin',
          timezone: 'UTC',
          timezone_mode: 'fixed',
          sending_days_json: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
          window_start: '00:00',
          window_end: '23:59',
          daily_limit: 100,
          min_delay_sec: 0,
          max_delay_sec: 0,
          stop_on_reply: true,
          stop_on_bounce: true,
          stop_on_unsubscribe: true,
          bounce_threshold_pct: 4,
          physical_address: '100 Main St, Austin, TX 78701',
          unsubscribe_text: 'Unsubscribe',
          include_unsubscribe_footer: true,
          rr_cursor: 0,
          pause_reason: '',
          created_at: now.toISOString(),
          updated_at: now.toISOString(),
        },
      ],
      campaign_steps: [
        {
          id: 'step-1',
          campaign_id: 'camp-1',
          step_number: 1,
          delay_days_min: 0,
          delay_days_max: 0,
          subject: 'Hello {{first_name}}',
          body: 'Hi {{first_name}}',
          variants_json: [],
        },
      ],
      inboxes: [
        {
          id: 'inb-1',
          email: 'sender@ourdomain.test',
          display_name: 'Sender',
          provider: 'smtp_imap',
          credentials_json: {},
          status: 'active',
          daily_cap: 100,
          hourly_cap: 100,
          timezone: 'UTC',
          warmup_enabled: false,
          sent_today: 0,
          sent_today_date: '2026-11-30',
          sent_this_hour: 0,
          sent_hour_key: '2026-11-30T15',
          consecutive_errors: 0,
          pause_reason: '',
        },
      ],
      leads,
      campaign_leads: campaignLeads,
      suppression_list: [],
      send_log: [],
    },
  };
}

// ---------------------------------------------------------------------------
// Batch 4 follow-up: ENG-13 early bounce stop for small lists (< 20 contacts)
// ---------------------------------------------------------------------------
test('ENG-13 follow-up: early bounce stop pauses small lists on >= 3 unique bounces at high rate without false-stopping on 1-2 bounces', async () => {
  assert.equal(DEFAULT_EARLY_STOP_BOUNCES, 3);
  const campaign = { id: 'camp-1', bounce_threshold_pct: 4 };

  // 2 unique bounces out of 8 contacts (25%) -> below 3 bounces -> does not early-stop yet
  const twoOfEight = [
    ...Array.from({ length: 8 }, (_, i) => ({
      id: `s-${i}`,
      campaign_id: 'camp-1',
      campaign_lead_id: `cl-${i + 1}`,
      event_type: 'sent',
      created_at: '2026-11-30T10:00:00.000Z',
    })),
    { id: 'b-1', campaign_id: 'camp-1', campaign_lead_id: 'cl-1', event_type: 'bounced', created_at: '2026-11-30T10:05:00.000Z' },
    { id: 'b-2', campaign_id: 'camp-1', campaign_lead_id: 'cl-2', event_type: 'bounced', created_at: '2026-11-30T10:06:00.000Z' },
  ];
  assert.equal(evaluateBounceThreshold(campaign, twoOfEight).exceeded, false);

  // Duplicate bounces for same lead (1 lead bouncing 4x out of 5) -> unique bounced = 1 -> NO early stop
  const dupSingleLead = [
    ...Array.from({ length: 5 }, (_, i) => ({
      id: `ds-${i}`,
      campaign_id: 'camp-1',
      campaign_lead_id: `cl-${i + 1}`,
      event_type: 'sent',
      created_at: '2026-11-30T10:00:00.000Z',
    })),
    { id: 'db-1', campaign_id: 'camp-1', campaign_lead_id: 'cl-1', event_type: 'bounced', created_at: '2026-11-30T10:05:00.000Z' },
    { id: 'db-2', campaign_id: 'camp-1', campaign_lead_id: 'cl-1', event_type: 'bounced', created_at: '2026-11-30T10:06:00.000Z' },
    { id: 'db-3', campaign_id: 'camp-1', campaign_lead_id: 'cl-1', event_type: 'bounced', created_at: '2026-11-30T10:07:00.000Z' },
    { id: 'db-4', campaign_id: 'camp-1', campaign_lead_id: 'cl-1', event_type: 'bounced', created_at: '2026-11-30T10:08:00.000Z' },
  ];
  assert.equal(evaluateBounceThreshold(campaign, dupSingleLead).exceeded, false);

  // 3 unique bounces out of 10 contacts (30% >= 15%) -> EARLY STOP!
  const threeOfTen = [
    ...Array.from({ length: 10 }, (_, i) => ({
      id: `s10-${i}`,
      campaign_id: 'camp-1',
      campaign_lead_id: `cl-${i + 1}`,
      event_type: 'sent',
      created_at: '2026-11-30T10:00:00.000Z',
    })),
    { id: 'b10-1', campaign_id: 'camp-1', campaign_lead_id: 'cl-1', event_type: 'bounced', created_at: '2026-11-30T10:05:00.000Z' },
    { id: 'b10-2', campaign_id: 'camp-1', campaign_lead_id: 'cl-2', event_type: 'bounced', created_at: '2026-11-30T10:06:00.000Z' },
    { id: 'b10-3', campaign_id: 'camp-1', campaign_lead_id: 'cl-3', event_type: 'bounced', created_at: '2026-11-30T10:07:00.000Z' },
  ];
  const resEarly = evaluateBounceThreshold(campaign, threeOfTen);
  assert.equal(resEarly.exceeded, true);
  assert.equal(resEarly.earlyStop, true);
  assert.equal(resEarly.ratePct, 30);

  // End-to-end scheduler test: 10-lead small list where first 3 addresses don't exist -> pauses on lead 3, never touches leads 4..10!
  const { now, seed } = makeSmallCampaignFixture(10);
  const repo = new InMemoryRepository(seed);
  let attempted = 0;
  const deadSender = async () => {
    attempted += 1;
    const err = new Error('550 5.1.1 User does not exist');
    err.responseCode = 550;
    throw err;
  };
  const stats = await runSchedulerTick({ repo, now, sender: deadSender, maxRetries: 0, sleep: async () => {} });
  assert.equal(attempted, 3, 'Must stop on the 3rd unique bounce and spare leads 4..10');
  assert.equal(stats.bounced, 3);
  assert.equal(stats.autoPausedCampaigns, 1);

  const [campAfter] = await repo.getAll('campaigns');
  assert.equal(campAfter.status, 'paused');
  assert.match(campAfter.pause_reason, /early bounce stop/i);
  assert.match(campAfter.pause_reason, /Resume/i);

  // Resuming resets the early-stop window so cleaned remaining leads can send
  await resumeCampaign('camp-1', repo, new Date(now.getTime() + 60_000));
  const okTick = await runSchedulerTick({
    repo,
    now: new Date(now.getTime() + 120_000),
    sender: async (p) => ({ messageId: p.messageId, threadId: p.messageId }),
  });
  assert.equal(okTick.sent, 7);
  assert.equal(okTick.autoPausedCampaigns, 0);
});

// ---------------------------------------------------------------------------
// ENG-12: Delivery commit avoids full-table scans & preserves exact tz caps
// ---------------------------------------------------------------------------
test('ENG-12: commitAcceptedDelivery uses targeted lookups (zero full-table getAll) and preserves exact timezone day/hour cap math', async () => {
  // Inbox in Pacific/Auckland (UTC+13 in December):
  // now = 2026-12-10T11:30:00Z -> local time in Auckland is 2026-12-11 00:30 (Dec 11, hour 00)
  // Log A at 2026-12-10T10:50:00Z -> Auckland 2026-12-10 23:50 (YESTERDAY in Auckland! Must NOT count in today!)
  // Log B at 2026-12-10T11:10:00Z -> Auckland 2026-12-11 00:10 (TODAY + SAME HOUR in Auckland! MUST count!)
  // Log C at 2026-12-01T12:00:00Z -> 9 days ago (outside 48h window, must NOT count)
  const now = new Date('2026-12-10T11:30:00.000Z');
  const repo = new InMemoryRepository({
    inboxes: [
      {
        id: 'inb-nz',
        email: 'nz@ourdomain.test',
        status: 'active',
        daily_cap: 30,
        hourly_cap: 10,
        timezone: 'Pacific/Auckland',
        sent_today: 0,
        sent_today_date: '2026-12-10',
        sent_this_hour: 0,
        sent_hour_key: '2026-12-10T23',
      },
    ],
    campaign_leads: [
      {
        id: 'cl-nz',
        campaign_id: 'camp-1',
        lead_id: 'lead-1',
        current_step: 0,
        status: 'pending',
      },
    ],
    send_log: [
      { id: 'log-a', inbox_id: 'inb-nz', event_type: 'sent', created_at: '2026-12-10T10:50:00.000Z' },
      { id: 'log-b', inbox_id: 'inb-nz', event_type: 'sent', created_at: '2026-12-10T11:10:00.000Z' },
      { id: 'log-c', inbox_id: 'inb-nz', event_type: 'sent', created_at: '2026-12-01T12:00:00.000Z' },
    ],
  });

  // Guard: fail immediately if commitAcceptedDelivery tries to full-scan any table via getAll!
  const origGetAll = repo.getAll.bind(repo);
  repo.getAll = async (tableName) => {
    throw new Error(`ENG-12 violation: commitAcceptedDelivery called full-table getAll(${tableName})`);
  };

  const { record } = await beginDelivery(repo, 'camp-1:cl-nz:step-1:1', {
    campaign_lead_id: 'cl-nz',
    step_number: 1,
    inbox_id: 'inb-nz',
    senderEmail: 'nz@ourdomain.test',
  });
  await transitionDelivery(repo, record, 'accepted', {
    snapshot: {
      log: {
        id: record.id,
        campaign_id: 'camp-1',
        campaign_lead_id: 'cl-nz',
        lead_id: 'lead-1',
        inbox_id: 'inb-nz',
        step_number: 1,
        event_type: 'sent',
        message_id: record.messageId,
        created_at: now.toISOString(),
      },
      enrollment: {
        id: 'cl-nz',
        current_step: 1,
        status: 'in_progress',
        message_id: record.messageId,
      },
      inbox: {
        sent_today: 2,
        sent_today_date: '2026-12-11',
        sent_this_hour: 2,
        sent_hour_key: '2026-12-11T00',
      },
    },
  });

  await commitAcceptedDelivery(repo, record, now);
  // Idempotent second call must also do zero full scans and leave counters unchanged
  await commitAcceptedDelivery(repo, record, now);

  repo.getAll = origGetAll;
  const [inbox] = await repo.getAll('inboxes');
  assert.equal(inbox.sent_today_date, '2026-12-11');
  assert.equal(inbox.sent_hour_key, '2026-12-11T00');
  assert.equal(inbox.sent_today, 2, 'Only Log B (00:10 NZ) + new send (00:30 NZ) belong to Dec 11 in Auckland');
  assert.equal(inbox.sent_this_hour, 2);
});

test('ENG-12: DatabaseRepository._appendRows queries only candidate IDs (never unbounded findMany)', async () => {
  const queries = [];
  const mockPrisma = {
    sendLog: {
      findMany: async (args) => {
        queries.push(args);
        return [{ id: 'existing-1' }];
      },
      createMany: async () => ({ count: 1 }),
    },
    appendJournal: {
      findUnique: async () => null,
      create: async () => ({}),
    },
  };
  const dbRepo = new DatabaseRepository({ prisma: mockPrisma });
  const res = await dbRepo._appendRows('send_log', [
    { id: 'existing-1', campaign_id: 'c1', event_type: 'sent' },
    { id: 'new-2', campaign_id: 'c1', event_type: 'sent' },
  ]);
  assert.equal(res.appended, 1);
  assert.equal(queries.length, 1);
  assert.deepEqual(queries[0].where, { id: { in: ['existing-1', 'new-2'] } });
});

// ---------------------------------------------------------------------------
// ENG-16: Unsubscribe edge cases (re-unsub after delete, HTML response, lock wait)
// ---------------------------------------------------------------------------
test('ENG-16: re-unsubscribing after manual suppression delete succeeds, browser gets HTML, RFC 8058 gets JSON, and lock waits', async () => {
  const repo = new InMemoryRepository({
    campaign_leads: [
      { id: 'cl-u1', campaign_id: 'camp-1', lead_id: 'lead-u1', status: 'in_progress', current_step: 1 },
    ],
    suppression_list: [],
    send_log: [],
  });

  const token = signUnsubscribeToken({
    email: 'reunsub@example.test',
    cid: 'camp-1',
    lid: 'lead-u1',
    clid: 'cl-u1',
  });

  // 1. First unsubscribe
  const first = await processUnsubscribe(token, repo);
  assert.equal(first.ok, true);
  assert.equal((await repo.getAll('suppression_list')).length, 1);

  // 2. Operator deletes from suppression_list, then recipient clicks unsubscribe AGAIN
  await repo.deleteWhere('suppression_list', (s) => s.email === 'reunsub@example.test');
  assert.equal((await repo.getAll('suppression_list')).length, 0);

  const second = await processUnsubscribe(token, repo);
  assert.equal(second.ok, true);
  const suppressedAfter = await repo.getAll('suppression_list');
  assert.equal(suppressedAfter.length, 1);
  assert.equal(suppressedAfter[0].email, 'reunsub@example.test');

  // 3. Browser form submit (Accept: text/html) gets confirmation HTML page (NOT raw JSON)
  const browserReq = new Request(`https://app.example.com/api/unsubscribe?token=${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'text/html,application/xhtml+xml',
    },
    body: `token=${encodeURIComponent(token)}`,
  });
  const htmlRes = await handleUnsubscribePost(browserReq, { repo, waitMs: 500 });
  assert.equal(htmlRes.status, 200);
  assert.match(htmlRes.headers.get('content-type') || '', /text\/html/i);
  const htmlBody = await htmlRes.text();
  assert.match(htmlBody, /You have been unsubscribed/i);
  assert.match(htmlBody, /reunsub@example\.test/i);

  // 4. RFC 8058 mail-client POST (no Accept: text/html) gets JSON
  const rfcReq = new Request(`https://app.example.com/api/unsubscribe?token=${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'List-Unsubscribe=One-Click',
  });
  const jsonRes = await handleUnsubscribePost(rfcReq, { repo, waitMs: 500 });
  assert.equal(jsonRes.status, 200);
  const jsonBody = await jsonRes.json();
  assert.deepEqual(jsonBody, { unsubscribed: true, email: 'reunsub@example.test' });

  // 5. Brief lock contention waits cleanly instead of returning 409 immediately
  let releaseLock;
  const gate = new Promise((r) => { releaseLock = r; });
  const holder = withWorkerLock(repo, async () => { await gate; });
  setTimeout(() => releaseLock(), 40);
  const contendedReq = new Request(`https://app.example.com/api/unsubscribe?token=${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'List-Unsubscribe=One-Click',
  });
  const waitedRes = await unsubscribeRequest(contendedReq, repo, { waitMs: 1000 });
  await holder;
  assert.equal(waitedRes.ok, true);
});

// ---------------------------------------------------------------------------
// ENG-18: Advisory lock hardening (keepAlive, end event, verify(), waitMs)
// ---------------------------------------------------------------------------
test('ENG-18: acquireWorkerOwnership detects silent PG disconnect (end event), verifies lease, and withWorkerLock supports waitMs', async () => {
  assert.equal(PG_LOCK_CLIENT_OPTIONS.keepAlive, true);
  assert.equal(PG_LOCK_CLIENT_OPTIONS.connectionTimeoutMillis, 10_000);

  let lostReasons = [];
  const fakeClient = new EventEmitter();
  let failHealthCheck = false;
  fakeClient.connect = async () => {};
  fakeClient.query = async (sql) => {
    if (sql.includes('pg_try_advisory_lock')) return { rows: [{ acquired: true }] };
    if (sql.includes('SELECT 1')) {
      if (failHealthCheck) throw new Error('connection terminated');
      return { rows: [{ '?column?': 1 }] };
    }
    return { rows: [] };
  };
  fakeClient.end = async () => {};

  const lease = await acquireWorkerOwnership({
    createClient: () => fakeClient,
    onLeaseLost: (reason) => lostReasons.push(reason),
  });

  // verify() passes while connection is live
  assert.equal(await lease.verify(), true);
  assert.equal(lostReasons.length, 0);

  // Silent TCP close ('end' event while !released) triggers onLeaseLost!
  fakeClient.emit('end');
  assert.deepEqual(lostReasons, ['connection closed']);
  await lease.release();

  // Verify createWorkerLoop calls verifyLease() before running scheduler/poll
  let verifiedCalls = 0;
  let schedCalls = 0;
  const loop = createWorkerLoop({
    verifyLease: async () => { verifiedCalls += 1; },
    scheduler: async () => { schedCalls += 1; return {}; },
    poll: async () => ({}),
    heartbeat: async () => {},
  });
  await loop.cycle();
  assert.equal(verifiedCalls, 1);
  assert.equal(schedCalls, 1);

  // Verify withWorkerLock waitMs retries on PG contention and acquires once unlocked
  let attempts = 0;
  const pgLockClient = {
    async connect() {},
    async query(sql) {
      if (sql.includes('pg_try_advisory_lock')) {
        attempts += 1;
        return { rows: [{ acquired: attempts >= 3 }] };
      }
      return { rows: [] };
    },
    async end() {},
  };
  const fakeDbRepo = { _prisma: {} };
  const val = await withWorkerLock(fakeDbRepo, async () => 'acquired-after-wait', {
    waitMs: 500,
    pollIntervalMs: 15,
    createClient: () => pgLockClient,
  });
  assert.equal(val, 'acquired-after-wait');
  assert.equal(attempts, 3);
});

// ---------------------------------------------------------------------------
// ENG-20: SMTP requireTLS, Gmail 403 rate-limit classification, InboxesView security fields
// ---------------------------------------------------------------------------
test('ENG-20: SMTP enforces requireTLS for STARTTLS, Gmail 403 rateLimitExceeded is transient (not auth_error), and InboxesView sends security flags', async () => {
  const starttlsOpts = buildSmtpTransportOptions({
    host: 'smtp.example.com',
    port: 587,
    secure: false,
    user: 'a@example.com',
    pass: 'secret',
  });
  assert.equal(starttlsOpts.secure, false);
  assert.equal(starttlsOpts.requireTLS, true);

  const sslOpts = buildSmtpTransportOptions({
    host: 'smtp.example.com',
    port: 465,
    secure: true,
    user: 'a@example.com',
    pass: 'secret',
  });
  assert.equal(sslOpts.secure, true);
  assert.equal(sslOpts.requireTLS, undefined);

  // Gmail API 403 rateLimitExceeded -> transient, NOT auth error!
  const gmailRateLimit403 = Object.assign(new Error('User-rate limit exceeded'), {
    code: 403,
    errors: [{ reason: 'userRateLimitExceeded', message: 'User-rate limit exceeded' }],
  });
  assert.equal(isRateLimitOrQuotaError(gmailRateLimit403), true);
  assert.equal(isAuthError(gmailRateLimit403), false);
  assert.equal(isTransientError(gmailRateLimit403), true);
  assert.equal(isUncertainError(gmailRateLimit403), false);

  // Genuine 403 permission error -> still auth error!
  const genuine403 = Object.assign(new Error('Request had insufficient authentication scopes'), {
    code: 403,
    errors: [{ reason: 'insufficientPermissions' }],
  });
  assert.equal(isRateLimitOrQuotaError(genuine403), false);
  assert.equal(isAuthError(genuine403), true);

  // InboxesView sends smtp_secure & imap_secure and syncs imap_port on security switch
  const viewSrc = await fs.readFile(path.join(process.cwd(), 'src/components/InboxesView.jsx'), 'utf8');
  assert.match(viewSrc, /smtp_secure:\s*form\.smtp_security === 'ssl_tls'/);
  assert.match(viewSrc, /imap_secure:\s*form\.imap_security === 'ssl_tls'/);
  assert.match(viewSrc, /imap_port:\s*sec === 'ssl_tls' \? 993 : 143/);
});

// ---------------------------------------------------------------------------
// ENG-21: Non-blocking DNS deliverability check (warning only, never blocks sending)
// ---------------------------------------------------------------------------
test('ENG-21: checkDomainDeliverability detects healthy DNS, missing SPF/DMARC/MX, multiple SPF records, and timeouts without throwing or blocking', async () => {
  // 1. Healthy domain with optional DKIM selector
  const okDns = await checkDomainDeliverability('sender@goodmail.example', {
    dkimSelector: 'google',
    resolver: {
      resolveMx: async () => [{ exchange: 'aspmx.l.google.com', priority: 1 }],
      resolveTxt: async (host) => {
        if (host === 'goodmail.example') return [['v=spf1 include:_spf.google.com ~all']];
        if (host === '_dmarc.goodmail.example') return [['v=DMARC1; p=quarantine; rua=mailto:dmarc@goodmail.example']];
        if (host === 'google._domainkey.goodmail.example') return [['v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A']];
        return [];
      },
    },
  });
  assert.equal(okDns.status, 'ok');
  assert.equal(okDns.warnings.length, 0);
  assert.equal(okDns.spf.status, 'ok');
  assert.equal(okDns.dmarc.policy, 'quarantine');
  assert.equal(okDns.dkim.status, 'ok');

  // 2. Missing MX, multiple SPF records (RFC 7208 PermError), missing DMARC
  const badDns = await checkDomainDeliverability('sender@broken.example', {
    resolver: {
      resolveMx: async () => [],
      resolveTxt: async (host) => {
        if (host === 'broken.example') {
          return [['v=spf1 include:_spf.google.com ~all'], ['v=spf1 include:spf.protection.outlook.com ~all']];
        }
        throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
      },
    },
  });
  assert.equal(badDns.status, 'warning');
  assert.equal(badDns.mx.status, 'missing');
  assert.equal(badDns.spf.status, 'invalid');
  assert.equal(badDns.dmarc.status, 'missing');
  assert.ok(badDns.warnings.some((w) => /Multiple SPF records/i.test(w)));
  assert.ok(badDns.warnings.some((w) => /No DMARC record/i.test(w)));
  assert.ok(badDns.warnings.some((w) => /No MX record/i.test(w)));

  // 3. DNS timeout -> returns quickly with timedOut: true and NEVER throws
  const timeoutDns = await checkDomainDeliverability('sender@slow.example', {
    timeoutMs: 30,
    resolver: {
      resolveMx: () => new Promise(() => {}),
      resolveTxt: () => new Promise(() => {}),
    },
  });
  assert.equal(timeoutDns.timedOut, true);
  assert.equal(timeoutDns.status, 'warning');

  // 4. POST /api/inboxes/test returns ok: true with advisory dns warnings even if DNS fails
  const testReq = new Request('http://localhost/api/inboxes/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'sender@broken.example', provider: 'smtp_imap', credentials: {} }),
  });
  const testRes = await handleTestInbox(testReq, {
    tester: async () => ({ ok: true, provider: 'smtp_imap', details: 'SMTP and IMAP verified' }),
    dnsChecker: async () => badDns,
  });
  assert.equal(testRes.status, 200);
  const testData = await testRes.json();
  assert.equal(testData.ok, true);
  assert.equal(testData.dns.status, 'warning');

  // 5. Sending engine modules MUST NEVER import dns-check.js
  for (const rel of [
    'src/lib/campaigns/scheduler.js',
    'src/lib/email/transport.js',
    'src/lib/email/smtp-imap.js',
    'src/lib/email/gmail.js',
    'src/lib/campaigns/service.js',
  ]) {
    const src = await fs.readFile(path.join(process.cwd(), rel), 'utf8');
    assert.equal(src.includes('dns-check'), false, `${rel} must never import dns-check.js`);
  }
});

// ---------------------------------------------------------------------------
// ENG-22: Validation & preview rough edges
// ---------------------------------------------------------------------------
test('ENG-22: numeric window_start/end compare, strict sending_days, variant preflight check, explicit test-send inbox, and follow-up subject UI', async () => {
  const repo = new InMemoryRepository();

  // 1. '9:00' < '17:00' must succeed (string compare wrongly treated '9:00' >= '17:00')
  const created = await createCampaign(
    {
      name: 'Morning Window',
      window_start: '9:00',
      window_end: '17:00',
      sending_days: ['Mon', 'Wed', 'Fri'],
      steps: [{ step_number: 1, subject: 'Hi', body: 'Hello {{first_name}}' }],
    },
    repo
  );
  assert.equal(created.campaign.window_start, '9:00');

  // Invalid window end <= start and invalid sending_days must be rejected
  await assert.rejects(
    () => createCampaign({ name: 'Bad Window', window_start: '17:00', window_end: '9:00' }, repo),
    /after its start/i
  );
  await assert.rejects(
    () => createCampaign({ name: 'Bad Days', sending_days: ['Funday'] }, repo),
    /Invalid sending day/i
  );

  // 2. Launch preflight inspects variants_json for missing variables
  const varRepo = new InMemoryRepository({
    inboxes: [{ id: 'inb-1', email: 'a@example.com', status: 'active' }],
    leads: [{ id: 'l-1', email: 'lead@example.com', first_name: 'Maya', verification: 'Valid' }],
    campaigns: [
      {
        id: 'camp-var',
        name: 'Variant Test',
        status: 'draft',
        inbox_ids_json: ['inb-1'],
        sending_days_json: ['Mon', 'Tue'],
        window_start: '09:00',
        window_end: '17:00',
        physical_address: '100 Main St',
      },
    ],
    campaign_steps: [
      {
        id: 'st-1',
        campaign_id: 'camp-var',
        step_number: 1,
        subject: 'Hi {{first_name}}',
        body: 'Default body for {{first_name}}',
        variants_json: [
          { variant_id: 'A', body: 'Hi {{first_name}}' },
          { variant_id: 'B', body: 'Hi {{first_name}} at {{custom_missing_field}}' },
        ],
      },
    ],
    campaign_leads: [
      { id: 'cl-1', campaign_id: 'camp-var', lead_id: 'l-1', status: 'pending', current_step: 0 },
    ],
  });
  await assert.rejects(
    () => launchCampaign('camp-var', {}, varRepo),
    (err) => err?.code === 'preflight' && err.fields?.some((f) => f.variable === 'custom_missing_field')
  );

  // 3. test-send with explicit paused inbox_id MUST NOT silently fall back to another active inbox
  const tsRepo = new InMemoryRepository({
    inboxes: [
      { id: 'inb-paused', email: 'paused@example.com', status: 'paused', daily_cap: 30, hourly_cap: 10 },
      { id: 'inb-active', email: 'active@example.com', status: 'active', daily_cap: 30, hourly_cap: 10 },
    ],
    campaigns: [
      {
        id: 'camp-ts',
        name: 'Test Send',
        status: 'draft',
        inbox_ids_json: ['inb-paused', 'inb-active'],
        physical_address: '100 Main St',
      },
    ],
    campaign_steps: [{ id: 's1', campaign_id: 'camp-ts', step_number: 1, subject: 'Hi', body: 'Body' }],
    leads: [],
  });
  let senderCalled = false;
  const tsReq = new Request('http://localhost/api/campaigns/camp-ts/test-send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      request_id: '11111111-1111-4111-8111-111111111111',
      to_email: 'me@example.com',
      inbox_id: 'inb-paused',
    }),
  });
  const tsRes = await handleTestSend(
    tsReq,
    { params: Promise.resolve({ id: 'camp-ts' }) },
    {
      repo: tsRepo,
      sender: async () => {
        senderCalled = true;
        return { messageId: '<x@example.com>' };
      },
    }
  );
  assert.equal(tsRes.status, 400);
  assert.equal(senderCalled, false);
  const tsData = await tsRes.json();
  assert.match(tsData.error.message, /will not silently fall back/i);

  // 4. Follow-up Step 2+ UI clearly renders read-only same-thread subject
  const wizardSrc = await fs.readFile(path.join(process.cwd(), 'src/components/CampaignWizardModal.jsx'), 'utf8');
  assert.match(wizardSrc, /Subject line \(same-thread follow-up\)/);
  assert.match(wizardSrc, /readOnly/);
});
