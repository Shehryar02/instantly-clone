import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { InMemoryRepository } from '../lib/db/repository.js';
import {
  evaluateSystemAlerts,
  buildDatabaseDownAlert,
  SEVERITY_RANK,
} from '../lib/monitoring/health-monitor.js';

function createFreshHeartbeat(now) {
  return {
    updated_at: now.toISOString(),
    scheduler: { at: now.toISOString(), error: '', durationMs: 420 },
    inbox_poll: { at: now.toISOString(), error: '', durationMs: 650 },
  };
}

test('alert modules never import mail, SMTP, SMS, or push transports', async () => {
  const files = [
    path.join(process.cwd(), 'src/lib/monitoring/health-monitor.js'),
    path.join(process.cwd(), 'src/app/api/alerts/route.js'),
  ];
  const forbidden = ['nodemailer', 'imapflow', 'googleapis', 'twilio', 'web-push', 'lib/email/', 'smtp', 'sendMail'];

  for (const file of files) {
    const src = await fs.readFile(file, 'utf8');
    const importLines = src
      .split(/\r?\n/)
      .filter((line) => /^\s*(import\b|const\s+.*=\s*require\()/.test(line));
    const joined = importLines.join('\n').toLowerCase();
    for (const bad of forbidden) {
      assert.equal(
        joined.includes(bad.toLowerCase()),
        false,
        `Forbidden mail/notification transport "${bad}" imported in ${file}`
      );
    }
  }
});

test('stale-heartbeat detection creates critical alert, deduplicates occurrences, and auto-resolves on recovery', async () => {
  const repo = new InMemoryRepository();
  const now = new Date('2026-12-24T12:00:00.000Z');
  const staleHb = {
    updated_at: new Date(now.getTime() - 15 * 60_000).toISOString(),
  };

  // 1st tick: worker stopped / stale heartbeat
  const first = await evaluateSystemAlerts(repo, {
    now,
    heartbeat: staleHb,
    skipDiskCheck: true,
  });
  const staleAlert1 = first.find((a) => a.type === 'worker_stale');
  assert.ok(staleAlert1, 'Expected worker_stale alert to be created');
  assert.equal(staleAlert1.severity, 'critical');
  assert.equal(staleAlert1.status, 'open');
  assert.equal(staleAlert1.occurrences, 1);

  // 2nd tick: still stale -> must deduplicate and increment occurrences
  const second = await evaluateSystemAlerts(repo, {
    now: new Date(now.getTime() + 60_000),
    heartbeat: staleHb,
    skipDiskCheck: true,
  });
  const allStale = second.filter((a) => a.type === 'worker_stale');
  assert.equal(allStale.length, 1, 'Should not create duplicate open alerts');
  assert.equal(allStale[0].occurrences, 2);

  // 3rd tick: worker restarted with fresh heartbeat -> auto-resolves
  const recoveredNow = new Date(now.getTime() + 120_000);
  const third = await evaluateSystemAlerts(repo, {
    now: recoveredNow,
    heartbeat: createFreshHeartbeat(recoveredNow),
    skipDiskCheck: true,
  });
  const resolved = third.find((a) => a.type === 'worker_stale');
  assert.equal(resolved.status, 'resolved');
});

test('broken mailbox credentials trigger inbox_auth_failed and auto-resolve when fixed', async () => {
  const repo = new InMemoryRepository({
    inboxes: [
      {
        id: 'inb-auth-1',
        email: 'broken@example.test',
        status: 'paused',
        pause_reason: 'SMTP auth failed: Invalid login credentials',
        daily_cap: 30,
        sent_today: 0,
      },
    ],
  });
  const now = new Date('2026-12-24T12:00:00.000Z');
  const hb = createFreshHeartbeat(now);

  const res1 = await evaluateSystemAlerts(repo, { now, heartbeat: hb, skipDiskCheck: true });
  const authAlert = res1.find((a) => a.type === 'inbox_auth_failed' && a.inbox_id === 'inb-auth-1');
  assert.ok(authAlert, 'Expected inbox_auth_failed alert');
  assert.equal(authAlert.severity, 'critical');
  assert.equal(authAlert.status, 'open');

  // Fix mailbox
  await repo.upsertRows('inboxes', [
    {
      id: 'inb-auth-1',
      email: 'broken@example.test',
      status: 'active',
      pause_reason: '',
      daily_cap: 30,
      sent_today: 0,
    },
  ], 'id');

  const res2 = await evaluateSystemAlerts(repo, {
    now: new Date(now.getTime() + 60_000),
    heartbeat: createFreshHeartbeat(new Date(now.getTime() + 60_000)),
    skipDiskCheck: true,
  });
  const resolved = res2.find((a) => a.type === 'inbox_auth_failed' && a.inbox_id === 'inb-auth-1');
  assert.equal(resolved.status, 'resolved');
});

test('campaign auto-paused due to bounces triggers campaign_auto_paused and auto-resolves when resumed', async () => {
  const repo = new InMemoryRepository({
    campaigns: [
      {
        id: 'camp-b1',
        name: 'Bounce Test Campaign',
        status: 'paused',
        pause_reason: 'Auto-paused: bounce rate exceeded 4% threshold',
        bounce_threshold_pct: 4,
      },
    ],
  });
  const now = new Date('2026-12-24T12:00:00.000Z');
  const hb = createFreshHeartbeat(now);

  const res1 = await evaluateSystemAlerts(repo, { now, heartbeat: hb, skipDiskCheck: true });
  const alert = res1.find((a) => a.type === 'campaign_auto_paused' && a.campaign_id === 'camp-b1');
  assert.ok(alert, 'Expected campaign_auto_paused alert');
  assert.equal(alert.severity, 'critical');
  assert.equal(alert.status, 'open');

  // Resume campaign
  await repo.upsertRows('campaigns', [
    {
      id: 'camp-b1',
      name: 'Bounce Test Campaign',
      status: 'running',
      pause_reason: '',
      bounce_threshold_pct: 4,
    },
  ], 'id');

  const res2 = await evaluateSystemAlerts(repo, {
    now: new Date(now.getTime() + 60_000),
    heartbeat: createFreshHeartbeat(new Date(now.getTime() + 60_000)),
    skipDiskCheck: true,
  });
  const resolved = res2.find((a) => a.type === 'campaign_auto_paused' && a.campaign_id === 'camp-b1');
  assert.equal(resolved.status, 'resolved');
});

test('database connection failure helper returns critical open alert and severity ranking is ordered', () => {
  const dbAlert = buildDatabaseDownAlert(new Date('2026-12-24T12:00:00.000Z'));
  assert.equal(dbAlert.type, 'db_connection_failed');
  assert.equal(dbAlert.severity, 'critical');
  assert.equal(dbAlert.status, 'open');
  assert.ok(SEVERITY_RANK.critical > SEVERITY_RANK.warning);
  assert.ok(SEVERITY_RANK.warning > SEVERITY_RANK.info);
});
