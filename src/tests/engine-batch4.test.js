import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { InMemoryRepository } from '../lib/db/repository.js';
import {
  DEFAULT_MIN_BOUNCE_SAMPLE,
  computeStableInboxDelaySec,
  computeTransientRetryBackoffMs,
  evaluateBounceThreshold,
  getEffectiveInboxCap,
  runSchedulerTick,
} from '../lib/campaigns/scheduler.js';
import { buildPatchedInbox, resolveWarmupStartDate } from '../lib/campaigns/schedule-math.js';
import {
  beginDelivery,
  readDelivery,
  transitionDelivery,
} from '../lib/campaigns/delivery-state.js';
import {
  resumeCampaign,
  retryPausedLeads,
} from '../lib/campaigns/service.js';
import { runReplyBounceWorker } from '../lib/campaigns/reply-worker.js';
import { handleRetryPaused } from '../app/api/campaigns/[id]/retry-paused/route.js';

function withEnv(overrides, fn) {
  const saved = {};
  for (const key of Object.keys(overrides)) {
    saved[key] = process.env[key];
    if (overrides[key] === undefined) delete process.env[key];
    else process.env[key] = overrides[key];
  }
  const restore = () => {
    for (const key of Object.keys(overrides)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  };
  try {
    const result = fn();
    if (result && typeof result.then === 'function') {
      return result.finally(restore);
    }
    restore();
    return result;
  } catch (err) {
    restore();
    throw err;
  }
}

function makeBatch4Fixture({
  leadCount = 5,
  minDelaySec = 0,
  maxDelaySec = 0,
  dailyCap = 100,
  hourlyCap = 100,
  dailyLimit = 100,
  bounceThresholdPct = 4,
} = {}) {
  const now = new Date('2026-11-30T15:00:00.000Z'); // Monday 10:00 EST / 15:00 UTC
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
          name: 'Batch 4 Campaign',
          status: 'running',
          lead_filter_json: {},
          inbox_ids_json: ['inb-1'],
          per_inbox_daily_cap: dailyCap,
          rotation_rule: 'round_robin',
          timezone: 'UTC',
          timezone_mode: 'fixed',
          sending_days_json: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
          window_start: '00:00',
          window_end: '23:59',
          daily_limit: dailyLimit,
          min_delay_sec: minDelaySec,
          max_delay_sec: maxDelaySec,
          stop_on_reply: true,
          stop_on_bounce: true,
          stop_on_unsubscribe: true,
          bounce_threshold_pct: bounceThresholdPct,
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
          body: 'Hi {{first_name}}, quick note.',
          variants_json: [],
        },
        {
          id: 'step-2',
          campaign_id: 'camp-1',
          step_number: 2,
          delay_days_min: 2,
          delay_days_max: 2,
          subject: '',
          body: 'Following up, {{first_name}}.',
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
          daily_cap: dailyCap,
          hourly_cap: hourlyCap,
          timezone: 'UTC',
          warmup_enabled: false,
          warmup_start_date: '',
          warmup_start_cap: 5,
          warmup_increment_per_day: 3,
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
// ENG-09: Stable per-send pacing delay (never collapses to min_delay_sec)
// ---------------------------------------------------------------------------
test('ENG-09: computeStableInboxDelaySec is deterministic per (inboxId, lastSentMs) and spans [min, max]', () => {
  const first = computeStableInboxDelaySec({
    inboxId: 'inb-1',
    lastSentMs: 1_764_514_800_000,
    minDelaySec: 120,
    maxDelaySec: 600,
  });
  for (let i = 0; i < 50; i += 1) {
    assert.equal(
      computeStableInboxDelaySec({
        inboxId: 'inb-1',
        lastSentMs: 1_764_514_800_000,
        minDelaySec: 120,
        maxDelaySec: 600,
      }),
      first
    );
  }

  const samples = [];
  for (let i = 0; i < 100; i += 1) {
    const val = computeStableInboxDelaySec({
      inboxId: 'inb-1',
      lastSentMs: 1_764_514_800_000 + i * 180_000,
      minDelaySec: 120,
      maxDelaySec: 600,
    });
    assert.ok(val >= 120 && val <= 600, `Delay ${val} out of [120, 600]`);
    samples.push(val);
  }
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  // Uniform [120, 600] has mean 360; confirm it does not collapse near 120
  assert.ok(mean > 260 && mean < 460, `Expected mean near 360, got ${mean}`);
  assert.ok(samples.some((s) => s > 480), 'Expected delays reaching upper range');
});

test('ENG-09: scheduler honors stable pacing delay across 40 due leads and repeated ticks without collapsing to min', async () => {
  const { now, seed } = makeBatch4Fixture({ leadCount: 40, minDelaySec: 120, maxDelaySec: 600 });
  const repo = new InMemoryRepository(seed);

  let sentCount = 0;
  const sender = async (payload) => {
    sentCount += 1;
    return { messageId: payload.messageId, threadId: payload.messageId };
  };

  // Pick a timestamp whose deterministic delay is comfortably above minDelaySec (e.g. > 200s)
  let t0Ms = now.getTime();
  while (
    computeStableInboxDelaySec({
      inboxId: 'inb-1',
      lastSentMs: t0Ms,
      minDelaySec: 120,
      maxDelaySec: 600,
    }) < 240
  ) {
    t0Ms += 1000;
  }
  const expectedDelaySec = computeStableInboxDelaySec({
    inboxId: 'inb-1',
    lastSentMs: t0Ms,
    minDelaySec: 120,
    maxDelaySec: 600,
  });

  // Tick 1 at t0: sends exactly 1 email; remaining 39 due leads are deferred by stable pacing
  const tick1 = await runSchedulerTick({ repo, now: new Date(t0Ms), sender });
  assert.equal(tick1.sent, 1);

  // Tick 2 at t0 + 125s (past min_delay_sec=120, but well before expectedDelaySec >= 240):
  // Even with 39 due leads looping and adversarial rng returning 0, MUST send 0!
  const tickMin = await runSchedulerTick({
    repo,
    now: new Date(t0Ms + 125_000),
    sender,
    rng: () => 0,
  });
  assert.equal(tickMin.sent, 0, 'Pacing must NOT collapse to min_delay_sec across 39 due leads');

  // Tick 3 at t0 + expectedDelaySec - 2s: still blocked
  const tickJustBefore = await runSchedulerTick({
    repo,
    now: new Date(t0Ms + Math.floor(expectedDelaySec * 1000) - 2000),
    sender,
    rng: () => 0,
  });
  assert.equal(tickJustBefore.sent, 0);

  // Tick 4 at t0 + expectedDelaySec + 1s: releases exactly 1 send, then re-anchors delay to new lastSentMs
  const tickRelease = await runSchedulerTick({
    repo,
    now: new Date(t0Ms + Math.ceil(expectedDelaySec * 1000) + 1000),
    sender,
    rng: () => 0,
  });
  assert.equal(tickRelease.sent, 1);
  assert.equal(sentCount, 2);
});

// ---------------------------------------------------------------------------
// ENG-13: Bounce threshold math (unique leads, sane minSample, fresh resume window)
// ---------------------------------------------------------------------------
test('ENG-13: evaluateBounceThreshold counts unique bounced vs unique contacted leads and prevents dilution or double-counting', () => {
  const campaign = { id: 'camp-1', bounce_threshold_pct: 4 };
  assert.equal(DEFAULT_MIN_BOUNCE_SAMPLE, 20);

  // 1. Multi-step dilution check: 20 unique leads sent 3 steps each (60 sent rows), 2 unique leads bounce.
  // Old raw-row math: 2 / 60 = 3.33% (missed!). Unique-lead math: 2 / 20 = 10% > 4% (auto-pauses!).
  const multiStepLogs = [];
  for (let i = 1; i <= 20; i += 1) {
    for (let step = 1; step <= 3; step += 1) {
      multiStepLogs.push({
        id: `s-${i}-${step}`,
        campaign_id: 'camp-1',
        campaign_lead_id: `cl-${i}`,
        lead_id: `lead-${i}`,
        event_type: 'sent',
        created_at: `2026-11-30T10:0${step}:00.000Z`,
      });
    }
  }
  multiStepLogs.push(
    { id: 'b-1', campaign_id: 'camp-1', campaign_lead_id: 'cl-1', lead_id: 'lead-1', event_type: 'bounced', created_at: '2026-11-30T10:10:00.000Z' },
    { id: 'b-2', campaign_id: 'camp-1', campaign_lead_id: 'cl-2', lead_id: 'lead-2', event_type: 'bounced', created_at: '2026-11-30T10:11:00.000Z' }
  );
  const resDilution = evaluateBounceThreshold(campaign, multiStepLogs);
  assert.equal(resDilution.sent, 20);
  assert.equal(resDilution.bounced, 2);
  assert.equal(resDilution.ratePct, 10);
  assert.equal(resDilution.exceeded, true);

  // 2. Single typo & duplicate DSN check: 20 unique leads sent, 1 lead generates 3 duplicate bounce rows -> unique bounced = 1 (< 2) -> NO false auto-pause
  const singleTypoLogs = [];
  for (let i = 1; i <= 20; i += 1) {
    singleTypoLogs.push({
      id: `st-${i}`,
      campaign_id: 'camp-1',
      campaign_lead_id: `cl-${i}`,
      lead_id: `lead-${i}`,
      event_type: 'sent',
      created_at: '2026-11-30T10:00:00.000Z',
    });
  }
  singleTypoLogs.push(
    { id: 'dup-b1', campaign_id: 'camp-1', campaign_lead_id: 'cl-1', lead_id: 'lead-1', event_type: 'bounced', created_at: '2026-11-30T10:05:00.000Z' },
    { id: 'dup-b2', campaign_id: 'camp-1', campaign_lead_id: 'cl-1', lead_id: 'lead-1', event_type: 'bounced', created_at: '2026-11-30T10:06:00.000Z' },
    { id: 'dup-b3', campaign_id: 'camp-1', campaign_lead_id: 'cl-1', lead_id: 'lead-1', event_type: 'bounced', created_at: '2026-11-30T10:07:00.000Z' }
  );
  const resTypo = evaluateBounceThreshold(campaign, singleTypoLogs);
  assert.equal(resTypo.sent, 20);
  assert.equal(resTypo.bounced, 1);
  assert.equal(resTypo.exceeded, false);

  // 3. Small sample (< 20): 10 unique leads sent, 2 bounce (20%) -> below minSample 20 -> does not trigger yet
  const smallSample = singleTypoLogs.slice(0, 10).concat([
    { id: 'sb-1', campaign_id: 'camp-1', campaign_lead_id: 'cl-1', event_type: 'bounced', created_at: '2026-11-30T10:05:00.000Z' },
    { id: 'sb-2', campaign_id: 'camp-1', campaign_lead_id: 'cl-2', event_type: 'bounced', created_at: '2026-11-30T10:06:00.000Z' },
  ]);
  assert.equal(evaluateBounceThreshold(campaign, smallSample).exceeded, false);

  // 4. Synchronous Step 1 bounce burst (0 sent logs, 20 bounced logs on a dead list) -> MUST auto-pause!
  const deadListLogs = Array.from({ length: 20 }, (_, i) => ({
    id: `dead-${i}`,
    campaign_id: 'camp-1',
    campaign_lead_id: `cl-${i + 1}`,
    lead_id: `lead-${i + 1}`,
    event_type: 'bounced',
    created_at: '2026-11-30T10:00:00.000Z',
  }));
  const resDead = evaluateBounceThreshold(campaign, deadListLogs);
  assert.equal(resDead.sent, 20);
  assert.equal(resDead.bounced, 20);
  assert.equal(resDead.ratePct, 100);
  assert.equal(resDead.exceeded, true);
});

test('ENG-13: resuming after bounce auto-pause evaluates a fresh window, and a new bounce burst still auto-pauses', async () => {
  await withEnv({ NEXT_PUBLIC_APP_URL: 'https://outreach.example.com', NODE_ENV: 'test' }, async () => {
    const { now, seed } = makeBatch4Fixture({ leadCount: 25, minDelaySec: 0, maxDelaySec: 0 });
    // Pre-resume historical burst: 20 unique leads contacted, 4 bounced (20% > 4%) -> campaign auto-paused
    seed.campaigns[0].status = 'paused';
    seed.campaigns[0].pause_reason = 'Auto-paused because bounce rate reached 20%';
    for (let i = 1; i <= 20; i += 1) {
      seed.send_log.push({
        id: `old-sent-${i}`,
        campaign_id: 'camp-1',
        campaign_lead_id: `old-cl-${i}`,
        lead_id: `old-lead-${i}`,
        inbox_id: 'inb-1',
        step_number: 1,
        event_type: 'sent',
        created_at: '2026-11-29T12:00:00.000Z',
      });
    }
    for (let i = 1; i <= 4; i += 1) {
      seed.send_log.push({
        id: `old-bounce-${i}`,
        campaign_id: 'camp-1',
        campaign_lead_id: `old-cl-${i}`,
        lead_id: `old-lead-${i}`,
        inbox_id: 'inb-1',
        step_number: 1,
        event_type: 'bounced',
        created_at: '2026-11-29T12:05:00.000Z',
      });
    }

    const repo = new InMemoryRepository(seed);
    const resumeAt = new Date('2026-11-30T14:00:00.000Z');
    await resumeCampaign('camp-1', repo, resumeAt);

    // Verify campaign_resumed marker was written
    const afterResume = await repo.loadTables(['campaigns', 'send_log']);
    assert.equal(afterResume.campaigns[0].status, 'running');
    assert.ok(afterResume.send_log.some((l) => l.event_type === 'campaign_resumed'));

    // First post-resume tick at 15:00Z: send to 18 clean leads -> MUST NOT immediately re-pause from pre-resume bounces!
    const cleanSender = async (payload) => ({
      messageId: payload.messageId,
      threadId: payload.messageId,
    });
    // Cap daily_limit to 18 first so we can inject a real bounce burst right after
    await repo.upsertRows('campaigns', [{ ...afterResume.campaigns[0], daily_limit: 18 }]);
    const tick1 = await runSchedulerTick({ repo, now, sender: cleanSender });
    assert.equal(tick1.sent, 18);
    assert.equal(tick1.autoPausedCampaigns, 0);

    // 1 single async bounce via reply-worker out of 18 sent -> below minSample 20 and minBounces 2 -> stays running!
    const afterTick1 = await repo.loadTables(['campaign_leads']);
    const firstCl = afterTick1.campaign_leads.find((cl) => cl.id === 'cl-1');
    const poll1 = await runReplyBounceWorker({
      repo,
      now: new Date('2026-11-30T15:05:00.000Z'),
      poller: async () => [
        {
          fromEmail: 'mailer-daemon@googlemail.com',
          subject: 'Delivery Status Notification (Failure)',
          text: '550 5.1.1 The email account <lead1@example.test> does not exist.',
          messageId: '<dsn-single-1@google.com>',
          inReplyTo: firstCl.message_id,
          references: [firstCl.message_id],
          headers: { 'auto-submitted': 'auto-replied' },
        },
      ],
    });
    assert.equal(poll1.bounces, 1);
    assert.equal(poll1.autoPausedCampaigns, 0, 'Single bounce out of 18 post-resume leads must not auto-pause');

    // Now simulate a REAL post-resume bounce burst on leads 19 & 20 (sync 550 5.1.1 user unknown) -> 3/20 = 15% > 4%
    const mid = await repo.loadTables(['campaigns']);
    await repo.upsertRows('campaigns', [{ ...mid.campaigns[0], daily_limit: 100 }]);
    const deadSender = async () => {
      const err = new Error('550 5.1.1 The email account does not exist');
      err.responseCode = 550;
      throw err;
    };
    const tick2 = await runSchedulerTick({
      repo,
      now: new Date('2026-11-30T15:10:00.000Z'),
      sender: deadSender,
      maxRetries: 0,
      sleep: async () => {},
    });
    assert.equal(tick2.bounced, 2);
    assert.equal(tick2.autoPausedCampaigns, 1);

    const finalTables = await repo.loadTables(['campaigns']);
    assert.equal(finalTables.campaigns[0].status, 'paused');
    assert.match(finalTables.campaigns[0].pause_reason, /bounce rate reached 15%/i);
    assert.match(finalTables.campaigns[0].pause_reason, /Resume/i);
  });
});

// ---------------------------------------------------------------------------
// ENG-14: Transient send-error backoff & safe retry-paused API + UI
// ---------------------------------------------------------------------------
test('ENG-14: transient send errors back off exponentially (15m -> 60m) and pause on 3rd failure', async () => {
  assert.equal(computeTransientRetryBackoffMs(1), 15 * 60_000);
  assert.equal(computeTransientRetryBackoffMs(2), 60 * 60_000);
  assert.equal(computeTransientRetryBackoffMs(3), 4 * 3_600_000);

  const { now, seed } = makeBatch4Fixture({ leadCount: 1 });
  const repo = new InMemoryRepository(seed);

  let sendCalls = 0;
  const transientFailSender = async () => {
    sendCalls += 1;
    const err = new Error('451 4.7.0 Temporary rate limit, try again later');
    err.responseCode = 451;
    throw err;
  };

  // Attempt 1 at T0 -> fails transiently, sets next_send_at = T0 + 15m, keeps lead pending
  const t0 = now.getTime();
  await runSchedulerTick({
    repo,
    now: new Date(t0),
    sender: transientFailSender,
    maxRetries: 0,
    maxInboxConsecutiveErrors: 10,
    sleep: async () => {},
  });
  assert.equal(sendCalls, 1);
  let cl = (await repo.getAll('campaign_leads'))[0];
  assert.equal(cl.status, 'pending');
  assert.equal(cl.error_count, 1);
  assert.equal(cl.next_send_at, new Date(t0 + 15 * 60_000).toISOString());
  assert.match(cl.last_error, /15 minutes/i);

  // Tick at T0 + 2 min -> MUST NOT retry yet!
  await runSchedulerTick({
    repo,
    now: new Date(t0 + 2 * 60_000),
    sender: transientFailSender,
    maxRetries: 0,
    maxInboxConsecutiveErrors: 10,
    sleep: async () => {},
  });
  assert.equal(sendCalls, 1, 'Lead should still be in 15m backoff');

  // Attempt 2 at T0 + 16 min -> fails transiently again, sets next_send_at = T0 + 16m + 60m
  const t2 = t0 + 16 * 60_000;
  await runSchedulerTick({
    repo,
    now: new Date(t2),
    sender: transientFailSender,
    maxRetries: 0,
    maxInboxConsecutiveErrors: 10,
    sleep: async () => {},
  });
  assert.equal(sendCalls, 2);
  cl = (await repo.getAll('campaign_leads'))[0];
  assert.equal(cl.status, 'pending');
  assert.equal(cl.error_count, 2);
  assert.equal(cl.next_send_at, new Date(t2 + 60 * 60_000).toISOString());
  assert.match(cl.last_error, /60 minutes/i);

  // Tick at T2 + 30 min -> MUST NOT retry yet!
  await runSchedulerTick({
    repo,
    now: new Date(t2 + 30 * 60_000),
    sender: transientFailSender,
    maxRetries: 0,
    maxInboxConsecutiveErrors: 10,
    sleep: async () => {},
  });
  assert.equal(sendCalls, 2, 'Lead should still be in 60m backoff');

  // Attempt 3 at T2 + 61 min -> reaches maxLeadErrors (3) and pauses cleanly
  const t3 = t2 + 61 * 60_000;
  await runSchedulerTick({
    repo,
    now: new Date(t3),
    sender: transientFailSender,
    maxRetries: 0,
    maxInboxConsecutiveErrors: 10,
    sleep: async () => {},
  });
  assert.equal(sendCalls, 3);
  cl = (await repo.getAll('campaign_leads'))[0];
  assert.equal(cl.status, 'paused');
  assert.equal(cl.next_send_at, '');
  assert.match(cl.last_error, /Retry paused leads/i);
});

test('ENG-14: retryPausedLeads and API strictly refuse claimed, accepted, uncertain, committed, and suppressed leads while allowing safe definitively_failed leads', async () => {
  const { now, seed } = makeBatch4Fixture({ leadCount: 7 });
  // Configure all 7 leads as paused with distinct delivery journal states:
  // cl-1: Step 1 definitively_failed (transient max attempts reached) -> SAFE
  // cl-2: Step 1 committed, Step 2 definitively_failed (policy rejection) -> SAFE (in_progress, same thread)
  // cl-3: Step 1 claimed -> MUST REFUSE
  // cl-4: Step 1 accepted -> MUST REFUSE
  // cl-5: Step 1 uncertain -> MUST REFUSE
  // cl-6: Step 1 committed (enrollment still at step 0) -> MUST REFUSE
  // cl-7: Step 1 definitively_failed, but email is suppressed -> MUST REFUSE
  for (const cl of seed.campaign_leads) {
    cl.status = 'paused';
    cl.next_send_at = '';
    cl.error_count = 3;
    cl.last_error = 'Paused for test';
  }
  seed.campaign_leads[1].current_step = 1;
  seed.campaign_leads[1].assigned_inbox_id = 'inb-1';
  seed.campaign_leads[1].thread_id = '<orig-thread@ourdomain.test>';
  seed.campaign_leads[1].message_id = '<orig-step1@ourdomain.test>';
  seed.campaign_leads[1].step1_subject = 'Hello Lead2';
  seed.suppression_list.push({
    id: 'sup-7',
    email: 'lead7@example.test',
    reason: 'unsubscribed',
    created_at: now.toISOString(),
  });

  const repo = new InMemoryRepository(seed);

  // Seed journals matching each state
  const j1Key = 'camp-1:cl-1:step-1:1';
  const j1 = (await beginDelivery(repo, j1Key, {
    campaign_lead_id: 'cl-1',
    step_number: 1,
    inbox_id: 'inb-1',
    senderEmail: 'sender@ourdomain.test',
  })).record;
  await transitionDelivery(repo, j1, 'definitively_failed', { retryable: true, attempt: 3, reason: '451 rate limit' });

  const j2s1 = (await beginDelivery(repo, 'camp-1:cl-2:step-1:1', {
    campaign_lead_id: 'cl-2',
    step_number: 1,
    inbox_id: 'inb-1',
    senderEmail: 'sender@ourdomain.test',
  })).record;
  await transitionDelivery(repo, j2s1, 'accepted', { messageId: '<orig-step1@ourdomain.test>' });
  await transitionDelivery(repo, j2s1, 'committed');

  const j2s2Key = 'camp-1:cl-2:step-2:2';
  const j2s2 = (await beginDelivery(repo, j2s2Key, {
    campaign_lead_id: 'cl-2',
    step_number: 2,
    inbox_id: 'inb-1',
    senderEmail: 'sender@ourdomain.test',
  })).record;
  await transitionDelivery(repo, j2s2, 'definitively_failed', { retryable: false, reason: '550 5.7.1 policy rejection' });

  const j3Key = 'camp-1:cl-3:step-1:1';
  await beginDelivery(repo, j3Key, {
    campaign_lead_id: 'cl-3',
    step_number: 1,
    inbox_id: 'inb-1',
    senderEmail: 'sender@ourdomain.test',
  }); // remains 'claimed'

  const j4Key = 'camp-1:cl-4:step-1:1';
  const j4 = (await beginDelivery(repo, j4Key, {
    campaign_lead_id: 'cl-4',
    step_number: 1,
    inbox_id: 'inb-1',
    senderEmail: 'sender@ourdomain.test',
  })).record;
  await transitionDelivery(repo, j4, 'accepted');

  const j5Key = 'camp-1:cl-5:step-1:1';
  const j5 = (await beginDelivery(repo, j5Key, {
    campaign_lead_id: 'cl-5',
    step_number: 1,
    inbox_id: 'inb-1',
    senderEmail: 'sender@ourdomain.test',
  })).record;
  await transitionDelivery(repo, j5, 'uncertain', { reason: 'ETIMEDOUT after DATA' });

  const j6Key = 'camp-1:cl-6:step-1:1';
  const j6 = (await beginDelivery(repo, j6Key, {
    campaign_lead_id: 'cl-6',
    step_number: 1,
    inbox_id: 'inb-1',
    senderEmail: 'sender@ourdomain.test',
  })).record;
  await transitionDelivery(repo, j6, 'accepted');
  await transitionDelivery(repo, j6, 'committed');

  const j7Key = 'camp-1:cl-7:step-1:1';
  const j7 = (await beginDelivery(repo, j7Key, {
    campaign_lead_id: 'cl-7',
    step_number: 1,
    inbox_id: 'inb-1',
    senderEmail: 'sender@ourdomain.test',
  })).record;
  await transitionDelivery(repo, j7, 'definitively_failed', { retryable: false, reason: 'policy' });

  // 1. Test API handler when targeting ONLY an uncertain lead -> MUST return HTTP 409
  const reqRefusedOnly = new Request('http://localhost/api/campaigns/camp-1/retry-paused', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ campaign_lead_ids: ['cl-5'] }),
  });
  const res409 = await handleRetryPaused(
    reqRefusedOnly,
    { params: Promise.resolve({ id: 'camp-1' }) },
    { retryFn: (id, body) => retryPausedLeads(id, body, repo, now) }
  );
  assert.equal(res409.status, 409);
  const body409 = await res409.json();
  assert.equal(body409.ok, false);
  assert.equal(body409.retried_count, 0);
  assert.equal(body409.refused_count, 1);
  assert.equal(body409.refused[0].blocked_state, 'uncertain');
  assert.match(body409.error.message, /worker:recover/i);

  // 2. Test API handler across ALL paused leads -> retries ONLY cl-1 & cl-2, refuses cl-3..cl-7
  const reqAll = new Request('http://localhost/api/campaigns/camp-1/retry-paused', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  const res200 = await handleRetryPaused(
    reqAll,
    { params: Promise.resolve({ id: 'camp-1' }) },
    { retryFn: (id, body) => retryPausedLeads(id, body, repo, now) }
  );
  assert.equal(res200.status, 200);
  const body200 = await res200.json();
  assert.equal(body200.retried_count, 2);
  assert.deepEqual(body200.retried_ids.sort(), ['cl-1', 'cl-2']);
  assert.equal(body200.refused_count, 5);

  const refusedById = new Map(body200.refused.map((r) => [r.campaign_lead_id, r]));
  assert.equal(refusedById.get('cl-3')?.blocked_state, 'claimed');
  assert.equal(refusedById.get('cl-4')?.blocked_state, 'accepted');
  assert.equal(refusedById.get('cl-5')?.blocked_state, 'uncertain');
  assert.equal(refusedById.get('cl-6')?.blocked_state, 'committed');
  assert.equal(refusedById.get('cl-7')?.code, 'SUPPRESSED');

  // Verify safe journals kept their original deterministic Message-ID and recorded operator audit trail
  const j1After = await readDelivery(repo, j1Key);
  assert.equal(j1After.messageId, j1.messageId);
  assert.equal(j1After.state, 'definitively_failed');
  assert.equal(j1After.retryable, true);
  assert.equal(j1After.attempt, 0);
  assert.ok(j1After.prior_attempts.some((p) => p.evidence === 'operator_retry_paused'));

  // Verify unsafe journals were NOT modified
  assert.equal((await readDelivery(repo, j3Key)).state, 'claimed');
  assert.equal((await readDelivery(repo, j4Key)).state, 'accepted');
  assert.equal((await readDelivery(repo, j5Key)).state, 'uncertain');
  assert.equal((await readDelivery(repo, j6Key)).state, 'committed');

  // Verify enrollments: cl-1 -> pending, cl-2 -> in_progress (same thread), cl-3..cl-7 -> STILL paused!
  const enrollmentsAfter = await repo.getAll('campaign_leads');
  const byId = new Map(enrollmentsAfter.map((e) => [e.id, e]));
  assert.equal(byId.get('cl-1').status, 'pending');
  assert.equal(byId.get('cl-1').error_count, 0);
  assert.equal(byId.get('cl-2').status, 'in_progress');
  assert.equal(byId.get('cl-2').thread_id, '<orig-thread@ourdomain.test>');
  for (const blockedId of ['cl-3', 'cl-4', 'cl-5', 'cl-6', 'cl-7']) {
    assert.equal(byId.get(blockedId).status, 'paused', `${blockedId} must remain paused`);
  }

  // 3. Also assert runSchedulerTick itself blocks if an unresolved accepted journal (cl-4) exists without snapshot
  await assert.rejects(
    () =>
      runSchedulerTick({
        repo,
        now: new Date(now.getTime() + 60_000),
        sender: async () => {
          throw new Error('Sender must not be called while reconciliation is blocked');
        },
      }),
    (err) => err?.code === 'RECONCILIATION_BLOCKED'
  );
});

