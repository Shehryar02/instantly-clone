import test from 'node:test';
import assert from 'node:assert/strict';
import { acquireWorkerOwnership, withWorkerLock } from '../lib/campaigns/worker-state.js';
import { beginDelivery, listDeliveries, reconcileDeliveries } from '../lib/campaigns/delivery-state.js';
import { runSchedulerTick } from '../lib/campaigns/scheduler.js';
import { sendWithRetry } from '../lib/email/transport.js';
import { InMemoryRepository } from '../lib/db/repository.js';

const now = new Date('2026-12-13T12:00:00Z');

function fixture() {
  return new InMemoryRepository({
    campaigns: [{ id: 'camp', status: 'running', timezone: 'UTC', window_start: '00:00', window_end: '23:59', sending_days_json: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], inbox_ids_json: ['inbox'], daily_limit: 100, min_delay_sec: 0, max_delay_sec: 0 }],
    campaign_steps: [{ id: 'step', campaign_id: 'camp', step_number: 1, subject: 'Hi', body: 'Hello' }],
    leads: [{ id: 'lead', email: 'recipient@example.com', verification: 'Valid' }],
    campaign_leads: [{ id: 'enrollment', campaign_id: 'camp', lead_id: 'lead', current_step: 0, status: 'pending', next_send_at: '' }],
    inboxes: [{ id: 'inbox', email: 'sender@example.com', status: 'active', daily_cap: 30, hourly_cap: 10 }],
  });
}

test('PostgreSQL advisory lock allows only one active standalone worker and releases on exit', async () => {
  let held = false;
  const makeClient = () => {
    let owns = false;
    return {
      on() {},
      async connect() {},
      async query(sql) {
        if (sql.includes('pg_try_advisory_lock')) {
          if (held) return { rows: [{ acquired: false }] };
          held = true;
          owns = true;
          return { rows: [{ acquired: true }] };
        }
        if (sql.includes('pg_advisory_unlock') && owns) {
          held = false;
          owns = false;
        }
        return { rows: [] };
      },
      async end() {
        if (owns) {
          held = false;
          owns = false;
        }
      },
    };
  };

  const lease = await acquireWorkerOwnership({ createClient: makeClient });
  assert.equal(lease.mechanism, 'pg_advisory_lock');
  await assert.rejects(acquireWorkerOwnership({ createClient: makeClient }), /already owns/);
  await lease.release();
  const next = await acquireWorkerOwnership({ createClient: makeClient });
  await next.release();
});

test('withWorkerLock prevents concurrent in-memory mutations', async () => {
  const repo = fixture();
  let release;
  const gate = new Promise((r) => { release = r; });
  const first = withWorkerLock(repo, async () => { await gate; return 'first'; });
  const second = await withWorkerLock(repo, async () => 'second');
  assert.equal(second.busy, true);
  release();
  assert.equal(await first, 'first');
});

test('claimed delivery survives restart, becomes uncertain, and blocks duplicate send', async () => {
  const repo = fixture();
  await beginDelivery(repo, 'camp:enrollment:step:1', { campaign_lead_id: 'enrollment', step_number: 1, inbox_id: 'inbox' });
  const duplicate = await beginDelivery(repo, 'alt-key', { campaign_lead_id: 'enrollment', step_number: 1, inbox_id: 'inbox' });
  assert.equal(duplicate.created, false);
  const records = await listDeliveries(repo);
  assert.equal(records.length, 1);
  assert.equal(records[0].state, 'claimed');
  let sends = 0;
  await reconcileDeliveries(repo, now);
  await runSchedulerTick({ repo, now, sender: async () => { sends += 1; } });
  assert.equal(sends, 0);
  assert.equal(repo.tables.campaign_leads[0].status, 'paused');
  assert.equal(repo.tables.send_log.length, 0);
});

test('sending disabled leaves due campaigns unsent', async () => {
  process.env.OUTBOUND_SENDING_ENABLED = 'false';
  try {
    const repo = fixture();
    let sends = 0;
    const stats = await runSchedulerTick({ repo, now, sender: async () => { sends += 1; } });
    assert.equal(sends, 0);
    assert.equal(stats.sendingDisabled, true);
    assert.equal(repo.tables.campaign_leads[0].status, 'pending');
    await assert.rejects(sendWithRetry({}, { sender: async () => ({ messageId: '<x>' }) }), /disabled/);
  } finally {
    delete process.env.OUTBOUND_SENDING_ENABLED;
  }
});

test('ambiguous acceptance still performs one transport attempt', async () => {
  let sends = 0;
  const result = await sendWithRetry({ messageId: '<stable>' }, {
    sender: async () => { sends += 1; throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }); },
    sentLookup: async () => null,
    sleep: async () => {},
  });
  assert.equal(sends, 1);
  assert.equal(result.uncertain, true);
  assert.equal(result.ok, false);
});
