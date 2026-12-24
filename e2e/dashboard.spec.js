import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { signSession, SESSION_COOKIE } from '../src/lib/auth/session.js';

// Load local .env so SESSION_SECRET matches running Next.js server
if (fs.existsSync('.env')) {
  for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}

const SAMPLE_INBOXES = [
  {
    id: 'inb-1',
    email: 'alex@northwind-sample.test',
    display_name: 'Alex Rivera',
    provider: 'smtp_imap',
    status: 'active',
    daily_cap: 30,
    effective_daily_cap: 20,
    hourly_cap: 10,
    sent_today: 14,
    sent_this_hour: 3,
    timezone: 'America/New_York',
    warmup_enabled: true,
    last_polled_at: '2026-12-24T00:00:00Z',
    pause_reason: '',
  },
];

const SAMPLE_LEADS = [
  {
    id: 'lead-1',
    name: 'Maya Chen',
    first_name: 'Maya',
    business: 'Northwind Logistics',
    email: 'maya.chen@northwind-sample.test',
    list_name: 'Q1 Freight',
    verification: 'Valid',
  },
  {
    id: 'lead-2',
    name: 'David Okafor',
    first_name: 'David',
    business: 'Harborline Ops',
    email: 'd.okafor@harborline-sample.test',
    list_name: 'Q1 Freight',
    verification: 'Unverified',
  },
];

const SAMPLE_CAMPAIGNS = [
  {
    id: 'camp-1',
    name: 'Sample — Northwind Logistics Intro',
    status: 'running',
    timezone: 'America/New_York',
    step_count: 2,
    pause_reason: '',
    analytics: {
      sent: 84,
      replied: 9,
      reply_rate_pct: 10.7,
      bounced: 1,
      bounce_rate_pct: 1.2,
      unsubscribed: 1,
      ooo_replied: 2,
      total_leads: 120,
      leads_remaining: 36,
      per_inbox_sent: [{ inbox_id: 'inb-1', email: 'alex@northwind-sample.test', sent: 84 }],
    },
  },
];

const SAMPLE_SUPPRESSION = [
  {
    id: 'sup-1',
    email: 'maya.chen@northwind-sample.test',
    reason: 'warm_lead',
    details: 'Human reply matched thread',
    created_at: '2026-12-24T00:00:00Z',
  },
];

const SAMPLE_ACTIVITY = [
  {
    id: 'ev-1',
    event_type: 'replied',
    lead_email: 'maya.chen@northwind-sample.test',
    lead_name: 'Maya Chen',
    campaign_name: 'Sample — Northwind Logistics Intro',
    inbox_email: 'alex@northwind-sample.test',
    step_number: 2,
    note: 'Human reply matched thread',
    created_at: '2026-12-24T00:00:00Z',
  },
];

async function mockWorkspaceApis(page) {
  let campaigns = [...SAMPLE_CAMPAIGNS];

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    const method = req.method();

    if (pathname === '/api/health') {
      return route.fulfill({ json: { connected: true, databaseName: 'PostgreSQL (sample)' } });
    }
    if (pathname === '/api/workers/status') {
      return route.fulfill({
        json: { stale: false, manualExecutionEnabled: false, outboundSendingEnabled: false, persistentStateReady: true },
      });
    }
    if (pathname === '/api/inboxes') {
      return route.fulfill({ json: { inboxes: SAMPLE_INBOXES } });
    }
    if (pathname === '/api/leads') {
      return route.fulfill({ json: { leads: SAMPLE_LEADS } });
    }
    if (pathname === '/api/suppression') {
      return route.fulfill({ json: { suppression_list: SAMPLE_SUPPRESSION } });
    }
    if (pathname === '/api/activity') {
      return route.fulfill({ json: { events: SAMPLE_ACTIVITY, enrollments: [] } });
    }
    if (pathname === '/api/campaigns' && method === 'GET') {
      return route.fulfill({ json: { campaigns } });
    }
    if (pathname === '/api/campaigns' && method === 'POST') {
      const body = req.postDataJSON();
      const created = {
        id: `camp-${campaigns.length + 1}`,
        name: body.name || 'New Campaign',
        status: 'draft',
        timezone: body.timezone || 'UTC',
        step_count: (body.steps || []).length || 1,
        analytics: { sent: 0, replied: 0, reply_rate_pct: 0, bounced: 0, total_leads: 0, leads_remaining: 0 },
      };
      campaigns = [created, ...campaigns];
      return route.fulfill({ json: { campaign: created } });
    }
    if (pathname === '/api/campaigns/enrollment-preview') {
      return route.fulfill({ json: { eligible_count: 1, skipped_count: 1 } });
    }
    if (pathname.match(/^\/api\/campaigns\/[^/]+\/leads$/)) {
      return route.fulfill({ json: { campaign_leads: [], enrolled_count: 1, skipped_count: 1 } });
    }
    if (pathname.match(/^\/api\/campaigns\/[^/]+$/)) {
      return route.fulfill({ json: { campaign: campaigns[0], analytics: campaigns[0].analytics, steps: [] } });
    }
    return route.fulfill({ json: { ok: true } });
  });
}

