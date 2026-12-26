import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { InMemoryRepository } from '../lib/db/repository.js';
import { isRecipientAllowed, assertRecipientAllowed } from '../lib/campaigns/sending-policy.js';
import {
  beginDelivery,
  listDeliveries,
  transitionDelivery,
  sanitizeMessageIdDomain,
  buildDeterministicMessageId,
} from '../lib/campaigns/delivery-state.js';
import { runSchedulerTick } from '../lib/campaigns/scheduler.js';
import { resumeCampaign } from '../lib/campaigns/service.js';
import { sendTestEmail } from '../lib/campaigns/test-send.js';
import { sendWithRetry } from '../lib/email/transport.js';
import { validateMailHeaders } from '../lib/email/headers.js';
import { apiFailure } from '../lib/api/http.js';
import { classifyTestSendFailure } from '../lib/idempotency.js';
import { resolvePublicAppUrl } from '../lib/app-url.js';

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

function makeSeed(overrides = {}) {
  const nowIso = '2026-12-25T14:00:00.000Z';
  return {
    inboxes: [
      {
        id: 'inb-1',
        email: 'founder@acmesales.io',
        display_name: 'Founder',
        provider: 'smtp_imap',
        status: 'active',
        daily_cap: 50,
        hourly_cap: 25,
        sent_today: 0,
        sent_today_date: '2026-12-25',
        sent_this_hour: 0,
        sent_hour_key: '2026-12-25T14',
        consecutive_errors: 0,
        pause_reason: '',
        timezone: 'UTC',
        credentials_json: { smtp_host: '127.0.0.1', smtp_pass: 'x', imap_host: '127.0.0.1' },
      },
    ],
    campaigns: [
      {
        id: 'camp-1',
        name: 'Batch 1 Engine Campaign',
        status: 'running',
        inbox_ids_json: ['inb-1'],
        per_inbox_daily_cap: 50,
        rotation_rule: 'round_robin',
        sending_days_json: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
        window_start: '00:00',
        window_end: '23:59',
        timezone: 'UTC',
        timezone_mode: 'fixed',
        daily_limit: 50,
        min_delay_sec: 0,
        max_delay_sec: 0,
        stop_on_reply: true,
        stop_on_bounce: true,
        stop_on_unsubscribe: true,
        bounce_threshold_pct: 4,
        physical_address: '100 Main St, Austin, TX',
        unsubscribe_text: 'Unsubscribe',
        include_unsubscribe_footer: true,
        rr_cursor: 0,
        pause_reason: '',
        created_at: nowIso,
        updated_at: nowIso,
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
    leads: [
      { id: 'lead-1', email: 'allowed@example.com', first_name: 'Ada', name: 'Ada Lovelace', verification: 'Valid' },
    ],
    campaign_leads: [
      {
        id: 'cl-1',
        campaign_id: 'camp-1',
        lead_id: 'lead-1',
        assigned_inbox_id: '',
        current_step: 0,
        status: 'pending',
        next_send_at: nowIso,
        error_count: 0,
        last_error: '',
      },
    ],
    suppression_list: [],
    send_log: [],
    ...overrides,
  };
}

// ============================================================================
// ENG-01: SEND_ALLOWLIST pre-claim deferral & inbox protection
// ============================================================================

test('ENG-01: SEND_ALLOWLIST defers non-allowlisted leads without journals or inbox errors and sends them automatically once allowed', async () => {
  const now = new Date('2026-12-25T14:05:00.000Z');
  const blockedLeads = Array.from({ length: 10 }, (_, i) => ({
    id: `lead-b-${i}`,
    email: `blocked${i}@prospect.com`,
    first_name: `Lead${i}`,
    name: `Lead ${i}`,
    verification: 'Valid',
  }));
  const allowedLead = {
    id: 'lead-ok',
    email: 'vip@allowed.test',
    first_name: 'Vip',
    name: 'Vip User',
    verification: 'Valid',
  };
  const allLeads = [...blockedLeads, allowedLead];
  const repo = new InMemoryRepository(
    makeSeed({
      leads: allLeads,
      campaign_leads: allLeads.map((l, idx) => ({
        id: `cl-${idx}`,
        campaign_id: 'camp-1',
        lead_id: l.id,
        assigned_inbox_id: '',
        current_step: 0,
        status: 'pending',
        next_send_at: '2026-12-25T14:00:00.000Z',
        error_count: 0,
        last_error: '',
      })),
    })
  );

  const sentTo = [];
  const fakeSender = async (payload) => {
    sentTo.push(payload.to);
    return { messageId: payload.messageId, threadId: payload.messageId };
  };

  await withEnv({ SEND_ALLOWLIST: 'VIP@allowed.test' }, async () => {
    assert.equal(isRecipientAllowed('vip@allowed.test'), true);
    assert.equal(isRecipientAllowed('Name <VIP@allowed.test>'), true);
    assert.equal(isRecipientAllowed('blocked0@prospect.com'), false);

    // Run two ticks while allowlist is active — blocked leads must never poison journals or inbox
    const tick1 = await runSchedulerTick({ repo, now, sender: fakeSender, rng: () => 0 });
    assert.equal(tick1.sent, 1);
    assert.equal(tick1.failed, 0);
    assert.equal(tick1.allowlistBlocked, 10);
    assert.equal(tick1.deferred, 10);
    assert.deepEqual(sentTo, ['vip@allowed.test']);

    const tick2 = await runSchedulerTick({ repo, now: new Date(now.getTime() + 60_000), sender: fakeSender, rng: () => 0 });
    assert.equal(tick2.sent, 0);
    assert.equal(tick2.failed, 0);
    assert.equal(tick2.allowlistBlocked, 10);

    // Inbox must remain healthy with zero consecutive_errors
    const [inbox] = await repo.getAll('inboxes');
    assert.equal(inbox.status, 'active');
    assert.equal(inbox.consecutive_errors, 0);
    assert.equal(inbox.pause_reason, '');

    // Blocked leads have NO delivery_journals rows and remain pending with zero errors
    const journals = await listDeliveries(repo);
    assert.equal(journals.length, 1);
    assert.equal(journals[0].campaign_lead_id, 'cl-10');

    const cls = await repo.getAll('campaign_leads');
    const stillPending = cls.filter((cl) => cl.id !== 'cl-10');
    assert.equal(stillPending.length, 10);
    assert.ok(stillPending.every((cl) => cl.status === 'pending' && cl.error_count === 0 && !cl.last_error));
  });

  // Once SEND_ALLOWLIST is cleared, all 10 deferred leads send automatically on the next tick
  await withEnv({ SEND_ALLOWLIST: undefined }, async () => {
    const tick3 = await runSchedulerTick({
      repo,
      now: new Date(now.getTime() + 120_000),
      sender: fakeSender,
      rng: () => 0,
    });
    assert.equal(tick3.sent, 10);
    assert.equal(tick3.failed, 0);
    assert.equal(tick3.allowlistBlocked, 0);
    assert.equal(sentTo.length, 11);
  });
});

test('ENG-01: sendWithRetry forwards RECIPIENT_NOT_ALLOWED code and scheduler defense-in-depth never pauses inbox', async () => {
  await withEnv({ SEND_ALLOWLIST: 'only@allowed.test' }, async () => {
    assert.throws(
      () => assertRecipientAllowed('other@blocked.test'),
      (err) => err?.code === 'RECIPIENT_NOT_ALLOWED' && err.message.includes('SEND_ALLOWLIST')
    );

    const res = await sendWithRetry(
      { to: 'other@blocked.test', subject: 'Hi' },
      { sender: async () => { throw new Error('must not be called'); } }
    );
    assert.equal(res.ok, false);
    assert.equal(res.code, 'RECIPIENT_NOT_ALLOWED');
    assert.equal(res.uncertain, false);
  });

  // Simulate defense-in-depth: even if sender itself throws RECIPIENT_NOT_ALLOWED after beginDelivery
  const now = new Date('2026-12-25T14:05:00.000Z');
  const leads = [0, 1, 2, 3].map((i) => ({
    id: `l-${i}`,
    email: `lead${i}@example.com`,
    first_name: `L${i}`,
    verification: 'Valid',
  }));
  const repo = new InMemoryRepository(
    makeSeed({
      leads,
      campaign_leads: leads.map((l, i) => ({
        id: `cl-${i}`,
        campaign_id: 'camp-1',
        lead_id: l.id,
        current_step: 0,
        status: 'pending',
        next_send_at: '2026-12-25T14:00:00.000Z',
        error_count: 0,
      })),
    })
  );

  const policyFailSender = async () => {
    const err = new Error('Blocked by SEND_ALLOWLIST');
    err.code = 'RECIPIENT_NOT_ALLOWED';
    err.definitivelyRejected = true;
    throw err;
  };

  const tick = await runSchedulerTick({ repo, now, sender: policyFailSender, rng: () => 0 });
  assert.equal(tick.failed, 0);
  assert.equal(tick.allowlistBlocked, 4);
  const [inbox] = await repo.getAll('inboxes');
  assert.equal(inbox.status, 'active');
  assert.equal(inbox.consecutive_errors, 0);
  const journals = await listDeliveries(repo);
  assert.ok(journals.every((j) => j.state === 'definitively_failed' && j.retryable === true));
});

// ============================================================================
// ENG-02: Deterministic sender-domain Message-ID
// ============================================================================

test('ENG-02: sanitizeMessageIdDomain and buildDeterministicMessageId produce safe sender-domain IDs and preserve existing journals', async () => {
  assert.equal(sanitizeMessageIdDomain('founder@AcmeSales.IO'), 'acmesales.io');
  assert.equal(sanitizeMessageIdDomain('Jane <sales@mail.sub-domain.co.uk>'), 'mail.sub-domain.co.uk');
  assert.equal(sanitizeMessageIdDomain('bad@localhost'), '');
  assert.equal(sanitizeMessageIdDomain('bad@foo..bar.com'), '');
  assert.equal(sanitizeMessageIdDomain('bad@-leading.com'), '');
  assert.equal(sanitizeMessageIdDomain('bad@domain.invalid'), '');
  assert.equal(sanitizeMessageIdDomain('bad@evil.com\r\nBcc: x@y.com'), '');

  const id1 = buildDeterministicMessageId('k1', 'founder@acmesales.io');
  const id2 = buildDeterministicMessageId('k1', 'FOUNDER@ACMESALES.IO');
  assert.equal(id1, id2);
  assert.match(id1, /^<[a-f0-9]{64}@acmesales\.io>$/);

  const repo = new InMemoryRepository();
  const first = await beginDelivery(repo, 'camp:cl:step:1', {
    campaign_lead_id: 'cl-1',
    step_number: 1,
    inbox_id: 'inb-1',
    senderEmail: 'founder@acmesales.io',
  });
  assert.equal(first.created, true);
  assert.match(first.record.messageId, /^<[a-f0-9]{64}@acmesales\.io>$/);

  // Mark retryable failure, then retry with a different senderEmail — existing Message-ID MUST be preserved
  await transitionDelivery(repo, first.record, 'definitively_failed', { retryable: true });
  const retry = await beginDelivery(repo, 'camp:cl:step:1', {
    campaign_lead_id: 'cl-1',
    step_number: 1,
    inbox_id: 'inb-1',
    senderEmail: 'other@differentdomain.com',
  });
  assert.equal(retry.created, true);
  assert.equal(retry.record.messageId, first.record.messageId);
  assert.equal(retry.record.attempt, 2);
});

test('ENG-02: campaign sends (step 1 + follow-up threading) and test sends use sender-domain Message-IDs', async () => {
  const now = new Date('2026-12-25T14:05:00.000Z');
  const repo = new InMemoryRepository(makeSeed());

  const captured = [];
  const mockSender = async (payload) => {
    captured.push(payload);
    return { messageId: payload.messageId, threadId: payload.threadId || payload.messageId };
  };

  // Step 1 campaign send
  const tick1 = await runSchedulerTick({ repo, now, sender: mockSender, rng: () => 0 });
  assert.equal(tick1.sent, 1);
  assert.match(captured[0].messageId, /^<[a-f0-9]{64}@acmesales\.io>$/);
  assert.equal(captured[0].messageId.includes('outreachflow.invalid'), false);
  assert.doesNotThrow(() => validateMailHeaders(captured[0]));

  // Step 2 follow-up send in the same thread
  const followUpTime = new Date(now.getTime() + 3 * 86_400_000);
  const tick2 = await runSchedulerTick({
    repo,
    now: followUpTime,
    sender: mockSender,
    rng: () => 0,
    replyLookup: async () => null,
  });
  assert.equal(tick2.sent, 1);
  assert.match(captured[1].messageId, /^<[a-f0-9]{64}@acmesales\.io>$/);
  assert.notEqual(captured[1].messageId, captured[0].messageId);
  assert.equal(captured[1].inReplyTo, captured[0].messageId);
  assert.ok(captured[1].references.includes(captured[0].messageId));
  assert.ok(captured[1].references.every((ref) => /^<[^@\s]+@acmesales\.io>$/.test(ref)));
  assert.doesNotThrow(() => validateMailHeaders(captured[1]));

  // Test send also uses sender domain
  const [camp] = await repo.getAll('campaigns');
  const [inbox] = await repo.getAll('inboxes');
  const testCaptured = [];
  await sendTestEmail({
    repo,
    campaign: camp,
    requestId: '11111111-1111-4111-8111-111111111111',
    now: followUpTime,
    sender: async (p) => {
      testCaptured.push(p);
      return { messageId: p.messageId, threadId: p.messageId };
    },
    payload: {
      inbox,
      to: 'qa@example.com',
      subject: '[TEST] Hello',
      text: 'Hi',
      html: '<p>Hi</p>',
      unsubscribeUrl: 'https://app.acmesales.io/api/unsubscribe?token=abc',
    },
  });
  assert.match(testCaptured[0].messageId, /^<[a-f0-9]{64}@acmesales\.io>$/);
  assert.doesNotThrow(() => validateMailHeaders(testCaptured[0]));
});

// ============================================================================
// ENG-03: NEXT_PUBLIC_APP_URL enforcement across worker routes, resume, headers, preview, and preflight
// ============================================================================

test('ENG-03: HTTP worker routes never override NEXT_PUBLIC_APP_URL with req.url origin', () => {
  const root = process.cwd();
  for (const rel of [
    'src/app/api/workers/scheduler/route.js',
    'src/app/api/workers/tick/route.js',
    'src/app/api/workers/run/route.js',
  ]) {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.equal(src.includes('new URL(req.url).origin'), false, `${rel} must not override baseUrl with req.url origin`);
  }
});

test('ENG-03: resumeCampaign enforces NEXT_PUBLIC_APP_URL (prod), physical_address, and active inbox', async () => {
  // 1. Missing/localhost NEXT_PUBLIC_APP_URL in production blocks resume
  for (const badUrl of [undefined, '', 'http://localhost:3000', 'https://localhost:3000', 'http://app.example.com']) {
    const repo = new InMemoryRepository(makeSeed());
    repo.tables.campaigns[0].status = 'paused';
    await withEnv({ NODE_ENV: 'production', NEXT_PUBLIC_APP_URL: badUrl }, async () => {
      await assert.rejects(
        () => resumeCampaign('camp-1', repo),
        (err) => err?.code === 'INVALID_PUBLIC_APP_URL' && err.message.includes('NEXT_PUBLIC_APP_URL')
      );
    });
    assert.equal((await repo.getAll('campaigns'))[0].status, 'paused');
  }

  // 2. Missing physical_address blocks resume
  {
    const repo = new InMemoryRepository(makeSeed());
    repo.tables.campaigns[0].status = 'paused';
    repo.tables.campaigns[0].physical_address = '   ';
    await withEnv({ NODE_ENV: 'production', NEXT_PUBLIC_APP_URL: 'https://app.example.com' }, async () => {
      await assert.rejects(() => resumeCampaign('camp-1', repo), /physical_address/i);
    });
    assert.equal((await repo.getAll('campaigns'))[0].status, 'paused');
  }

  // 3. No active assigned inbox blocks resume
  {
    const repo = new InMemoryRepository(makeSeed());
    repo.tables.campaigns[0].status = 'paused';
    repo.tables.inboxes[0].status = 'paused';
    await withEnv({ NODE_ENV: 'production', NEXT_PUBLIC_APP_URL: 'https://app.example.com' }, async () => {
      await assert.rejects(() => resumeCampaign('camp-1', repo), /active/i);
    });
    assert.equal((await repo.getAll('campaigns'))[0].status, 'paused');
  }

  // 4. Valid URL, address, and active inbox allows resume
  {
    const repo = new InMemoryRepository(makeSeed());
    repo.tables.campaigns[0].status = 'paused';
    await withEnv({ NODE_ENV: 'production', NEXT_PUBLIC_APP_URL: 'https://app.example.com' }, async () => {
      const resumed = await resumeCampaign('camp-1', repo);
      assert.equal(resumed.status, 'running');
    });
  }
});

test('ENG-03: runSchedulerTick validates NEXT_PUBLIC_APP_URL before making any state changes', async () => {
  const now = new Date('2026-12-25T14:05:00.000Z');
  const repo = new InMemoryRepository(makeSeed());
  // Campaign is scheduled to start in the past, and inbox has stale yesterday counter —
  // neither may be mutated when NEXT_PUBLIC_APP_URL is invalid in production!
  repo.tables.campaigns[0].status = 'scheduled';
  repo.tables.campaigns[0].scheduled_at = '2026-12-25T13:00:00.000Z';
  repo.tables.inboxes[0].sent_today = 7;
  repo.tables.inboxes[0].sent_today_date = '2026-12-24';

  let sends = 0;
  await withEnv(
    {
      NODE_ENV: 'production',
      WORKER_MODE: 'http',
      OUTBOUND_SENDING_ENABLED: 'true',
      NEXT_PUBLIC_APP_URL: 'http://localhost:3000',
    },
    async () => {
      await assert.rejects(
        () => runSchedulerTick({ repo, now, sender: async () => { sends += 1; } }),
        (err) => err?.code === 'INVALID_PUBLIC_APP_URL'
      );
    }
  );

  assert.equal(sends, 0);
  const [camp] = await repo.getAll('campaigns');
  const [inbox] = await repo.getAll('inboxes');
  assert.equal(camp.status, 'scheduled');
  assert.equal(inbox.sent_today, 7);
  assert.equal(inbox.sent_today_date, '2026-12-24');
});

test('ENG-03: validateMailHeaders blocks missing unsubscribeUrl in production and allows omitted URL in non-production', () => {
  withEnv({ NODE_ENV: 'production' }, () => {
    for (const missing of [undefined, '', '   ']) {
      assert.throws(
        () =>
          validateMailHeaders({
            to: 'prospect@example.com',
            subject: 'Hello',
            inbox: { email: 'founder@acmesales.io' },
            unsubscribeUrl: missing,
          }),
        (err) => err?.code === 'INVALID_PUBLIC_APP_URL' && err.message.includes('NEXT_PUBLIC_APP_URL')
      );
    }
  });

  withEnv({ NODE_ENV: 'test' }, () => {
    assert.doesNotThrow(() =>
      validateMailHeaders({
        to: 'prospect@example.com',
        subject: 'Hello',
        inbox: { email: 'founder@acmesales.io' },
        unsubscribeUrl: '',
      })
    );
  });
});

test('ENG-03: campaign preview route uses previewMode: true and never mints live unsubscribe tokens', () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), 'src/app/api/campaigns/[id]/preview/route.js'),
    'utf8'
  );
  const renderCalls = src.match(/renderEmailTemplate\s*\(\s*\{/g) || [];
  const previewModeFlags = src.match(/previewMode:\s*true/g) || [];
  assert.ok(renderCalls.length >= 2, 'Expected both step1 and target step renderEmailTemplate calls');
  assert.equal(previewModeFlags.length, renderCalls.length, 'Every renderEmailTemplate call in preview route must set previewMode: true');
});

