import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { InMemoryRepository } from '../lib/db/repository.js';
import { evaluateSystemAlerts } from '../lib/monitoring/health-monitor.js';
import { handleGetAlerts } from '../app/api/alerts/route.js';
import { beginDelivery, transitionDelivery } from '../lib/campaigns/delivery-state.js';
import {
  getHeartbeatLoopHealth,
  resetHeartbeatForTests,
  readHeartbeat,
  writeHeartbeat,
} from '../lib/campaigns/worker-state.js';
import { createWorkerLoop } from '../workers/runner.js';
import {
  IMAP_TIMEOUTS,
  buildImapClientOptions,
  withImapTimeout,
} from '../lib/email/smtp-imap.js';
import {
  formatEngineError,
  isDatabaseConnectivityError,
  isWorkspaceBusyError,
  redactSecrets,
} from '../lib/engine-errors.js';
import { apiFailure } from '../lib/api/http.js';

function withEnv(overrides, fn) {
  const saved = {};
  for (const key of Object.keys(overrides)) {
    saved[key] = process.env[key];
    if (overrides[key] === undefined) delete process.env[key];
    else process.env[key] = overrides[key];
  }
  const restore = () => {
    for (const [key, val] of Object.entries(saved)) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
  };
  try {
    const out = fn();
    if (out && typeof out.then === 'function') return out.finally(restore);
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

function freshHeartbeat(now) {
  const iso = now.toISOString();
  return {
    updated_at: iso,
    process: { running: true, started_at: new Date(now.getTime() - 30 * 60_000).toISOString(), at: iso },
    scheduler: { at: iso, error: '', durationMs: 320 },
    inbox_poll: { at: iso, error: '', durationMs: 410 },
  };
}

function makeStuckScenario({
  now = new Date('2026-12-21T17:00:00.000Z'), // Monday 12:00 PM America/New_York (3h into 09:00-17:00 window)
  campaignPatch = {},
  inboxPatch = {},
  leadPatch = {},
  clPatch = {},
  sendLog = [],
  suppressionList = [],
} = {}) {
  const dueAt = new Date(now.getTime() - 3 * 60 * 60_000).toISOString();
  return {
    now,
    repo: new InMemoryRepository({
      campaigns: [
        {
          id: 'camp-1',
          name: 'Roofing Outreach',
          status: 'running',
          inbox_ids_json: ['inb-1'],
          per_inbox_daily_cap: 30,
          timezone: 'America/New_York',
          timezone_mode: 'fixed',
          sending_days_json: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
          window_start: '09:00',
          window_end: '17:00',
          daily_limit: 50,
          min_delay_sec: 120,
          max_delay_sec: 300,
          lead_filter_json: { verification_allowed: ['Valid'] },
          created_at: dueAt,
          updated_at: dueAt,
          ...campaignPatch,
        },
      ],
      campaign_steps: [
        { id: 'step-1', campaign_id: 'camp-1', step_number: 1, subject: 'Hi', body: 'Hello' },
        { id: 'step-2', campaign_id: 'camp-1', step_number: 2, subject: '', body: 'Follow up' },
      ],
      inboxes: [
        {
          id: 'inb-1',
          email: 'sender@acmesales.io',
          status: 'active',
          daily_cap: 30,
          hourly_cap: 10,
          timezone: 'America/New_York',
          warmup_enabled: false,
          sent_today: 0,
          sent_today_date: '2026-12-21',
          sent_this_hour: 0,
          sent_hour_key: '2026-12-21T12',
          consecutive_errors: 0,
          pause_reason: '',
          ...inboxPatch,
        },
      ],
      leads: [
        {
          id: 'lead-1',
          email: 'prospect@client.com',
          name: 'Alex',
          first_name: 'Alex',
          verification: 'Valid',
          timezone: 'America/New_York',
          ...leadPatch,
        },
      ],
      campaign_leads: [
        {
          id: 'cl-1',
          campaign_id: 'camp-1',
          lead_id: 'lead-1',
          assigned_inbox_id: '',
          current_step: 0,
          status: 'pending',
          next_send_at: dueAt,
          ...clPatch,
        },
      ],
      suppression_list: suppressionList,
      send_log: sendLog,
      system_alerts: [],
    }),
  };
}

// ============================================================================
// ENG-04: Busy lock must NEVER trigger "Database connection failed"
// ============================================================================

test('ENG-04: busy workspace lock during GET /api/alerts never shows db_connection_failed, while real DB errors still do', async () => {
  const now = new Date('2026-12-21T17:00:00.000Z');
  const repo = new InMemoryRepository({
    system_alerts: [
      {
        id: 'existing-1',
        type: 'test_alert',
        severity: 'info',
        title: 'Existing alert',
        details: 'Still open',
        campaign_id: '',
        inbox_id: '',
        status: 'open',
        read: false,
        first_seen: now.toISOString(),
        last_seen: now.toISOString(),
        occurrences: 1,
      },
    ],
  });

  // Case 1: repo.upsertRows throws WORKSPACE_BUSY during alert evaluation
  const busyErr = Object.assign(new Error('Workspace mutation is busy; retry the request later'), {
    code: 'WORKSPACE_BUSY',
  });
  repo.upsertRows = async () => {
    throw busyErr;
  };

  const resBusyUpsert = await handleGetAlerts(new Request('https://app.example.com/api/alerts'), {
    repo,
    evaluator: (r, opts) => evaluateSystemAlerts(r, { ...opts, now, heartbeat: freshHeartbeat(now), skipDiskCheck: true }),
  });
  assert.equal(resBusyUpsert.status, 200);
  const body1 = await resBusyUpsert.json();
  assert.equal(body1.degraded, undefined);
  assert.equal(body1.alerts.some((a) => a.type === 'db_connection_failed'), false);
  assert.equal(body1.alerts.some((a) => a.id === 'existing-1'), true);

  // Case 2: evaluator itself throws WORKSPACE_BUSY -> falls back to stored alerts, NOT db_connection_failed
  const resBusyEval = await handleGetAlerts(new Request('https://app.example.com/api/alerts'), {
    repo,
    evaluator: async () => {
      throw busyErr;
    },
  });
  assert.equal(resBusyEval.status, 200);
  const body2 = await resBusyEval.json();
  assert.equal(body2.degraded, undefined);
  assert.equal(body2.busy, true);
  assert.equal(body2.alerts.some((a) => a.type === 'db_connection_failed'), false);
  assert.equal(body2.alerts.some((a) => a.id === 'existing-1'), true);

  // Case 3: Real PostgreSQL connectivity error MUST still return db_connection_failed (degraded: true)
  const dbDownRepo = {
    async loadTables() {
      const err = new Error("Can't reach database server at 127.0.0.1:5432");
      err.code = 'P1001';
      throw err;
    },
    async getAll() {
      const err = new Error("Can't reach database server at 127.0.0.1:5432");
      err.code = 'P1001';
      throw err;
    },
  };
  const resDbDown = await handleGetAlerts(new Request('https://app.example.com/api/alerts'), {
    repo: dbDownRepo,
  });
  assert.equal(resDbDown.status, 200);
  const body3 = await resDbDown.json();
  assert.equal(body3.degraded, true);
  assert.equal(body3.alerts[0].type, 'db_connection_failed');
  assert.equal(body3.alerts[0].severity, 'critical');
});

test('ENG-04: steady-state GET /api/alerts polls do not inflate occurrences or acquire write lock unnecessarily', async () => {
  const now = new Date('2026-12-21T17:00:00.000Z');
  const repo = new InMemoryRepository();
  const staleHb = { updated_at: new Date(now.getTime() - 10 * 60_000).toISOString() };

  // First poll creates the worker_stale alert
  await evaluateSystemAlerts(repo, { now, heartbeat: staleHb, skipDiskCheck: true, bumpOccurrences: false });
  const initial = (await repo.getAll('system_alerts')).find((a) => a.type === 'worker_stale');
  assert.equal(initial.occurrences, 1);

  // Subsequent poll with identical condition must not bump occurrences or write
  let writeCalls = 0;
  const origUpsert = repo.upsertRows.bind(repo);
  repo.upsertRows = async (...args) => {
    writeCalls += 1;
    return origUpsert(...args);
  };
  await evaluateSystemAlerts(repo, {
    now: new Date(now.getTime() + 30_000),
    heartbeat: staleHb,
    skipDiskCheck: true,
    bumpOccurrences: false,
  });
  assert.equal(writeCalls, 0);
  const after = (await repo.getAll('system_alerts')).find((a) => a.type === 'worker_stale');
  assert.equal(after.occurrences, 1);
});

// ============================================================================
// ENG-05: IMAP timeouts & stale scheduler/poll detection despite fresh pulse
// ============================================================================

test('ENG-05: buildImapClientOptions enforces timeouts and withImapTimeout aborts hung operations and closes socket', async () => {
  const opts = buildImapClientOptions({
    host: 'imap.example.com',
    port: 993,
    secure: true,
    user: 'u@example.com',
    pass: 'secret',
  });
  assert.equal(opts.connectionTimeout, IMAP_TIMEOUTS.connectionTimeout);
  assert.equal(opts.greetingTimeout, IMAP_TIMEOUTS.greetingTimeout);
  assert.equal(opts.socketTimeout, IMAP_TIMEOUTS.socketTimeout);
  assert.ok(opts.connectionTimeout > 0 && opts.greetingTimeout > 0 && opts.socketTimeout > 0);

  let closed = false;
  await assert.rejects(
    () =>
      withImapTimeout(
        () => new Promise(() => {}), // hangs forever
        25,
        () => {
          closed = true;
        }
      ),
    (err) => err?.code === 'IMAP_TIMEOUT' && /timed out/i.test(err.message)
  );
  assert.equal(closed, true);
});

test('ENG-05: stalled scheduler or inbox poll is detected even while the 30s process pulse keeps updated_at fresh', async () => {
  const now = new Date('2026-12-21T17:00:00.000Z');
  const freshPulseIso = new Date(now.getTime() - 10_000).toISOString(); // 10s ago (fresh!)
  const hungSchedulerHb = {
    updated_at: freshPulseIso,
    process: { running: true, started_at: new Date(now.getTime() - 30 * 60_000).toISOString(), at: freshPulseIso },
    scheduler: { at: new Date(now.getTime() - 8 * 60_000).toISOString(), error: '', durationMs: 200 },
    inbox_poll: { at: new Date(now.getTime() - 15 * 60_000).toISOString(), error: '', durationMs: 300 },
  };

  const health = getHeartbeatLoopHealth(hungSchedulerHb, now.getTime());
  assert.equal(health.schedulerStale, true);
  assert.equal(health.pollStale, true);

  const repo = new InMemoryRepository();
  const alerts = await evaluateSystemAlerts(repo, {
    now,
    heartbeat: hungSchedulerHb,
    skipDiskCheck: true,
  });

  const schedAlert = alerts.find((a) => a.type === 'scheduler_failing' && a.status === 'open');
  const pollAlert = alerts.find((a) => a.type === 'inbox_poll_failing' && a.status === 'open');
  assert.ok(schedAlert, 'Expected scheduler_failing alert when scheduler loop is stalled');
  assert.equal(schedAlert.severity, 'critical');
  assert.match(schedAlert.title, /stalled/i);
  assert.ok(pollAlert, 'Expected inbox_poll_failing alert when inbox poll loop is stalled');
  assert.match(pollAlert.title, /stalled/i);

  // Worker hung on its very first cycle (no scheduler.at yet, but started_at > 5m ago)
  const firstCycleHungHb = {
    updated_at: freshPulseIso,
    process: { running: true, started_at: new Date(now.getTime() - 12 * 60_000).toISOString(), at: freshPulseIso },
  };
  const firstHealth = getHeartbeatLoopHealth(firstCycleHungHb, now.getTime());
  assert.equal(firstHealth.schedulerStale, true);
  assert.equal(firstHealth.pollStale, true);
});

// ============================================================================
// ENG-07: Accurate campaign_stuck & other alert fixes
// ============================================================================

test('ENG-07: campaign_stuck fires ONLY when a lead could genuinely have been sent and was not', async () => {
  // 0. Baseline: genuinely stuck (Monday 12:00 PM NY, 3h into window, active inbox, due 3h ago, 0 sends) -> MUST FIRE
  {
    const { now, repo } = makeStuckScenario();
    const alerts = await evaluateSystemAlerts(repo, { now, heartbeat: freshHeartbeat(now), skipDiskCheck: true });
    const stuck = alerts.find((a) => a.type === 'campaign_stuck' && a.status === 'open');
    assert.ok(stuck, 'Expected campaign_stuck to fire for a truly stuck campaign');
    assert.match(stuck.details, /1 eligible lead/);
  }

  // 1. Outside sending window (Monday 21:00 NY = 2026-12-22T02:00Z) -> MUST NOT FIRE
  {
    const now = new Date('2026-12-22T02:00:00.000Z');
    const { repo } = makeStuckScenario({ now });
    const alerts = await evaluateSystemAlerts(repo, { now, heartbeat: freshHeartbeat(now), skipDiskCheck: true });
    assert.equal(alerts.some((a) => a.type === 'campaign_stuck' && a.status === 'open'), false);
  }

  // 2. Outside allowed days (Sunday 12:00 NY = 2026-12-20T17:00Z) -> MUST NOT FIRE
  {
    const now = new Date('2026-12-20T17:00:00.000Z');
    const { repo } = makeStuckScenario({ now });
    const alerts = await evaluateSystemAlerts(repo, { now, heartbeat: freshHeartbeat(now), skipDiskCheck: true });
    assert.equal(alerts.some((a) => a.type === 'campaign_stuck' && a.status === 'open'), false);
  }

  // 3. Per-lead timezone outside window (Monday 10:00 NY = 07:00 LA, lead in America/Los_Angeles) -> MUST NOT FIRE
  {
    const now = new Date('2026-12-21T15:00:00.000Z');
    const { repo } = makeStuckScenario({
      now,
      campaignPatch: { timezone_mode: 'per_lead' },
      leadPatch: { timezone: 'America/Los_Angeles' },
    });
    const alerts = await evaluateSystemAlerts(repo, { now, heartbeat: freshHeartbeat(now), skipDiskCheck: true });
    assert.equal(alerts.some((a) => a.type === 'campaign_stuck' && a.status === 'open'), false);
  }

  // 4. Only 15 minutes after window opened (Monday 09:15 NY) even though lead became due overnight -> MUST NOT FIRE
  {
    const now = new Date('2026-12-21T14:15:00.000Z'); // Monday 09:15 AM NY
    const { repo } = makeStuckScenario({
      now,
      clPatch: { next_send_at: '2026-12-20T23:00:00.000Z' }, // Sunday 6:00 PM NY (outside window!)
    });
    const alerts = await evaluateSystemAlerts(repo, { now, heartbeat: freshHeartbeat(now), skipDiskCheck: true });
    assert.equal(alerts.some((a) => a.type === 'campaign_stuck' && a.status === 'open'), false);
  }

  // 5. Safe mode (OUTBOUND_SENDING_ENABLED=false) -> MUST NOT FIRE
  await withEnv({ OUTBOUND_SENDING_ENABLED: 'false' }, async () => {
    const { now, repo } = makeStuckScenario();
    const alerts = await evaluateSystemAlerts(repo, { now, heartbeat: freshHeartbeat(now), skipDiskCheck: true });
    assert.equal(alerts.some((a) => a.type === 'campaign_stuck' && a.status === 'open'), false);
  });

  // 6. All assigned inboxes paused -> MUST NOT FIRE
  {
    const { now, repo } = makeStuckScenario({ inboxPatch: { status: 'paused', pause_reason: 'Paused manually' } });
    const alerts = await evaluateSystemAlerts(repo, { now, heartbeat: freshHeartbeat(now), skipDiskCheck: true });
    assert.equal(alerts.some((a) => a.type === 'campaign_stuck' && a.status === 'open'), false);
  }

  // 7. Inbox daily cap (including warmup ramp) reached -> MUST NOT FIRE
  {
    const { now, repo } = makeStuckScenario({
      inboxPatch: {
        warmup_enabled: true,
        warmup_start_date: '2026-12-21T00:00:00.000Z',
        warmup_start_cap: 5,
        sent_today: 5,
        sent_today_date: '2026-12-21',
      },
    });
    const alerts = await evaluateSystemAlerts(repo, { now, heartbeat: freshHeartbeat(now), skipDiskCheck: true });
    assert.equal(alerts.some((a) => a.type === 'campaign_stuck' && a.status === 'open'), false);
  }

  // 8. Inbox hourly cap reached -> MUST NOT FIRE
  {
    const { now, repo } = makeStuckScenario({
      inboxPatch: { hourly_cap: 10, sent_this_hour: 10, sent_hour_key: '2026-12-21T12' },
    });
    const alerts = await evaluateSystemAlerts(repo, { now, heartbeat: freshHeartbeat(now), skipDiskCheck: true });
    assert.equal(alerts.some((a) => a.type === 'campaign_stuck' && a.status === 'open'), false);
  }

  // 9. Campaign daily_limit reached today -> MUST NOT FIRE
  {
    const now = new Date('2026-12-21T17:00:00.000Z');
    const threeHoursAgo = new Date(now.getTime() - 3 * 60 * 60_000).toISOString();
    const { repo } = makeStuckScenario({
      now,
      campaignPatch: { daily_limit: 2 },
      sendLog: [
        { id: 's1', campaign_id: 'camp-1', inbox_id: 'inb-1', event_type: 'sent', created_at: threeHoursAgo },
        { id: 's2', campaign_id: 'camp-1', inbox_id: 'inb-1', event_type: 'sent', created_at: threeHoursAgo },
      ],
    });
    const alerts = await evaluateSystemAlerts(repo, { now, heartbeat: freshHeartbeat(now), skipDiskCheck: true });
    assert.equal(alerts.some((a) => a.type === 'campaign_stuck' && a.status === 'open'), false);
  }

  // 10. Inbox still inside pacing delay (max_delay_sec=10800 = 3h, sent 2.5h ago) -> MUST NOT FIRE
  {
    const now = new Date('2026-12-21T17:00:00.000Z');
    const twoAndHalfHoursAgo = new Date(now.getTime() - 150 * 60_000).toISOString();
    const { repo } = makeStuckScenario({
      now,
      campaignPatch: { min_delay_sec: 3600, max_delay_sec: 10_800 },
      sendLog: [
        { id: 's-other', campaign_id: 'other-camp', inbox_id: 'inb-1', event_type: 'sent', created_at: twoAndHalfHoursAgo },
      ],
    });
    const alerts = await evaluateSystemAlerts(repo, { now, heartbeat: freshHeartbeat(now), skipDiskCheck: true });
    assert.equal(alerts.some((a) => a.type === 'campaign_stuck' && a.status === 'open'), false);
  }

  // 11. Blocked by SEND_ALLOWLIST -> MUST NOT FIRE
  await withEnv({ SEND_ALLOWLIST: 'only-me@internal.test' }, async () => {
    const { now, repo } = makeStuckScenario();
    const alerts = await evaluateSystemAlerts(repo, { now, heartbeat: freshHeartbeat(now), skipDiskCheck: true });
    assert.equal(alerts.some((a) => a.type === 'campaign_stuck' && a.status === 'open'), false);
  });
});

test('ENG-07: inbox_daily_cap_reached ignores yesterday stale count, uses warmup ramp cap; uncertain_deliveries does not flap; campaign_finished stays resolved; auth_error detected & rendered', async () => {
  const now = new Date('2026-12-21T17:00:00.000Z');
  const repo = new InMemoryRepository({
    inboxes: [
      {
        id: 'inb-yesterday',
        email: 'yesterday@acmesales.io',
        status: 'active',
        daily_cap: 10,
        timezone: 'UTC',
        sent_today: 10,
        sent_today_date: '2026-12-20', // Yesterday! Must NOT alert today
      },
      {
        id: 'inb-ramped',
        email: 'ramp@acmesales.io',
        status: 'active',
        daily_cap: 30,
        timezone: 'UTC',
        warmup_enabled: true,
        warmup_start_date: '2026-12-21T00:00:00.000Z',
        warmup_start_cap: 5,
        warmup_increment_per_day: 3,
        sent_today: 5,
        sent_today_date: '2026-12-21', // Hit ramped cap of 5 -> MUST alert
      },
      {
        id: 'inb-auth',
        email: 'autherr@acmesales.io',
        status: 'auth_error',
        pause_reason: 'Provider returned code 535', // No keyword 'auth'/'token'/'login', must still alert via status!
        daily_cap: 30,
        timezone: 'UTC',
      },
    ],
    campaigns: [
      {
        id: 'camp-done',
        name: 'Done Campaign',
        status: 'completed',
        updated_at: '2026-12-21T10:00:00.000Z',
      },
    ],
  });

  // Create an uncertain delivery journal directly in repo — evaluateSystemAlerts must auto-detect it with NO uncertainCount arg
  const { record } = await beginDelivery(repo, 'camp:cl:step:1', {
    campaign_lead_id: 'cl-1',
    step_number: 1,
    inbox_id: 'inb-yesterday',
    senderEmail: 'yesterday@acmesales.io',
  });
  await transitionDelivery(repo, record, 'uncertain', { reason: 'timeout' });

  const alerts1 = await evaluateSystemAlerts(repo, { now, heartbeat: freshHeartbeat(now), skipDiskCheck: true });
  assert.equal(alerts1.some((a) => a.type === 'inbox_daily_cap_reached' && a.inbox_id === 'inb-yesterday' && a.status === 'open'), false);
  assert.equal(alerts1.some((a) => a.type === 'inbox_daily_cap_reached' && a.inbox_id === 'inb-ramped' && a.status === 'open'), true);
  assert.equal(alerts1.some((a) => a.type === 'inbox_auth_failed' && a.inbox_id === 'inb-auth' && a.status === 'open'), true);
  assert.equal(alerts1.some((a) => a.type === 'uncertain_deliveries' && a.status === 'open'), true);

  // campaign_finished opens initially, and once manually resolved does NOT re-open on the next tick
  const finished = alerts1.find((a) => a.type === 'campaign_finished' && a.campaign_id === 'camp-done');
  assert.ok(finished && finished.status === 'open');
  await repo.upsertRows('system_alerts', [{ ...finished, status: 'resolved', last_seen: now.toISOString() }], 'id');

  const alerts2 = await evaluateSystemAlerts(repo, {
    now: new Date(now.getTime() + 60_000),
    heartbeat: freshHeartbeat(new Date(now.getTime() + 60_000)),
    skipDiskCheck: true,
  });
  assert.equal(alerts2.some((a) => a.type === 'campaign_finished' && a.campaign_id === 'camp-done' && a.status === 'open'), false);
  // uncertain_deliveries stays open (no flapping!)
  assert.equal(alerts2.some((a) => a.type === 'uncertain_deliveries' && a.status === 'open'), true);

  // UI renders distinct red 'Auth error' badge in both InboxesView and OverviewView
  const inboxesSrc = await fs.readFile(path.join(process.cwd(), 'src/components/InboxesView.jsx'), 'utf8');
  const overviewSrc = await fs.readFile(path.join(process.cwd(), 'src/components/OverviewView.jsx'), 'utf8');
  assert.match(inboxesSrc, /inbox\.status === 'auth_error'/);
  assert.match(inboxesSrc, /Auth error/);
  assert.match(overviewSrc, /inbox\.status === 'auth_error'/);
  assert.match(overviewSrc, /Auth error/);
});

// ============================================================================
// ENG-15: 3-part plain-language engine errors with secret redaction
// ============================================================================

test('ENG-15: redactSecrets and formatEngineError produce secret-free 3-part errors and runner/heartbeat preserve them', async () => {
  const dirty =
    'Connection failed postgresql://admin:SuperSecretPass99@127.0.0.1:5432/db Authorization: Bearer eyJsecret.token.123 smtp_pass=myAppPass123 key=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const clean = redactSecrets(dirty);
  assert.equal(clean.includes('SuperSecretPass99'), false);
  assert.equal(clean.includes('eyJsecret'), false);
  assert.equal(clean.includes('myAppPass123'), false);
  assert.equal(clean.includes('0123456789abcdef0123456789abcdef'), false);

  const cases = [
    Object.assign(new Error('NEXT_PUBLIC_APP_URL is localhost'), { code: 'INVALID_PUBLIC_APP_URL' }),
    Object.assign(new Error('Outbound sending is disabled'), { code: 'SENDING_DISABLED' }),
    Object.assign(new Error('Blocked by SEND_ALLOWLIST'), { code: 'RECIPIENT_NOT_ALLOWED' }),
    Object.assign(new Error('Accepted delivery reconciliation is blocked'), { code: 'RECONCILIATION_BLOCKED' }),
    Object.assign(new Error('Workspace mutation is busy'), { code: 'WORKSPACE_BUSY' }),
    Object.assign(new Error("Can't reach database server"), { code: 'P1001' }),
    Object.assign(new Error('535 invalid_grant password=leakme'), { code: 'EAUTH', isAuthError: true }),
    Object.assign(new Error('IMAP timed out'), { code: 'IMAP_TIMEOUT' }),
  ];

  for (const err of cases) {
    const formatted = formatEngineError(err, { section: 'scheduler' });
    assert.ok(formatted.what.length > 5, `Missing 'what' for ${formatted.code}`);
    assert.ok(formatted.why.length > 5, `Missing 'why' for ${formatted.code}`);
    assert.ok(formatted.action.length > 5, `Missing 'action' for ${formatted.code}`);
    assert.equal(formatted.message.includes('leakme'), false);
  }

  // Worker loop records sanitized 3-part error into heartbeat (not generic 'Operation failed')
  resetHeartbeatForTests();
  const loop = createWorkerLoop({
    scheduler: async () => {
      const err = new Error('535 invalid_grant refresh_token=topsecret999');
      err.code = 'EAUTH';
      err.isAuthError = true;
      throw err;
    },
    poll: async () => ({ replies: 0 }),
    heartbeat: writeHeartbeat,
  });
  await loop.cycle();
  const hb = await readHeartbeat();
  assert.ok(hb.scheduler.error);
  assert.equal(hb.scheduler.errorCode, 'AUTH_FAILED');
  assert.equal(hb.scheduler.error.includes('topsecret999'), false);
  assert.match(hb.scheduler.error, /Inboxes/i);
  resetHeartbeatForTests();

  // apiFailure maps error codes cleanly and does NOT misclassify unrelated 'worker' messages as 409
  const unrelatedRes = apiFailure(new Error('Email template mentions worker safety'), 'Failed');
  assert.equal(unrelatedRes.status, 400);
  const busyRes = apiFailure(Object.assign(new Error('Workspace mutation is busy'), { code: 'WORKSPACE_BUSY' }));
  assert.equal(busyRes.status, 409);
  assert.equal(isWorkspaceBusyError({ code: 'WORKSPACE_BUSY' }), true);
  assert.equal(isDatabaseConnectivityError({ code: 'WORKSPACE_BUSY' }), false);
  assert.equal(isDatabaseConnectivityError({ code: 'P1001' }), true);
});
