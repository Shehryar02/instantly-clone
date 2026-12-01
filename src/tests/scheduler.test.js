import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryRepository } from '../lib/sheets/repository.js';
import {
  assignLeadsToCampaign,
  pauseCampaign,
  resumeCampaign,
} from '../lib/campaigns/service.js';
import {
  getEffectiveInboxCap,
  isWithinSendingWindow,
  runSchedulerTick,
} from '../lib/campaigns/scheduler.js';
import { runReplyBounceWorker } from '../lib/campaigns/reply-worker.js';
import { computeCampaignAnalytics } from '../lib/campaigns/analytics.js';

function makeBaseSeed() {
  // 2026-11-30 is a Monday; 15:00 UTC is 10:00 AM America/New_York
  const now = new Date('2026-11-30T15:00:00.000Z');
  return {
    now,
    seed: {
      campaigns: [
        {
          id: 'camp-1',
          name: 'Q4 Outbound',
          status: 'running',
          lead_filter_json: {},
          inbox_ids_json: ['inb-1', 'inb-2'],
          per_inbox_daily_cap: 10,
          rotation_rule: 'round_robin',
          timezone: 'America/New_York',
          timezone_mode: 'fixed',
          sending_days_json: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
          window_start: '09:00',
          window_end: '17:00',
          daily_limit: 20,
          min_delay_sec: 120,
          max_delay_sec: 300,
          stop_on_reply: true,
          stop_on_bounce: true,
          stop_on_unsubscribe: true,
          bounce_threshold_pct: 4,
          physical_address: '100 Main St, NYC',
          unsubscribe_text: 'Unsubscribe',
          rr_cursor: 0,
          pause_reason: '',
        },
      ],
      campaign_steps: [
        {
          id: 'step-1',
          campaign_id: 'camp-1',
          step_number: 1,
          delay_days_min: 0,
          delay_days_max: 0,
          subject: 'Hello {{company}}',
          body: 'Hi {{first_name}}, quick intro.',
          variants_json: [],
        },
        {
          id: 'step-2',
          campaign_id: 'camp-1',
          step_number: 2,
          delay_days_min: 2,
          delay_days_max: 2,
          subject: '',
          body: 'Bumping this, {{first_name}}.',
          variants_json: [],
        },
      ],
      inboxes: [
        {
          id: 'inb-1',
          email: 'sender1@domain.com',
          display_name: 'Sender One',
          provider: 'smtp_imap',
          credentials_json: {},
          status: 'active',
          daily_cap: 30,
          warmup_enabled: false,
          sent_today: 0,
          sent_today_date: '2026-11-30',
          consecutive_errors: 0,
        },
        {
          id: 'inb-2',
          email: 'sender2@domain.com',
          display_name: 'Sender Two',
          provider: 'smtp_imap',
          credentials_json: {},
          status: 'active',
          daily_cap: 30,
          warmup_enabled: false,
          sent_today: 0,
          sent_today_date: '2026-11-30',
          consecutive_errors: 0,
        },
      ],
      leads: [
        {
          id: 'lead-1',
          name: 'Alice Carter',
          first_name: 'Alice',
          business: 'AlphaCo',
          email: 'alice@alphaco.com',
          verification: 'Valid',
          timezone: 'America/New_York',
        },
        {
          id: 'lead-2',
          name: 'Bob Martin',
          first_name: 'Bob',
          business: 'BetaInc',
          email: 'bob@betainc.com',
          verification: 'Valid',
          timezone: 'America/Los_Angeles', // 07:00 AM at 15:00 UTC
        },
        {
          id: 'lead-3',
          name: '',
          first_name: '',
          business: 'GammaLLC',
          email: 'charlie@gammallc.com',
          verification: 'Valid',
        },
        {
          id: 'lead-4',
          name: 'Dana Unverified',
          first_name: 'Dana',
          business: 'Delta',
          email: 'dana@delta.com',
          verification: 'Unverified',
        },
      ],
      campaign_leads: [],
      suppression_list: [],
      send_log: [],
    },
  };
}

test('sending window respects fixed vs per-lead timezone and allowed weekdays', () => {
  const { now, seed } = makeBaseSeed();
  const camp = seed.campaigns[0];
  const laLead = seed.leads[1]; // 07:00 in LA at 15:00Z

  assert.equal(isWithinSendingWindow(camp, laLead, now).allowed, true);

  const perLeadCamp = { ...camp, timezone_mode: 'per_lead' };
  assert.equal(isWithinSendingWindow(perLeadCamp, laLead, now).allowed, false);

  // Sunday 2026-11-29 should be blocked
  const sunday = new Date('2026-11-29T15:00:00.000Z');
  assert.equal(isWithinSendingWindow(camp, laLead, sunday).allowed, false);
});