async function authenticate(context) {
  const token = signSession({ id: 'pw-admin', email: 'admin@example.com', role: 'admin' });
  await context.addCookies([
    {
      name: SESSION_COOKIE,
      value: token,
      domain: '127.0.0.1',
      path: '/',
      httpOnly: true,
    },
  ]);
}

async function assertNoHorizontalOverflow(page, label) {
  const overflow = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(overflow.scrollWidth, `${label} overflowed horizontally`).toBeLessThanOrEqual(overflow.innerWidth);
}

for (const width of [360, 768, 1366]) {
  test.describe(`Responsive suite @ ${width}px`, () => {
    test.use({ viewport: { width, height: 820 } });

    test('landing page and login render with no overflow or console errors', async ({ page }) => {
      const consoleErrors = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => consoleErrors.push(err.message));

      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await assertNoHorizontalOverflow(page, `/ @ ${width}px`);
      if (width === 1366) {
        await page.locator('#preview').scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
        await page.screenshot({
          path: 'C:\\Users\\TECHTEROVE\\.gemini\\antigravity\\brain\\723cf880-4d8a-4239-be95-754ff6acfdcf\\after-landing-bento-1366.png',
        });
      }

      await page.goto('/login');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const pwInput = page.getByLabel('Password', { exact: true });
      await pwInput.fill('secret123');
      await page.getByRole('button', { name: 'Show password' }).click();
      await expect(pwInput).toHaveAttribute('type', 'text');
      await assertNoHorizontalOverflow(page, `/login @ ${width}px`);

      expect(consoleErrors).toEqual([]);
    });

    test('dashboard views, modals, and campaign creation work cleanly', async ({ page, context }) => {
      const consoleErrors = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => consoleErrors.push(err.message));

      await authenticate(context);
      await mockWorkspaceApis(page);
      await page.goto('/dashboard');

      // Overview
      await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
      await assertNoHorizontalOverflow(page, `Overview @ ${width}px`);
      await page.screenshot({
        path: `C:\\Users\\TECHTEROVE\\.gemini\\antigravity\\brain\\723cf880-4d8a-4239-be95-754ff6acfdcf\\after-dashboard-${width}.png`,
      });

      const openNav = async (label) => {
        if (width < 768) {
          await page.getByRole('button', { name: 'Open navigation menu' }).click();
          await page.getByRole('button', { name: label, exact: true }).click();
        } else {
          await page.getByRole('button', { name: label, exact: true }).first().click();
        }
      };

      // Campaigns + Create Campaign Wizard (all 5 steps)
      await openNav('Campaigns');
      await expect(page.getByRole('heading', { name: 'Campaigns' })).toBeVisible();
      await assertNoHorizontalOverflow(page, `Campaigns @ ${width}px`);

      await page.getByRole('button', { name: 'New Campaign' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await assertNoHorizontalOverflow(page, `Campaign Wizard @ ${width}px`);

      await page.getByLabel(/Campaign name/i).fill('Playwright Test Campaign');
      await page.getByRole('button', { name: 'Next' }).click();
      await expect(page.getByLabel(/Email body/i)).toBeVisible();
      if (width === 360 || width === 1366) {
        await page.screenshot({
          path: `C:\\Users\\TECHTEROVE\\.gemini\\antigravity\\brain\\723cf880-4d8a-4239-be95-754ff6acfdcf\\after-wizard-${width}.png`,
        });
      }
      await page.getByRole('button', { name: 'Next' }).click();
      await page.getByRole('button', { name: 'Next' }).click();
      await page.getByRole('button', { name: 'Next' }).click();
      await expect(page.getByText('Playwright Test Campaign')).toBeVisible();
      await page.getByRole('button', { name: 'Save draft' }).click();
      await expect(page.getByRole('dialog')).toBeHidden();
      await expect(page.getByRole('button', { name: 'Playwright Test Campaign', exact: true })).toBeVisible();

      // Leads + Import & Bulk Paste Modals
      await openNav('Leads');
      await expect(page.getByRole('heading', { name: 'Leads' })).toBeVisible();
      await assertNoHorizontalOverflow(page, `Leads @ ${width}px`);

      await page.getByRole('button', { name: 'Bulk Paste' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();

      await page.getByRole('button', { name: 'Import CSV / Excel' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();

      // Inboxes + Connect Inbox Modal
      await openNav('Inboxes');
      await expect(page.getByRole('heading', { name: 'Inboxes' })).toBeVisible();
      await assertNoHorizontalOverflow(page, `Inboxes @ ${width}px`);

      await page.getByRole('button', { name: 'Connect Inbox' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();

      // Suppression
      await openNav('Suppression');
      await expect(page.getByRole('heading', { name: 'Suppression' })).toBeVisible();
      await assertNoHorizontalOverflow(page, `Suppression @ ${width}px`);

      // Activity
      await openNav('Activity');
      await expect(page.getByRole('heading', { name: 'Activity' })).toBeVisible();
      await assertNoHorizontalOverflow(page, `Activity @ ${width}px`);

      expect(consoleErrors).toEqual([]);
    });
  });
}