test('ENG-03: deploy/preflight.sh validates NEXT_PUBLIC_APP_URL via resolvePublicAppUrl', () => {
  const preflight = fs.readFileSync(path.join(process.cwd(), 'deploy/preflight.sh'), 'utf8');
  assert.match(preflight, /NEXT_PUBLIC_APP_URL/);
  assert.match(preflight, /resolvePublicAppUrl\(\{\s*requirePublic:\s*true\s*\}\)/);
});

test('ENG-03: INVALID_PUBLIC_APP_URL returns HTTP 400 (not 409) with 3-part guidance mentioning rebuild & restart', async () => {
  await withEnv({ NODE_ENV: 'production', NEXT_PUBLIC_APP_URL: 'http://localhost:3000' }, async () => {
    let thrown;
    try {
      resolvePublicAppUrl();
    } catch (err) {
      thrown = err;
    }
    assert.ok(thrown);
    assert.equal(thrown.code, 'INVALID_PUBLIC_APP_URL');
    assert.match(thrown.message, /NEXT_PUBLIC_APP_URL/);
    assert.match(thrown.message, /npm run build/);
    assert.match(thrown.message, /restart both web and worker/i);

    const res = apiFailure(thrown, 'Launch failed');
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error.code, 'INVALID_PUBLIC_APP_URL');

    const classified = classifyTestSendFailure(400, body);
    assert.equal(classified.shouldResetRequestId, true);
    assert.match(classified.message, /NEXT_PUBLIC_APP_URL/);
  });
});