test('warmup ramp gradually raises effective inbox daily cap', () => {
  const camp = { per_inbox_daily_cap: 50 };
  const inbox = {
    daily_cap: 40,
    warmup_enabled: true,
    warmup_start_date: '2026-11-25T00:00:00.000Z',
    warmup_start_cap: 5,
    warmup_increment_per_day: 4,
  };

  const day0 = new Date('2026-11-25T12:00:00.000Z');
  const day3 = new Date('2026-11-28T12:00:00.000Z');
  const day20 = new Date('2026-12-15T12:00:00.000Z');

  assert.equal(getEffectiveInboxCap(inbox, camp, day0), 5);
  assert.equal(getEffectiveInboxCap(inbox, camp, day3), 17);
  assert.equal(getEffectiveInboxCap(inbox, camp, day20), 40);
});

test('assignLeadsToCampaign enforces verification, suppression, and active-campaign dedup', async () => {
  const { seed } = makeBaseSeed();
  seed.suppression_list.push({ id: 'sup-1', email: 'bob@betainc.com', reason: 'unsubscribed' });
  seed.campaigns.push({ id: 'camp-other', name: 'Other', status: 'running' });
  seed.campaign_leads.push({
    id: 'cl-other',
    campaign_id: 'camp-other',
    lead_id: 'lead-3',
    status: 'in_progress',
  });

  const repo = new InMemoryRepository(seed);
  const res = await assignLeadsToCampaign('camp-1', {}, repo, new Date('2026-11-30T15:00:00Z'));

  assert.equal(res.added, 1); // Only lead-1 qualifies
  assert.equal(res.skipped.suppressed, 1); // lead-2
  assert.equal(res.skipped.active_in_other_campaign, 1); // lead-3
  assert.equal(res.skipped.unverified_or_invalid, 1); // lead-4
});

test('scheduler skips missing required variables, paces sends, and threads follow-ups from the same inbox', async () => {
  const { now, seed } = makeBaseSeed();
  // Remove lead-4 so we focus on lead-1, lead-2, lead-3
  seed.leads = seed.leads.slice(0, 3);
  const repo = new InMemoryRepository(seed);
  await assignLeadsToCampaign('camp-1', {}, repo, new Date('2026-11-30T15:00:00Z'));

  const sentCalls = [];
  const fakeSender = async (payload) => {
    sentCalls.push(payload);
    return {
      messageId: `<msg-${sentCalls.length}@domain.com>`,
      threadId: payload.threadId || `<thread-${sentCalls.length}@domain.com>`,
    };
  };

  // Tick 1: lead-1 sends on inb-1, lead-2 sends on inb-2 (round-robin), lead-3 skipped (missing first_name)
  const tick1 = await runSchedulerTick({ repo, now, sender: fakeSender, rng: () => 0 });
  assert.equal(tick1.sent, 2);
  assert.equal(tick1.skipped, 1);
  assert.equal(sentCalls[0].inbox.id, 'inb-1');
  assert.equal(sentCalls[1].inbox.id, 'inb-2');
  assert.equal(sentCalls[0].subject, 'Hello AlphaCo');

  const afterTick1 = await repo.loadTables(['campaign_leads']);
  const cl3 = afterTick1.campaign_leads.find((c) => c.lead_id === 'lead-3');
  assert.equal(cl3.status, 'skipped');
  assert.equal(cl3.skip_reason, 'missing_variable:first_name');

  const cl1 = afterTick1.campaign_leads.find((c) => c.lead_id === 'lead-1');
  assert.equal(cl1.current_step, 1);
  assert.equal(cl1.status, 'in_progress');
  assert.equal(cl1.assigned_inbox_id, 'inb-1');

  // Tick 2 only 30s later: blocked by human pacing (min_delay_sec=120) and step-2 delay_days=2
  const tooSoon = new Date(now.getTime() + 30_000);
  const tickEarly = await runSchedulerTick({ repo, now: tooSoon, sender: fakeSender, rng: () => 0 });
  assert.equal(tickEarly.sent, 0);

  // Tick 3 two days later: follow-ups send from SAME inbox with In-Reply-To / References and mark completed
  const twoDaysLater = new Date(now.getTime() + 2 * 86_400_000 + 60_000);
  const tick2 = await runSchedulerTick({ repo, now: twoDaysLater, sender: fakeSender, rng: () => 0 });
  assert.equal(tick2.sent, 2);
  assert.equal(tick2.completedCampaigns, 1);

  const followUpForLead1 = sentCalls[2];
  assert.equal(followUpForLead1.inbox.id, 'inb-1');
  assert.equal(followUpForLead1.subject, 'Re: Hello AlphaCo');
  assert.equal(followUpForLead1.inReplyTo, '<msg-1@domain.com>');
  assert.deepEqual(followUpForLead1.references, ['<thread-1@domain.com>', '<msg-1@domain.com>']);
});

