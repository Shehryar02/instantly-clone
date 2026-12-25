import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { InMemoryRepository } from '../lib/db/repository.js';
import { resolvePublicAppUrl, assertPublicUnsubscribeUrl, PUBLIC_APP_URL_ENV } from '../lib/app-url.js';
import { buildUnsubscribeUrl, renderEmailTemplate } from '../lib/template/renderer.js';
import { launchCampaign } from '../lib/campaigns/service.js';
import { runSchedulerTick } from '../lib/campaigns/scheduler.js';
import { sendTestEmail } from '../lib/campaigns/test-send.js';
import { validateMailHeaders } from '../lib/email/headers.js';
import { unsubscribeRequest } from '../lib/campaigns/unsubscribe.js';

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
    if (out && typeof out.then === 'function') {
      return out.finally(restore);
    }
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

function makeLaunchableRepo() {
  const now = new Date('2026-12-25T14:00:00Z').toISOString();
  return new InMemoryRepository({
    inboxes: [
      {
        id: 'inb-1',
        email: 'sender@example.com',
        display_name: 'Sender',
        provider: 'smtp_imap',
        status: 'active',
        daily_cap: 30,
        hourly_cap: 10,
        sent_today: 0,
        sent_today_date: '2026-12-25',
        timezone: 'UTC',
        credentials_json: { smtp_host: '127.0.0.1', smtp_pass: 'x', imap_host: '127.0.0.1' },
      },
    ],
    leads: [
      {
        id: 'lead-1',
        email: 'prospect@example.com',
        name: 'Maya Chen',
        first_name: 'Maya',
        business: 'Northwind',
        verification: 'Valid',
      },
    ],
    campaigns: [
      {
        id: 'camp-1',
        name: 'Prod Check',
        status: 'draft',
        inbox_ids_json: ['inb-1'],
        sending_days_json: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
        window_start: '00:00',
        window_end: '23:59',
        timezone: 'UTC',
        timezone_mode: 'fixed',
        daily_limit: 50,
        per_inbox_daily_cap: 30,
        min_delay_sec: 1,
        max_delay_sec: 2,
        physical_address: '100 Main St, Austin, TX',
        unsubscribe_text: 'Unsubscribe',
        include_unsubscribe_footer: true,
        created_at: now,
        updated_at: now,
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
        body: 'Hi {{first_name}}, checking in.',
        variants_json: [],
      },
    ],
    campaign_leads: [
      {
        id: 'cl-1',
        campaign_id: 'camp-1',
        lead_id: 'lead-1',
        status: 'pending',
        current_step: 0,
        next_send_at: now,
      },
    ],
  });
}

test('resolvePublicAppUrl uses NEXT_PUBLIC_APP_URL and rejects missing, localhost, or HTTP URLs in production', () => {
  assert.equal(PUBLIC_APP_URL_ENV, 'NEXT_PUBLIC_APP_URL');

  for (const badValue of [
    undefined,
    '',
    'http://localhost:3000',
    'https://localhost:3000',
    'https://127.0.0.1:3000',
    'https://[::1]:3000',
    'http://instantly.kratecx.com',
  ]) {
    withEnv(
      { NODE_ENV: 'production', NEXT_PUBLIC_APP_URL: badValue, APP_URL: 'https://ignored-legacy.example.com' },
      () => {
        assert.throws(
          () => resolvePublicAppUrl(),
          (err) => err?.code === 'INVALID_PUBLIC_APP_URL' && err.message.includes('NEXT_PUBLIC_APP_URL'),
          `Expected production to reject NEXT_PUBLIC_APP_URL=${String(badValue)}`
        );
      }
    );
  }

  withEnv({ NODE_ENV: 'production', NEXT_PUBLIC_APP_URL: 'https://instantly.kratecx.com/' }, () => {
    assert.equal(resolvePublicAppUrl(), 'https://instantly.kratecx.com');
    const url = buildUnsubscribeUrl({
      campaignId: 'c1',
      campaignLeadId: 'cl1',
      leadId: 'l1',
      email: 'prospect@example.com',
    });
    assert.match(url, /^https:\/\/instantly\.kratecx\.com\/api\/unsubscribe\?token=/);
  });
});

test('launchCampaign blocks launch in production when NEXT_PUBLIC_APP_URL is missing or points to localhost', async () => {
  for (const badValue of [undefined, 'https://localhost:3000', 'http://localhost:3000']) {
    const repo = makeLaunchableRepo();
    await withEnv({ NODE_ENV: 'production', NEXT_PUBLIC_APP_URL: badValue }, async () => {
      await assert.rejects(
        () => launchCampaign('camp-1', {}, repo),
        (err) => err?.code === 'INVALID_PUBLIC_APP_URL' && err.message.includes('NEXT_PUBLIC_APP_URL')
      );
    });
    const [camp] = await repo.getAll('campaigns');
    assert.equal(camp.status, 'draft');
  }

  const okRepo = makeLaunchableRepo();
  await withEnv({ NODE_ENV: 'production', NEXT_PUBLIC_APP_URL: 'https://instantly.kratecx.com' }, async () => {
    const launched = await launchCampaign('camp-1', {}, okRepo);
    assert.equal(launched.status, 'running');
  });
});