test('ENG-14: retried definitively_failed leads send cleanly on next scheduler tick reusing deterministic Message-ID', async () => {
  const { now, seed } = makeBatch4Fixture({ leadCount: 2 });
  seed.campaign_leads[0].status = 'paused';
  seed.campaign_leads[0].error_count = 3;
  seed.campaign_leads[0].next_send_at = '';
  seed.campaign_leads[1].status = 'paused';
  seed.campaign_leads[1].current_step = 1;
  seed.campaign_leads[1].assigned_inbox_id = 'inb-1';
  seed.campaign_leads[1].thread_id = '<t2@ourdomain.test>';
  seed.campaign_leads[1].message_id = '<m2@ourdomain.test>';
  seed.campaign_leads[1].step1_subject = 'Hello Lead2';
  seed.campaign_leads[1].next_send_at = '';

  const repo = new InMemoryRepository(seed);
  const j1 = (await beginDelivery(repo, 'camp-1:cl-1:step-1:1', {
    campaign_lead_id: 'cl-1',
    step_number: 1,
    inbox_id: 'inb-1',
    senderEmail: 'sender@ourdomain.test',
  })).record;
  await transitionDelivery(repo, j1, 'definitively_failed', { retryable: true, attempt: 3, reason: '451 temp' });

  const j2s2 = (await beginDelivery(repo, 'camp-1:cl-2:step-2:2', {
    campaign_lead_id: 'cl-2',
    step_number: 2,
    inbox_id: 'inb-1',
    senderEmail: 'sender@ourdomain.test',
  })).record;
  await transitionDelivery(repo, j2s2, 'definitively_failed', { retryable: false, reason: '550 5.7.1 policy' });

  const retryRes = await retryPausedLeads('camp-1', {}, repo, now);
  assert.equal(retryRes.retried_count, 2);

  const sentPayloads = [];
  const tick = await runSchedulerTick({
    repo,
    now: new Date(now.getTime() + 60_000),
    sender: async (payload) => {
      sentPayloads.push(payload);
      return { messageId: payload.messageId, threadId: payload.threadId || payload.messageId };
    },
    replyLookup: async () => null,
  });
  assert.equal(tick.sent, 2);
  const sent1 = sentPayloads.find((p) => p.to === 'lead1@example.test');
  const sent2 = sentPayloads.find((p) => p.to === 'lead2@example.test');
  assert.equal(sent1.messageId, j1.messageId, 'Reopened retry must keep deterministic Message-ID');
  assert.equal(sent2.messageId, j2s2.messageId, 'Reopened Step 2 retry must keep deterministic Message-ID');
  assert.equal(sent2.inReplyTo, '<m2@ourdomain.test>');
  assert.equal(sent2.subject, 'Re: Hello Lead2');

  // Verify UI exposes the retry-paused control and safety guidance
  const modalSrc = await fs.readFile(path.join(process.cwd(), 'src/components/CampaignAnalyticsModal.jsx'), 'utf8');
  assert.match(modalSrc, /\/retry-paused/);
  assert.match(modalSrc, /Retry paused leads/);
});