test('pause and resume preserve lead step progress and thread state', async () => {
  const { now, seed } = makeBaseSeed();
  seed.leads = [seed.leads[0]];
  const repo = new InMemoryRepository(seed);
  await assignLeadsToCampaign('camp-1', {}, repo, new Date('2026-11-30T15:00:00Z'));

  const fakeSender = async (payload) => ({
    messageId: '<step1-id@domain.com>',
    threadId: payload.threadId || '<thread-id@domain.com>',
  });

  await runSchedulerTick({ repo, now, sender: fakeSender, rng: () => 0 });
  await pauseCampaign('camp-1', 'Weekend pause', repo);

  const dueAt = new Date(now.getTime() + 2 * 86_400_000 + 60_000);
  const whilePaused = await runSchedulerTick({ repo, now: dueAt, sender: fakeSender, rng: () => 0 });
  assert.equal(whilePaused.sent, 0);

  await resumeCampaign('camp-1', repo);
  const afterResume = await runSchedulerTick({ repo, now: dueAt, sender: fakeSender, rng: () => 0 });
  assert.equal(afterResume.sent, 1);

  const { campaign_leads } = await repo.loadTables(['campaign_leads']);
  assert.equal(campaign_leads[0].status, 'completed');
  assert.equal(campaign_leads[0].current_step, 2);
});

test('auth failure auto-pauses inbox and bounce rate threshold auto-pauses campaign', async () => {
  const { now, seed } = makeBaseSeed();
  seed.campaigns[0].inbox_ids_json = ['inb-1'];
  seed.leads = [seed.leads[0]];
  const repo = new InMemoryRepository(seed);
  await assignLeadsToCampaign('camp-1', {}, repo, new Date('2026-11-30T15:00:00Z'));

  const authFailSender = async () => {
    const err = new Error('535 5.7.8 Authentication failed');
    err.responseCode = 535;
    throw err;
  };

  const res = await runSchedulerTick({
    repo,
    now,
    sender: authFailSender,
    maxRetries: 1,
    sleep: async () => {},
  });
  assert.equal(res.autoPausedInboxes, 1);

  const { inboxes } = await repo.loadTables(['inboxes']);
  assert.equal(inboxes[0].status, 'auth_error');

  // Now test reply/OOO/bounce worker + bounce-rate auto-pause
  const seed2 = makeBaseSeed();
  seed2.seed.campaign_leads = [
    {
      id: 'cl-1',
      campaign_id: 'camp-1',
      lead_id: 'lead-1',
      assigned_inbox_id: 'inb-1',
      current_step: 1,
      status: 'in_progress',
      next_send_at: '2026-12-02T15:00:00.000Z',
      message_id: '<m1@domain.com>',
      thread_id: '<t1@domain.com>',
    },
    {
      id: 'cl-2',
      campaign_id: 'camp-1',
      lead_id: 'lead-2',
      assigned_inbox_id: 'inb-2',
      current_step: 1,
      status: 'in_progress',
      next_send_at: '2026-12-02T15:00:00.000Z',
      message_id: '<m2@domain.com>',
      thread_id: '<t2@domain.com>',
    },
  ];
  seed2.seed.send_log = Array.from({ length: 5 }, (_, idx) => ({
    id: `sl-${idx}`,
    campaign_id: 'camp-1',
    inbox_id: 'inb-1',
    event_type: 'sent',
    created_at: now.toISOString(),
  }));

  const repo2 = new InMemoryRepository(seed2.seed);
  const pollStats = await runReplyBounceWorker({
    repo: repo2,
    now,
    minBounceSample: 5,
    oooDelayDays: 4,
    poller: async ({ inbox }) => {
      if (inbox.id === 'inb-1') {
        return [
          {
            fromEmail: 'mailer-daemon@googlemail.com',
            subject: 'Delivery Status Notification (Failure)',
            text: '550 5.1.1 The email account <alice@alphaco.com> does not exist.',
            messageId: '<dsn-1@google.com>',
            inReplyTo: '<m1@domain.com>',
            references: ['<m1@domain.com>'],
            headers: { 'auto-submitted': 'auto-replied' },
          },
        ];
      }
      return [
        {
          fromEmail: 'bob@betainc.com',
          subject: 'Automatic reply: Out of Office',
          text: 'I am currently out of office until next week.',
          messageId: '<ooo-1@betainc.com>',
          inReplyTo: '<m2@domain.com>',
          references: ['<m2@domain.com>'],
          headers: { 'auto-submitted': 'auto-replied' },
        },
      ];
    },
  });

  assert.equal(pollStats.bounces, 1);
  assert.equal(pollStats.oooDelayed, 1);
  assert.equal(pollStats.autoPausedCampaigns, 1); // 1/5 = 20% > 4%

  const tables2 = await repo2.loadTables(['campaigns', 'campaign_leads', 'suppression_list', 'send_log', 'inboxes']);
  assert.equal(tables2.campaigns[0].status, 'paused');
  assert.equal(tables2.campaign_leads.find((c) => c.id === 'cl-1').status, 'bounced');
  assert.equal(tables2.campaign_leads.find((c) => c.id === 'cl-2').status, 'in_progress');
  // OOO delayed next_send_at by 4 days
  assert.equal(tables2.campaign_leads.find((c) => c.id === 'cl-2').next_send_at, '2026-12-06T15:00:00.000Z');
  assert.equal(tables2.suppression_list[0].email, 'alice@alphaco.com');
  assert.equal(tables2.suppression_list[0].reason, 'bounced');

  const analytics = computeCampaignAnalytics('camp-1', {
    campaignLeads: tables2.campaign_leads,
    sendLogs: tables2.send_log,
    inboxes: tables2.inboxes,
  });
  assert.equal(analytics.sent, 5);
  assert.equal(analytics.bounced, 1);
  assert.equal(analytics.ooo_replied, 1);
  assert.equal(analytics.bounce_rate_pct, 20);
});