test('scheduler and test-send block sending in production when NEXT_PUBLIC_APP_URL is missing or localhost', async () => {
  const repo = makeLaunchableRepo();
  const [camp] = await repo.getAll('campaigns');
  camp.status = 'running';
  await repo.upsertRows('campaigns', [camp]);

  let sentCount = 0;
  const mockSender = async () => {
    sentCount += 1;
    return { messageId: '<m@example.com>', threadId: '<m@example.com>' };
  };

  await withEnv(
    {
      NODE_ENV: 'production',
      WORKER_MODE: 'http',
      OUTBOUND_SENDING_ENABLED: 'true',
      NEXT_PUBLIC_APP_URL: 'https://localhost:3000',
    },
    async () => {
      await assert.rejects(
        () => runSchedulerTick({ repo, now: new Date('2026-12-25T14:05:00Z'), sender: mockSender }),
        (err) => err?.code === 'INVALID_PUBLIC_APP_URL' && err.message.includes('NEXT_PUBLIC_APP_URL')
      );

      await assert.rejects(
        () =>
          sendTestEmail({
            repo,
            campaign: camp,
            requestId: 'req-prod-localhost-1',
            sender: mockSender,
            payload: {
              inbox: { id: 'inb-1', email: 'sender@example.com' },
              to: 'prospect@example.com',
              subject: '[TEST] Hi',
              text: 'Hi',
              html: '<p>Hi</p>',
              unsubscribeUrl: 'https://localhost:3000/api/unsubscribe?token=abc',
            },
          }),
        (err) => err?.code === 'INVALID_PUBLIC_APP_URL' && err.message.includes('localhost')
      );

      assert.throws(
        () =>
          validateMailHeaders({
            to: 'prospect@example.com',
            subject: 'Hi',
            inbox: { email: 'sender@example.com' },
            unsubscribeUrl: 'https://localhost:3000/api/unsubscribe?token=abc',
          }),
        (err) => err?.code === 'INVALID_PUBLIC_APP_URL'
      );

      assert.throws(
        () => assertPublicUnsubscribeUrl('http://instantly.kratecx.com/api/unsubscribe?token=abc'),
        (err) => err?.code === 'INVALID_PUBLIC_APP_URL'
      );
    }
  );

  assert.equal(sentCount, 0);
});

test('RFC 8058 POST handler accepts List-Unsubscribe=One-Click form-encoded POST and web + runner share NEXT_PUBLIC_APP_URL', async () => {
  const repo = makeLaunchableRepo();
  const rendered = await withEnv(
    { NODE_ENV: 'production', NEXT_PUBLIC_APP_URL: 'https://instantly.kratecx.com' },
    () =>
      renderEmailTemplate({
        subjectTemplate: 'Hello {{first_name}}',
        bodyTemplate: 'Hi {{first_name}}',
        lead: { id: 'lead-1', first_name: 'Maya', email: 'prospect@example.com' },
        campaign: { id: 'camp-1', physical_address: '100 Main St', include_unsubscribe_footer: true },
        campaignLeadId: 'cl-1',
      })
  );

  assert.match(rendered.unsubscribeUrl, /^https:\/\/instantly\.kratecx\.com\/api\/unsubscribe\?token=/);

  const req = new Request(rendered.unsubscribeUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'List-Unsubscribe=One-Click',
  });
  const res = await unsubscribeRequest(req, repo);
  assert.equal(res.ok, true);
  assert.equal(res.email, 'prospect@example.com');

  const suppressions = await repo.getAll('suppression_list');
  assert.equal(suppressions.some((s) => s.email === 'prospect@example.com' && s.reason === 'unsubscribed'), true);

  // Confirm web preview/test-send routes no longer override with new URL(req.url).origin
  const root = process.cwd();
  for (const rel of [
    'src/app/api/campaigns/[id]/preview/route.js',
    'src/app/api/campaigns/[id]/test-send/route.js',
    'src/app/api/preview/route.js',
  ]) {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.equal(src.includes('baseUrl: new URL(req.url).origin'), false, `${rel} must not use req.url origin`);
  }

  // Confirm runner.js uses the same NEXT_PUBLIC_APP_URL helper
  const runnerSrc = fs.readFileSync(path.join(root, 'src/workers/runner.js'), 'utf8');
  assert.match(runnerSrc, /resolvePublicAppUrl/);
  assert.match(runnerSrc, /NEXT_PUBLIC_APP_URL/);
});
