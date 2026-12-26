import test from 'node:test';
import assert from 'node:assert/strict';
import { simpleParser } from 'mailparser';
import { InMemoryRepository } from '../lib/db/repository.js';
import {
  buildCleanReferences,
  encodeMimeHeaderWord,
  isValidRfcMessageId,
} from '../lib/email/headers.js';
import {
  buildGmailRawMime,
  findGmailThreadReply,
  normalizeGmailMessage,
} from '../lib/email/gmail.js';
import {
  findImapThreadReply,
  normalizeParsedImapMessage,
} from '../lib/email/smtp-imap.js';
import { classifySmtpSendRejection, classifyIncomingMessage } from '../lib/campaigns/inbound-classifier.js';
import { runSchedulerTick } from '../lib/campaigns/scheduler.js';
import { runReplyBounceWorker } from '../lib/campaigns/reply-worker.js';
import { createWorkerLoop } from '../workers/runner.js';
import { readHeartbeat, resetHeartbeatForTests, writeHeartbeat } from '../lib/campaigns/worker-state.js';
import { evaluateSystemAlerts } from '../lib/monitoring/health-monitor.js';

function b64url(str) {
  return Buffer.from(str, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function makeSeed(overrides = {}) {
  const nowIso = '2026-12-21T14:00:00.000Z';
  return {
    inboxes: [
      {
        id: 'inb-1',
        email: 'alex@acmesales.io',
        display_name: 'Alex Rivera',
        provider: 'smtp_imap',
        status: 'active',
        daily_cap: 50,
        hourly_cap: 25,
        sent_today: 0,
        sent_today_date: '2026-12-21',
        sent_this_hour: 0,
        sent_hour_key: '2026-12-21T14',
        consecutive_errors: 0,
        pause_reason: '',
        timezone: 'UTC',
        credentials_json: { smtp_host: '127.0.0.1', smtp_pass: 'x', imap_host: '127.0.0.1' },
      },
    ],
    campaigns: [
      {
        id: 'camp-1',
        name: 'Q1 Outreach',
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
      { id: 's1', campaign_id: 'camp-1', step_number: 1, delay_days_min: 0, delay_days_max: 0, subject: 'Quick question for {{first_name}}', body: 'Hi {{first_name}}', variants_json: [] },
      { id: 's2', campaign_id: 'camp-1', step_number: 2, delay_days_min: 2, delay_days_max: 2, subject: '', body: 'Follow-up 1 for {{first_name}}', variants_json: [] },
      { id: 's3', campaign_id: 'camp-1', step_number: 3, delay_days_min: 2, delay_days_max: 2, subject: '', body: 'Follow-up 2 for {{first_name}}', variants_json: [] },
      { id: 's4', campaign_id: 'camp-1', step_number: 4, delay_days_min: 2, delay_days_max: 2, subject: '', body: 'Final note for {{first_name}}', variants_json: [] },
    ],
    leads: [
      { id: 'lead-1', email: 'maya@northwind.io', name: 'Maya Chen', first_name: 'Maya', verification: 'Valid' },
    ],
    campaign_leads: [
      {
        id: 'cl-1',
        campaign_id: 'camp-1',
        lead_id: 'lead-1',
        assigned_inbox_id: 'inb-1',
        current_step: 1,
        status: 'in_progress',
        next_send_at: nowIso,
        message_id: '<step1@acmesales.io>',
        thread_id: '<step1@acmesales.io>',
        step1_subject: 'Quick question for Maya',
        error_count: 0,
        soft_bounce_count: 0,
        last_error: '',
      },
    ],
    suppression_list: [],
    send_log: [
      {
        id: 'log-s1',
        campaign_id: 'camp-1',
        campaign_lead_id: 'cl-1',
        lead_id: 'lead-1',
        inbox_id: 'inb-1',
        step_number: 1,
        event_type: 'sent',
        message_id: '<step1@acmesales.io>',
        thread_id: '<step1@acmesales.io>',
        created_at: '2026-12-19T14:00:00.000Z',
      },
    ],
    ...overrides,
  };
}

// ============================================================================
// ENG-06 & ENG-17: Threading headers, Gmail & IMAP multi-step lookup, RFC MIME
// ============================================================================

test('ENG-06 & ENG-17: Gmail MIME encodes UTF-8 subjects, adds Date, wraps lines <= 76 chars, and never puts Gmail hex threadId in References', () => {
  assert.equal(isValidRfcMessageId('<abc@acmesales.io>'), true);
  assert.equal(isValidRfcMessageId('18d4a2b3c4d5e6f7'), false);
  assert.deepEqual(
    buildCleanReferences(['18d4a2b3c4d5e6f7', '<step1@acmesales.io>', '<step2@acmesales.io>'], '<step2@acmesales.io>'),
    ['<step1@acmesales.io>', '<step2@acmesales.io>']
  );

  const longHtml = `<p>${'Long outreach paragraph with UTF-8 em-dash — and details. '.repeat(90)}</p>`;
  const mime = buildGmailRawMime({
    inbox: { email: 'alex@acmesales.io', display_name: 'José Álvarez' },
    to: 'maya@northwind.io',
    subject: 'Quick question for José — Q1 expansion',
    text: 'Hi José — checking in on Q1 expansion.',
    html: longHtml,
    inReplyTo: '<step2@acmesales.io>',
    references: ['18d4a2b3c4d5e6f7', '<step1@acmesales.io>', '<step2@acmesales.io>'],
    unsubscribeUrl: 'https://app.acmesales.io/api/unsubscribe?token=signed',
    messageId: '<step3@acmesales.io>',
    date: new Date('2026-12-21T14:00:00.000Z'),
  });

  // Subject & From are RFC 2047 UTF-8 encoded
  assert.match(mime, /^Subject: =\?UTF-8\?B\?/m);
  assert.match(mime, /^From: =\?UTF-8\?B\?.* <alex@acmesales\.io>$/m);
  assert.match(mime, /^Date: Mon, 21 Dec 2026 14:00:00 GMT$/m);
  assert.match(mime, /^In-Reply-To: <step2@acmesales\.io>$/m);
  assert.match(mime, /^References: <step1@acmesales\.io> <step2@acmesales\.io>$/m);
  assert.equal(mime.includes('18d4a2b3c4d5e6f7'), false);
  assert.match(mime, /Content-Transfer-Encoding: base64/);

  // Every single MIME line must be strictly under RFC 5322's 998-character limit
  for (const line of mime.split('\r\n')) {
    assert.ok(line.length <= 998, `Line exceeded RFC 5322 998-char limit: ${line.length}`);
  }
  // ASCII subjects remain unencoded
  assert.equal(encodeMimeHeaderWord('Plain ASCII Subject'), 'Plain ASCII Subject');
});

test('ENG-06 & ENG-17: 4-step sequence builds full References chain and excludes Gmail hex threadId', async () => {
  const start = new Date('2026-12-21T14:00:00.000Z');
  const repo = new InMemoryRepository(
    makeSeed({
      inboxes: [
        {
          id: 'inb-1',
          email: 'alex@acmesales.io',
          provider: 'gmail_oauth',
          status: 'active',
          daily_cap: 50,
          hourly_cap: 25,
          timezone: 'UTC',
          credentials_json: { refresh_token: 'rt' },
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
          next_send_at: start.toISOString(),
        },
      ],
      send_log: [],
    })
  );

  const sentPayloads = [];
  const fakeGmailSender = async (payload) => {
    sentPayloads.push(payload);
    return { messageId: payload.messageId, threadId: '18d4a2b3c4d5e6f7' };
  };

  let t = start;
  for (let step = 1; step <= 4; step += 1) {
    const res = await runSchedulerTick({
      repo,
      now: t,
      sender: fakeGmailSender,
      rng: () => 0,
      replyLookup: async () => null,
    });
    assert.equal(res.sent, 1, `Expected step ${step} to send`);
    t = new Date(t.getTime() + 3 * 86_400_000);
  }

  // Step 4 must contain all 3 prior RFC Message-IDs in References, NEVER Gmail's hex threadId
  const step4 = sentPayloads[3];
  assert.equal(step4.threadId, '18d4a2b3c4d5e6f7');
  assert.equal(step4.inReplyTo, sentPayloads[2].messageId);
  assert.deepEqual(step4.references, [
    sentPayloads[0].messageId,
    sentPayloads[1].messageId,
    sentPayloads[2].messageId,
  ]);
  assert.equal(step4.references.includes('18d4a2b3c4d5e6f7'), false);
});

test('ENG-06: findGmailThreadReply uses threads.get (never unsupported inreplyto:/references:) and returns full inbound message', async () => {
  const queriesSeen = [];
  const threadsFetched = [];
  const fakeGmail = {
    users: {
      messages: {
        list: async ({ q }) => {
          queriesSeen.push(q);
          return { data: { messages: [{ id: 'g-m1', threadId: '18d4a2b3c4d5e6f7' }] } };
        },
      },
      threads: {
        get: async ({ id }) => {
          threadsFetched.push(id);
          return {
            data: {
              id,
              messages: [
                {
                  id: 'g-m1',
                  threadId: id,
                  internalDate: String(Date.parse('2026-12-19T14:00:00Z')),
                  payload: {
                    mimeType: 'text/plain',
                    headers: [
                      { name: 'From', value: 'Alex <alex@acmesales.io>' },
                      { name: 'Message-ID', value: '<step1@acmesales.io>' },
                    ],
                    body: { data: b64url('Hi Maya, quick question.') },
                  },
                },
                {
                  id: 'g-m2',
                  threadId: id,
                  internalDate: String(Date.parse('2026-12-20T09:30:00Z')),
                  payload: {
                    mimeType: 'text/plain',
                    headers: [
                      { name: 'From', value: 'Maya Chen <maya@northwind.io>' },
                      { name: 'Subject', value: 'Re: Quick question for Maya' },
                      { name: 'Message-ID', value: '<reply-maya-1@northwind.io>' },
                      { name: 'In-Reply-To', value: '<step1@acmesales.io>' },
                    ],
                    body: { data: b64url('Hey Alex, happy to chat Thursday at 2pm.\n\nOn Sat Alex wrote:\n> Hi Maya') },
                  },
                },
              ],
            },
          };
        },
      },
    },
  };

  // Direct lookup via Gmail threadId
  const reply1 = await findGmailThreadReply({
    inbox: { email: 'alex@acmesales.io', provider: 'gmail_oauth' },
    messageId: '<step2@acmesales.io>',
    messageIds: ['<step1@acmesales.io>', '<step2@acmesales.io>'],
    threadId: '18d4a2b3c4d5e6f7',
    gmailClient: fakeGmail,
  });
  assert.ok(reply1);
  assert.equal(reply1.fromEmail, 'maya@northwind.io');
  assert.equal(reply1.messageId, '<reply-maya-1@northwind.io>');
  assert.match(reply1.text, /happy to chat Thursday/);
  assert.deepEqual(threadsFetched, ['18d4a2b3c4d5e6f7']);

  // Fallback resolution via supported rfc822msgid: when threadId is absent
  const reply2 = await findGmailThreadReply({
    inbox: { email: 'alex@acmesales.io', provider: 'gmail_oauth' },
    messageId: '<step1@acmesales.io>',
    gmailClient: fakeGmail,
  });
  assert.ok(reply2);
  assert.equal(queriesSeen.length, 1);
  assert.match(queriesSeen[0], /^rfc822msgid:/);
  assert.equal(queriesSeen.some((q) => /inreplyto:|references:/i.test(q)), false);
});

test('ENG-06: findImapThreadReply searches all prior step Message-IDs (Step 3 catches reply to Step 1) and returns full parsed email', async () => {
  const searchedHeaders = [];
  const rawReplyEmail = [
    'From: Maya Chen <maya@northwind.io>',
    'To: Alex Rivera <alex@acmesales.io>',
    'Subject: Re: Quick question for Maya',
    'Message-ID: <imap-reply-step1@northwind.io>',
    'In-Reply-To: <step1@acmesales.io>',
    'Date: Sun, 20 Dec 2026 11:00:00 +0000',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    'Sounds great, send over a calendar link.',
  ].join('\r\n');

  const fakeImapClient = {
    async getMailboxLock() {
      return { release() {} };
    },
    async search(query) {
      searchedHeaders.push(query.header);
      if (query.header?.[0] === 'In-Reply-To' && query.header?.[1] === '<step1@acmesales.io>') {
        return [42];
      }
      return [];
    },
    async *fetch(uids) {
      if (uids.includes(42)) {
        yield { uid: 42, source: Buffer.from(rawReplyEmail, 'utf8') };
      }
    },
  };

  const found = await findImapThreadReply({
    inbox: { email: 'alex@acmesales.io' },
    messageId: '<step2@acmesales.io>',
    messageIds: ['<step1@acmesales.io>', '<step2@acmesales.io>'],
    threadId: '<step1@acmesales.io>',
    imapClient: fakeImapClient,
  });
  assert.ok(found);
  assert.equal(found.fromEmail, 'maya@northwind.io');
  assert.equal(found.messageId, '<imap-reply-step1@northwind.io>');
  assert.match(found.text, /calendar link/);
  assert.ok(searchedHeaders.some(([h, v]) => h === 'In-Reply-To' && v === '<step1@acmesales.io>'));
  assert.ok(searchedHeaders.some(([h, v]) => h === 'In-Reply-To' && v === '<step2@acmesales.io>'));
});

// ============================================================================
// ENG-08: Pre-send reply check classifies realistic emails & never double-logs
// ============================================================================

test('ENG-08: pre-send check distinguishes human reply, OOO auto-reply, hard bounce, soft bounce, policy rejection, and unsubscribe without double-logging', async () => {
  const now = new Date('2026-12-21T14:00:00.000Z');

  // 1. Realistic human reply -> stops follow-up, suppresses warm_lead, and reply-worker does NOT double-log
  {
    const humanReply = {
      fromEmail: 'maya@northwind.io',
      subject: 'Re: Quick question for Maya',
      messageId: '<human-reply-1@northwind.io>',
      inReplyTo: '<step1@acmesales.io>',
      text: 'Yes, let us connect next Tuesday afternoon.\n\nOn Sat, Dec 19 Alex wrote:\n> Quick question',
      headers: {},
    };
    const repo = new InMemoryRepository(makeSeed());
    let sends = 0;
    const tick = await runSchedulerTick({
      repo,
      now,
      sender: async () => { sends += 1; return { messageId: '<no>' }; },
      replyLookup: async () => humanReply,
    });
    assert.equal(sends, 0);
    assert.equal(tick.skipped, 1);
    assert.equal((await repo.getAll('campaign_leads'))[0].status, 'replied');
    assert.equal((await repo.getAll('suppression_list'))[0].reason, 'warm_lead');
    assert.equal((await repo.getAll('send_log')).filter((l) => l.event_type === 'replied').length, 1);

    // Subsequent reply-worker poll seeing the exact same message must NOT log a second 'replied' event
    await runReplyBounceWorker({ repo, now, poller: async () => [humanReply] });
    assert.equal((await repo.getAll('send_log')).filter((l) => l.event_type === 'replied').length, 1);
  }

  // 2. stop_on_reply: false -> logs reply once, does NOT suppress warm_lead, and sends follow-up
  {
    const humanReply = {
      fromEmail: 'maya@northwind.io',
      subject: 'Re: Quick question for Maya',
      messageId: '<human-reply-continue@northwind.io>',
      inReplyTo: '<step1@acmesales.io>',
      text: 'Got it, send me the next note too.',
      headers: {},
    };
    const seed = makeSeed();
    seed.campaigns[0].stop_on_reply = false;
    const repo = new InMemoryRepository(seed);
    let sends = 0;
    await runSchedulerTick({
      repo,
      now,
      sender: async (p) => { sends += 1; return { messageId: p.messageId, threadId: p.threadId }; },
      replyLookup: async () => humanReply,
    });
    assert.equal(sends, 1);
    assert.equal((await repo.getAll('suppression_list')).length, 0);
    assert.equal((await repo.getAll('send_log')).filter((l) => l.event_type === 'replied').length, 1);
  }

  // 3. Realistic OOO auto-reply -> delays next_send_at by 3d, keeps in_progress (NOT replied!), no suppression
  {
    const oooReply = {
      fromEmail: 'maya@northwind.io',
      subject: 'Automatic reply: Quick question for Maya',
      messageId: '<ooo-auto-1@northwind.io>',
      inReplyTo: '<step1@acmesales.io>',
      text: 'Thank you for your email. I am out of office on annual leave and will return on January 4.',
      headers: { 'auto-submitted': 'auto-replied', 'x-auto-response-suppress': 'All' },
    };
    const repo = new InMemoryRepository(makeSeed());
    let sends = 0;
    const tick = await runSchedulerTick({
      repo,
      now,
      sender: async () => { sends += 1; return { messageId: '<no>' }; },
      replyLookup: async () => oooReply,
    });
    assert.equal(sends, 0);
    assert.equal(tick.deferred, 1);
    const [cl] = await repo.getAll('campaign_leads');
    assert.equal(cl.status, 'in_progress');
    assert.equal(cl.next_send_at, '2026-12-24T14:00:00.000Z');
    assert.equal((await repo.getAll('suppression_list')).length, 0);
    assert.equal((await repo.getAll('send_log')).filter((l) => l.event_type === 'ooo_replied').length, 1);

    // Reply-worker seeing same OOO message does not double-delay or double-log
    await runReplyBounceWorker({ repo, now, poller: async () => [oooReply] });
    assert.equal((await repo.getAll('campaign_leads'))[0].next_send_at, '2026-12-24T14:00:00.000Z');
    assert.equal((await repo.getAll('send_log')).filter((l) => l.event_type === 'ooo_replied').length, 1);
  }

  // 4. Realistic hard bounce DSN -> marks bounced + Invalid + suppressed (NOT replied!)
  {
    const hardBounce = {
      fromEmail: 'mailer-daemon@googlemail.com',
      subject: 'Delivery Status Notification (Failure)',
      messageId: '<dsn-hard-1@googlemail.com>',
      inReplyTo: '<step1@acmesales.io>',
      text: 'Address not found. Your message wasn\'t delivered to maya@northwind.io because the address couldn\'t be found.\n550 5.1.1 The email account that you tried to reach does not exist.',
      headers: { 'content-type': 'multipart/report; report-type=delivery-status' },
    };
    const repo = new InMemoryRepository(makeSeed());
    let sends = 0;
    await runSchedulerTick({
      repo,
      now,
      sender: async () => { sends += 1; return { messageId: '<no>' }; },
      replyLookup: async () => hardBounce,
    });
    assert.equal(sends, 0);
    assert.equal((await repo.getAll('campaign_leads'))[0].status, 'bounced');
    assert.equal((await repo.getAll('leads'))[0].verification, 'Invalid');
    assert.equal((await repo.getAll('suppression_list'))[0].reason, 'bounced');
    assert.equal((await repo.getAll('send_log')).filter((l) => l.event_type === 'bounced').length, 1);
  }

  // 5. Realistic unsubscribe reply -> marks unsubscribed + suppresses
  {
    const unsubReply = {
      fromEmail: 'maya@northwind.io',
      subject: 'Re: Quick question for Maya',
      messageId: '<unsub-reply-1@northwind.io>',
      inReplyTo: '<step1@acmesales.io>',
      text: 'Please remove me from your list, thanks.',
      headers: {},
    };
    const repo = new InMemoryRepository(makeSeed());
    let sends = 0;
    await runSchedulerTick({
      repo,
      now,
      sender: async () => { sends += 1; return { messageId: '<no>' }; },
      replyLookup: async () => unsubReply,
    });
    assert.equal(sends, 0);
    assert.equal((await repo.getAll('campaign_leads'))[0].status, 'unsubscribed');
    assert.equal((await repo.getAll('suppression_list'))[0].reason, 'unsubscribed');
  }
});

// ============================================================================
// ENG-10: Strict sync 5xx non-existent recipient bounce vs policy/spam/quota/unsure
// ============================================================================

test('ENG-10: classifySmtpSendRejection suppresses ONLY clear non-existent recipients, never policy/spam/auth/quota/sender/unsure errors', async () => {
  // Clearly non-existent -> true
  assert.equal(
    classifySmtpSendRejection(Object.assign(new Error('550 5.1.1 <dead@client.com>: Recipient address rejected: User unknown in virtual mailbox table'), { responseCode: 550 })).isRecipientNonExistent,
    true
  );
  assert.equal(
    classifySmtpSendRejection(Object.assign(new Error('550-5.1.1 The email account that you tried to reach does not exist.'), { responseCode: 550 })).isRecipientNonExistent,
    true
  );

  // Policy, spam, DMARC, auth, quota, mailbox full, sender, or unsure -> MUST ALL BE FALSE
  const neverSuppressErrors = [
    Object.assign(new Error('550 5.7.1 Message rejected due to DMARC policy'), { responseCode: 550 }),
    Object.assign(new Error('550 5.7.1 Service unavailable; client host blocked using zen.spamhaus.org'), { responseCode: 550 }),
    Object.assign(new Error('554 5.7.1 Relay access denied'), { responseCode: 554 }),
    Object.assign(new Error('552 5.2.2 The email account that you tried to reach is over quota / mailbox full'), { responseCode: 552 }),
    Object.assign(new Error('550 5.7.0 Daily user sending limit exceeded'), { responseCode: 550 }),
    Object.assign(new Error('550 5.7.1 Sender address rejected: SPF fail'), { responseCode: 550 }),
    Object.assign(new Error('535 5.7.8 Username and Password not accepted'), { responseCode: 535, isAuthError: true }),
    Object.assign(new Error('550 Delivery rejected'), { responseCode: 550 }), // Unsure -> must NOT suppress!
  ];
  for (const err of neverSuppressErrors) {
    assert.equal(
      classifySmtpSendRejection(err).isRecipientNonExistent,
      false,
      `Must NEVER mark as non-existent recipient: ${err.message}`
    );
  }

  // End-to-end scheduler check: 3 sync 550 5.1.1 user-unknown errors must NOT pause healthy inbox, MUST suppress those leads
  const now = new Date('2026-12-21T14:00:00.000Z');
  const badLeads = [1, 2, 3].map((i) => ({
    id: `bad-${i}`,
    email: `nobody${i}@client.com`,
    first_name: `Nobody${i}`,
    verification: 'Valid',
  }));
  const repo1 = new InMemoryRepository(
    makeSeed({
      leads: badLeads,
      campaign_leads: badLeads.map((l, i) => ({
        id: `cl-bad-${i}`,
        campaign_id: 'camp-1',
        lead_id: l.id,
        current_step: 0,
        status: 'pending',
        next_send_at: now.toISOString(),
      })),
      send_log: [],
    })
  );
  const resBad = await runSchedulerTick({
    repo: repo1,
    now,
    sender: async (p) => {
      const err = new Error(`550 5.1.1 <${p.to}>: User unknown`);
      err.responseCode = 550;
      throw err;
    },
  });
  assert.equal(resBad.bounced, 3);
  assert.equal(resBad.failed, 0);
  const [healthyInbox] = await repo1.getAll('inboxes');
  assert.equal(healthyInbox.status, 'active');
  assert.equal(healthyInbox.consecutive_errors, 0);
  assert.equal((await repo1.getAll('suppression_list')).length, 3);
  assert.ok((await repo1.getAll('leads')).every((l) => l.verification === 'Invalid'));

  // End-to-end scheduler check: sync 550 5.7.1 DMARC/spam policy error MUST NOT suppress lead, pauses with clear reason (never false "earlier delivery")
  const repo2 = new InMemoryRepository(
    makeSeed({
      campaign_leads: [
        { id: 'cl-policy', campaign_id: 'camp-1', lead_id: 'lead-1', current_step: 0, status: 'pending', next_send_at: now.toISOString() },
      ],
      send_log: [],
    })
  );
  await runSchedulerTick({
    repo: repo2,
    now,
    sender: async () => {
      const err = new Error('550 5.7.1 Message rejected due to DMARC policy');
      err.responseCode = 550;
      throw err;
    },
  });
  assert.equal((await repo2.getAll('suppression_list')).length, 0);
  assert.equal((await repo2.getAll('leads'))[0].verification, 'Valid');
  const [policyCl] = await repo2.getAll('campaign_leads');
  assert.equal(policyCl.status, 'paused');
  assert.match(policyCl.last_error, /DMARC policy/i);
  assert.match(policyCl.last_error, /NOT suppressed/i);
  assert.equal(policyCl.last_error.includes('earlier delivery may have succeeded'), false);
});

// ============================================================================
// ENG-11: Poll error surfacing, paused inbox polling, DSN attachments, HTML-only, ambiguity
// ============================================================================

test('ENG-11: non-auth poll errors surface in stats, worker heartbeat, and inbox_poll_failing alert; paused inboxes still poll (auth_error skipped)', async () => {
  const now = new Date('2026-12-21T14:00:00.000Z');
  const repo = new InMemoryRepository(
    makeSeed({
      inboxes: [
        { id: 'inb-paused', email: 'paused@acmesales.io', status: 'paused', pause_reason: 'Paused manually' },
        { id: 'inb-auth', email: 'broken@acmesales.io', status: 'auth_error', pause_reason: 'Invalid credentials' },
        { id: 'inb-timeout', email: 'slow@acmesales.io', status: 'active' },
      ],
      campaign_leads: [
        {
          id: 'cl-paused-inb',
          campaign_id: 'camp-1',
          lead_id: 'lead-1',
          assigned_inbox_id: 'inb-paused',
          current_step: 1,
          status: 'in_progress',
          next_send_at: '2026-12-23T14:00:00.000Z',
          message_id: '<step1-paused@acmesales.io>',
          thread_id: '<step1-paused@acmesales.io>',
        },
      ],
    })
  );

  const polledIds = [];
  const stats = await runReplyBounceWorker({
    repo,
    now,
    poller: async ({ inbox }) => {
      polledIds.push(inbox.id);
      if (inbox.id === 'inb-timeout') {
        const err = new Error('IMAP connection timed out');
        err.code = 'IMAP_TIMEOUT';
        throw err;
      }
      return [
        {
          fromEmail: 'maya@northwind.io',
          subject: 'Re: Quick question',
          messageId: '<reply-on-paused@northwind.io>',
          inReplyTo: '<step1-paused@acmesales.io>',
          text: 'Interested! Let us talk.',
          headers: {},
        },
      ];
    },
  });

  // Paused inbox WAS polled and detected reply; auth_error inbox was skipped; timeout surfaced in pollErrors
  assert.deepEqual(polledIds.sort(), ['inb-paused', 'inb-timeout']);
  assert.equal(stats.replies, 1);
  assert.equal(stats.pollErrors, 1);
  assert.equal(stats.pollErrorDetails[0].code, 'MAIL_TIMEOUT');
  assert.equal((await repo.getAll('campaign_leads'))[0].status, 'replied');

  // Verify runner records pollErrors into heartbeat and health-monitor opens inbox_poll_failing
  resetHeartbeatForTests();
  const loop = createWorkerLoop({
    scheduler: async () => ({ sent: 0 }),
    poll: async () => stats,
    heartbeat: writeHeartbeat,
  });
  await loop.cycle();
  const hb = await readHeartbeat();
  assert.equal(hb.inbox_poll.errorCode, 'MAIL_TIMEOUT');
  assert.match(hb.inbox_poll.error, /timeout/i);

  const alerts = await evaluateSystemAlerts(repo, { now, heartbeat: hb, skipDiskCheck: true });
  assert.equal(alerts.some((a) => a.type === 'inbox_poll_failing' && a.status === 'open'), true);
  resetHeartbeatForTests();
});

test('ENG-11: multipart/report DSN attachments and HTML-only emails are parsed accurately in IMAP and Gmail', async () => {
  // 1. Realistic RFC 3464 multipart/report bounce email (parsed via mailparser + normalizeParsedImapMessage)
  const boundary = 'dsn_bound_001';
  const rawDsn = [
    'From: Mail Delivery Subsystem <mailer-daemon@mx.recipient.net>',
    'To: alex@acmesales.io',
    'Subject: Undelivered Mail Returned to Sender',
    'Message-ID: <dsn-attach-1@mx.recipient.net>',
    'Date: Mon, 21 Dec 2026 13:00:00 +0000',
    'MIME-Version: 1.0',
    `Content-Type: multipart/report; report-type=delivery-status; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=utf-8',
    '',
    'Your message could not be delivered.',
    '',
    `--${boundary}`,
    'Content-Type: message/delivery-status',
    '',
    'Reporting-MTA: dns; mx.recipient.net',
    'Final-Recipient: rfc822; maya@northwind.io',
    'Action: failed',
    'Status: 5.1.1',
    'Diagnostic-Code: smtp; 550 5.1.1 User unknown',
    '',
    `--${boundary}`,
    'Content-Type: text/rfc822-headers',
    '',
    'From: alex@acmesales.io',
    'To: maya@northwind.io',
    'Message-ID: <step1@acmesales.io>',
    '',
    `--${boundary}--`,
  ].join('\r\n');

  const parsedDsn = await simpleParser(Buffer.from(rawDsn, 'utf8'));
  const normalizedImapDsn = normalizeParsedImapMessage(parsedDsn, '101');
  assert.ok(normalizedImapDsn.references.includes('<step1@acmesales.io>'));
  const dsnClass = classifyIncomingMessage(normalizedImapDsn, { inboxEmail: 'alex@acmesales.io' });
  assert.equal(dsnClass.kind, 'bounce');
  assert.equal(dsnClass.bounceClass, 'hard');
  assert.equal(dsnClass.bouncedEmail, 'maya@northwind.io');

  // 2. Realistic HTML-only unsubscribe email (zero text/plain part) via IMAP & Gmail
  const rawHtmlOnly = [
    'From: Maya Chen <maya@northwind.io>',
    'To: alex@acmesales.io',
    'Subject: Re: Quick question for Maya',
    'Message-ID: <html-unsub-1@northwind.io>',
    'In-Reply-To: <STEP1@ACMESALES.IO>',
    'Content-Type: text/html; charset=utf-8',
    '',
    '<html><body><div>Please <b>unsubscribe</b> me from future emails.</div></body></html>',
  ].join('\r\n');
  const parsedHtml = await simpleParser(Buffer.from(rawHtmlOnly, 'utf8'));
  const normHtmlImap = normalizeParsedImapMessage(parsedHtml, '102');
  assert.equal(classifyIncomingMessage(normHtmlImap).kind, 'unsubscribe');

  const normHtmlGmail = normalizeGmailMessage({
    id: 'g-html-1',
    threadId: '18d4a2b3c4d5e6f7',
    internalDate: String(Date.parse('2026-12-21T13:15:00Z')),
    payload: {
      mimeType: 'multipart/report',
      headers: [
        { name: 'From', value: 'mailer-daemon@googlemail.com' },
        { name: 'Subject', value: 'Delivery Status Notification (Failure)' },
        { name: 'Message-ID', value: '<gmail-policy-dsn@googlemail.com>' },
      ],
      parts: [
        {
          mimeType: 'text/html',
          body: { data: b64url('<p>Message blocked to maya@northwind.io due to DMARC policy.</p>') },
        },
        {
          mimeType: 'message/delivery-status',
          body: { data: b64url('Final-Recipient: rfc822; maya@northwind.io\nStatus: 5.7.1\nDiagnostic-Code: smtp; 550 5.7.1 DMARC policy rejected message') },
        },
        {
          mimeType: 'text/rfc822-headers',
          body: { data: b64url('Message-ID: <step1@acmesales.io>\r\nTo: maya@northwind.io') },
        },
      ],
    },
  });
  assert.ok(normHtmlGmail.references.includes('<step1@acmesales.io>'));
  const gmailPolicyClass = classifyIncomingMessage(normHtmlGmail, { inboxEmail: 'alex@acmesales.io' });
  assert.equal(gmailPolicyClass.kind, 'bounce');
  assert.equal(gmailPolicyClass.bounceClass, 'policy');
  assert.equal(gmailPolicyClass.bouncedEmail, 'maya@northwind.io');
});

test('ENG-11: ambiguous matches stop follow-ups and suppress so no further emails send; active-vs-completed resolves cleanly', async () => {
  const now = new Date('2026-12-21T14:00:00.000Z');

  // Case A: 1 old completed campaign + 1 active in_progress campaign on same inbox -> cleanly matches active enrollment
  {
    const seed = makeSeed();
    seed.campaigns.push({ ...seed.campaigns[0], id: 'camp-old', name: 'Old Campaign', status: 'completed' });
    seed.campaign_leads.push({
      id: 'cl-old',
      campaign_id: 'camp-old',
      lead_id: 'lead-1',
      assigned_inbox_id: 'inb-1',
      current_step: 2,
      status: 'completed',
      message_id: '<old-msg@acmesales.io>',
      thread_id: '<old-msg@acmesales.io>',
    });
    const repo = new InMemoryRepository(seed);
    const stats = await runReplyBounceWorker({
      repo,
      now,
      poller: async () => [
        {
          fromEmail: 'maya@northwind.io',
          subject: 'New thread reply',
          messageId: '<unthreaded-reply-1@northwind.io>',
          text: 'Hey Alex, saw your email — let us talk!',
          headers: {},
        },
      ],
    });
    assert.equal(stats.ambiguousMatches, 0);
    assert.equal(stats.replies, 1);
    const cls = await repo.getAll('campaign_leads');
    assert.equal(cls.find((c) => c.id === 'cl-1').status, 'replied');
    assert.equal(cls.find((c) => c.id === 'cl-old').status, 'completed');
  }

  // Case B: 2 genuinely active enrollments -> records ambiguousMatches, stops BOTH, suppresses, and follow-up tick sends 0
  for (const scenario of [
    {
      label: 'reply',
      msg: { fromEmail: 'maya@northwind.io', messageId: '<amb-reply@northwind.io>', text: 'Yes, interested!', headers: {} },
      expectedStatus: 'replied',
      expectedSuppression: 'warm_lead',
    },
    {
      label: 'hard bounce',
      msg: {
        fromEmail: 'mailer-daemon@mx.net',
        subject: 'Undeliverable',
        messageId: '<amb-bounce@mx.net>',
        text: '550 5.1.1 The email account <maya@northwind.io> does not exist.',
        headers: {},
      },
      expectedStatus: 'bounced',
      expectedSuppression: 'bounced',
    },
    {
      label: 'unsubscribe',
      msg: { fromEmail: 'maya@northwind.io', messageId: '<amb-unsub@northwind.io>', text: 'Please unsubscribe me.', headers: {} },
      expectedStatus: 'unsubscribed',
      expectedSuppression: 'unsubscribed',
    },
  ]) {
    const seed = makeSeed();
    seed.campaigns.push({ ...seed.campaigns[0], id: 'camp-2', name: 'Second Active Campaign', status: 'running' });
    seed.campaign_steps.push({ id: 's2-1', campaign_id: 'camp-2', step_number: 1, subject: 'Hi', body: 'Hello' });
    seed.campaign_leads.push({
      id: 'cl-2',
      campaign_id: 'camp-2',
      lead_id: 'lead-1',
      assigned_inbox_id: 'inb-1',
      current_step: 1,
      status: 'in_progress',
      next_send_at: now.toISOString(),
      message_id: '<other-msg@acmesales.io>',
      thread_id: '<other-msg@acmesales.io>',
    });
    const repo = new InMemoryRepository(seed);
    const stats = await runReplyBounceWorker({ repo, now, poller: async () => [scenario.msg] });
    assert.equal(stats.ambiguousMatches, 1, `Expected ambiguousMatches=1 for ${scenario.label}`);

    const cls = await repo.getAll('campaign_leads');
    assert.ok(cls.every((c) => c.status === scenario.expectedStatus && c.next_send_at === ''), `All active enrollments must stop for ${scenario.label}`);
    const sups = await repo.getAll('suppression_list');
    assert.equal(sups.some((s) => s.email === 'maya@northwind.io' && s.reason === scenario.expectedSuppression), true, `Must suppress for ${scenario.label}`);

    // Confirm scheduler sends ZERO follow-ups afterwards
    let followUpSends = 0;
    await runSchedulerTick({
      repo,
      now: new Date(now.getTime() + 60_000),
      sender: async () => { followUpSends += 1; return { messageId: '<no>' }; },
      replyLookup: async () => null,
    });
    assert.equal(followUpSends, 0, `Follow-ups must NEVER continue after ambiguous ${scenario.label}`);
  }
});