test('human reply cuts off follow-ups and adds lead to suppression_list as warm_lead', async () => {
  const { now, seed } = makeBaseSeed();
  seed.leads = [seed.leads[0]];
  seed.campaign_leads = [
    {
      id: 'cl-warm-1',
      campaign_id: 'camp-1',
      lead_id: 'lead-1',
      assigned_inbox_id: 'inb-1',
      current_step: 1,
      status: 'in_progress',
      next_send_at: '2026-12-02T15:00:00.000Z',
      message_id: '<warm-m1@domain.com>',
      thread_id: '<warm-t1@domain.com>',
    },
  ];

  const repo = new InMemoryRepository(seed);
  const pollStats = await runReplyBounceWorker({
    repo,
    now,
    poller: async ({ inbox }) => {
      if (inbox.id !== 'inb-1') return [];
      return [
        {
          fromEmail: 'alice@alphaco.com',
          subject: 'Re: Hello AlphaCo',
          text: 'Yes, sounds interesting! Let us talk Thursday.',
          messageId: '<reply-1@alphaco.com>',
          inReplyTo: '<warm-m1@domain.com>',
          references: ['<warm-m1@domain.com>'],
          headers: {},
        },
      ];
    },
  });

  assert.equal(pollStats.replies, 1);

  const after = await repo.loadTables(['campaign_leads', 'suppression_list']);
  assert.equal(after.campaign_leads[0].status, 'replied');
  assert.equal(after.campaign_leads[0].next_send_at, '');
  assert.equal(after.suppression_list.length, 1);
  assert.equal(after.suppression_list[0].email, 'alice@alphaco.com');
  assert.equal(after.suppression_list[0].reason, 'warm_lead');

  // Verify follow-up tick never sends to this warm lead
  let sendCount = 0;
  const followUpDue = new Date('2026-12-02T16:00:00.000Z');
  await runSchedulerTick({
    repo,
    now: followUpDue,
    sender: async () => {
      sendCount += 1;
      return { messageId: '<x>', threadId: '<t>' };
    },
  });
  assert.equal(sendCount, 0);

  // Verify a new campaign also blocks enrolling this warm lead
  seed.campaigns.push({ id: 'camp-2', name: 'Follow-up Campaign', status: 'draft' });
  await repo.upsertRows('campaigns', [seed.campaigns[1]]);
  const assignRes = await assignLeadsToCampaign('camp-2', {}, repo);
  assert.equal(assignRes.added, 0);
  assert.equal(assignRes.skipped.suppressed, 1);
});