test('ENG-14: retryPausedLeads rejects permanently stopped campaigns', async () => {
  const { now, seed } = makeBatch4Fixture({ leadCount: 1 });
  seed.campaigns[0].status = 'stopped';
  seed.campaign_leads[0].status = 'paused';
  const repo = new InMemoryRepository(seed);

  await assert.rejects(
    () => retryPausedLeads('camp-1', {}, repo, now),
    /permanently stopped/i
  );
});

// ---------------------------------------------------------------------------
// ENG-19: Warmup ramp fail-safe & restart when toggled ON later
// ---------------------------------------------------------------------------
test('ENG-19: getEffectiveInboxCap falls back to lowest start cap on invalid/missing/future warmup dates (never NaN or unlimited)', () => {
  const now = new Date('2026-12-10T15:00:00.000Z');
  const camp = { per_inbox_daily_cap: 50 };

  const invalidCases = [
    { warmup_start_date: 'not-a-valid-date' },
    { warmup_start_date: '' },
    { warmup_start_date: null },
    { warmup_start_date: '2027-01-01T00:00:00.000Z' }, // future date
  ];

  for (const patch of invalidCases) {
    const cap = getEffectiveInboxCap(
      {
        daily_cap: 40,
        warmup_enabled: true,
        warmup_start_cap: 5,
        warmup_increment_per_day: 3,
        timezone: 'UTC',
        ...patch,
      },
      camp,
      now
    );
    assert.equal(Number.isFinite(cap), true, `Cap must be finite for ${JSON.stringify(patch)}`);
    assert.equal(cap, 5, `Invalid/missing/future start date must fall back to warmup_start_cap (5), got ${cap}`);
  }

  // Corrupted numeric fields also fall back safely
  const badNumbers = getEffectiveInboxCap(
    {
      daily_cap: 40,
      warmup_enabled: true,
      warmup_start_date: 'bad',
      warmup_start_cap: 'NaN',
      warmup_increment_per_day: 'oops',
    },
    camp,
    now
  );
  assert.equal(badNumbers, 5);

  // Ramp steps up cleanly after each full 24 hours and caps at daily_cap
  const day0Cap = getEffectiveInboxCap(
    {
      daily_cap: 40,
      warmup_enabled: true,
      warmup_start_date: '2026-12-10T04:00:00.000Z',
      warmup_start_cap: 5,
      warmup_increment_per_day: 4,
      timezone: 'America/New_York',
    },
    camp,
    new Date('2026-12-10T06:00:00.000Z')
  );
  assert.equal(day0Cap, 5, 'Within first 24h of warmup start, cap must stay at start_cap (5)');

  const day2Cap = getEffectiveInboxCap(
    {
      daily_cap: 40,
      warmup_enabled: true,
      warmup_start_date: '2026-12-10T04:00:00.000Z',
      warmup_start_cap: 5,
      warmup_increment_per_day: 4,
      timezone: 'America/New_York',
    },
    camp,
    new Date('2026-12-12T05:00:00.000Z')
  );
  assert.equal(day2Cap, 13, 'After 2 full days elapsed, cap should be 5 + 2*4 = 13');
});

test('ENG-19: turning warmup_enabled ON later restarts warmup_start_date to now (Day 0 cap)', () => {
  const existing = {
    id: 'inb-1',
    email: 'sender@ourdomain.test',
    daily_cap: 40,
    hourly_cap: 10,
    timezone: 'UTC',
    warmup_enabled: false,
    // Stale date from 6 months ago when inbox was originally created!
    warmup_start_date: '2026-06-01T00:00:00.000Z',
    warmup_start_cap: 5,
    warmup_increment_per_day: 3,
    status: 'active',
    consecutive_errors: 0,
    pause_reason: '',
    credentials_json: {},
  };

  const now = new Date('2026-12-10T15:00:00.000Z');
  const patched = buildPatchedInbox(existing, { warmup_enabled: true }, now);

  assert.equal(patched.warmup_enabled, true);
  assert.equal(patched.warmup_start_date, now.toISOString());
  assert.equal(
    getEffectiveInboxCap(patched, null, now),
    5,
    'Enabling warmup later must restart ramp at Day 0 warmup_start_cap (5), not full daily_cap (40)'
  );

  // Repairing a corrupt warmup_start_date when warmup is already enabled
  const repaired = buildPatchedInbox(
    { ...existing, warmup_enabled: true, warmup_start_date: 'corrupt-date' },
    { display_name: 'Updated Name' },
    now
  );
  assert.equal(repaired.warmup_start_date, now.toISOString());
  assert.equal(getEffectiveInboxCap(repaired, null, now), 5);

  // Explicit invalid warmup_start_date in API payload throws clear validation error
  assert.throws(
    () => resolveWarmupStartDate('not-a-date', now.toISOString()),
    /Invalid warmup_start_date/i
  );
});
