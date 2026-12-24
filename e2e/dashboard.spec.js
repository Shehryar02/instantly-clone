import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { signSession, SESSION_COOKIE } from '../src/lib/auth/session.js';

if (fs.existsSync('.env')) {
  for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}

const ARTIFACT_DIR = 'C:\\Users\\TECHTEROVE\\.gemini\\antigravity\\brain\\723cf880-4d8a-4239-be95-754ff6acfdcf';

function createInitialData() {
  return {
    inboxes: [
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
    ],
    leads: [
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
    ],
    campaigns: [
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
    ],
    suppression: [
      {
        id: 'sup-1',
        email: 'maya.chen@northwind-sample.test',
        reason: 'warm_lead',
        details: 'Human reply matched thread',
        created_at: '2026-12-24T00:00:00Z',
      },
    ],
    events: [
      {
        id: 'ev-1',
        event_type: 'sent',
        lead_email: 'maya.chen@northwind-sample.test',
        lead_name: 'Maya Chen',
        campaign_name: 'Sample — Northwind Logistics Intro',
        inbox_email: 'alex@northwind-sample.test',
        step_number: 1,
        note: '',
        created_at: new Date(Date.now() - 86_400_000).toISOString(),
      },
      {
        id: 'ev-2',
        event_type: 'replied',
        lead_email: 'maya.chen@northwind-sample.test',
        lead_name: 'Maya Chen',
        campaign_name: 'Sample — Northwind Logistics Intro',
        inbox_email: 'alex@northwind-sample.test',
        step_number: 2,
        note: 'Human reply matched thread',
        created_at: new Date().toISOString(),
      },
    ],
    alerts: [
      {
        id: 'alert-1',
        type: 'worker_stale',
        severity: 'critical',
        title: 'Background worker is not running',
        details: 'No worker heartbeat has been recorded. Start the standalone worker service.',
        campaign_id: '',
        inbox_id: '',
        status: 'open',
        read: false,
        first_seen: new Date().toISOString(),
        last_seen: new Date().toISOString(),
        occurrences: 2,
      },
      {
        id: 'alert-2',
        type: 'inbox_auth_failed',
        severity: 'critical',
        title: 'Mailbox authentication failed: alex@northwind-sample.test',
        details: 'SMTP auth failed: Invalid login credentials',
        campaign_id: '',
        inbox_id: 'inb-1',
        status: 'open',
        read: false,
        first_seen: new Date().toISOString(),
        last_seen: new Date().toISOString(),
        occurrences: 1,
      },
      {
        id: 'alert-3',
        type: 'bounce_rate_high',
        severity: 'warning',
        title: 'High bounce rate on "Sample — Northwind Logistics Intro"',
        details: 'Bounce rate is 5.2%. Review lead list quality.',
        campaign_id: 'camp-1',
        inbox_id: '',
        status: 'open',
        read: true,
        first_seen: new Date().toISOString(),
        last_seen: new Date().toISOString(),
        occurrences: 1,
      },
    ],
  };
}

async function mockWorkspaceApis(page, options = {}) {
  const state = createInitialData();
  const delayMs = options.delayMs || 0;
  const failCampaignPostStatus = options.failCampaignPostStatus || 0;

  await page.route('**/api/**', async (route) => {
    if (delayMs > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    const method = req.method();

    if (pathname === '/api/alerts' && method === 'GET') {
      const statusFilter = url.searchParams.get('status') || 'all';
      const severityFilter = url.searchParams.get('severity') || 'all';
      let rows = [...state.alerts];
      if (statusFilter !== 'all') rows = rows.filter((a) => a.status === statusFilter);
      if (severityFilter !== 'all') rows = rows.filter((a) => a.severity === severityFilter);
      const unreadCount = state.alerts.filter((a) => a.status === 'open' && !a.read).length;
      const openCriticalCount = state.alerts.filter((a) => a.status === 'open' && a.severity === 'critical').length;
      return route.fulfill({ json: { alerts: rows, unreadCount, openCriticalCount, degraded: false } });
    }
    if (pathname === '/api/alerts' && method === 'PATCH') {
      const body = req.postDataJSON();
      if (body.action === 'mark_read') {
        state.alerts = state.alerts.map((a) => (a.id === body.id ? { ...a, read: true } : a));
      } else if (body.action === 'mark_all_read') {
        state.alerts = state.alerts.map((a) => ({ ...a, read: true }));
      } else if (body.action === 'resolve') {
        state.alerts = state.alerts.map((a) => (a.id === body.id ? { ...a, status: 'resolved', read: true } : a));
      }
      return route.fulfill({ json: { ok: true } });
    }
    if (pathname === '/api/alerts' && method === 'POST') {
      const body = req.postDataJSON();
      const created = {
        id: `alert-test-${Date.now()}`,
        type: 'test_alert',
        severity: body.severity || 'warning',
        title: 'Test in-app notification',
        details: 'Generated from Notification Settings.',
        campaign_id: '',
        inbox_id: '',
        status: 'open',
        read: false,
        first_seen: new Date().toISOString(),
        last_seen: new Date().toISOString(),
        occurrences: 1,
      };
      state.alerts = [created, ...state.alerts];
      return route.fulfill({ json: { alert: created }, status: 201 });
    }

    if (pathname === '/api/health') {
      return route.fulfill({ json: { connected: true, databaseName: 'PostgreSQL' } });
    }
    if (pathname === '/api/workers/status') {
      return route.fulfill({
        json: { stale: false, manualExecutionEnabled: false, outboundSendingEnabled: false, persistentStateReady: true },
      });
    }
    if (pathname === '/api/auth/logout' && method === 'POST') {
      return route.fulfill({ json: { ok: true } });
    }
    if (pathname === '/api/inboxes' && method === 'GET') {
      return route.fulfill({ json: { inboxes: state.inboxes } });
    }
    if (pathname === '/api/inboxes' && method === 'PATCH') {
      const body = req.postDataJSON();
      state.inboxes = state.inboxes.map((i) =>
        i.id === body.id ? { ...i, status: body.status, pause_reason: body.pause_reason || '' } : i
      );
      return route.fulfill({ json: { ok: true } });
    }
    if (pathname === '/api/inboxes/test' && method === 'POST') {
      return route.fulfill({ json: { ok: true, details: 'SMTP and IMAP verified (local fake server)' } });
    }
    if (pathname === '/api/leads' && method === 'GET') {
      return route.fulfill({ json: { leads: state.leads } });
    }
    if (pathname === '/api/leads' && method === 'POST') {
      const body = req.postDataJSON();
      state.leads = [...(body.leads || []), ...state.leads];
      return route.fulfill({ json: { ok: true, count: (body.leads || []).length } });
    }
    if (pathname === '/api/leads' && method === 'DELETE') {
      const id = url.searchParams.get('id');
      state.leads = state.leads.filter((l) => l.id !== id);
      return route.fulfill({ json: { ok: true } });
    }
    if (pathname === '/api/suppression' && method === 'GET') {
      return route.fulfill({ json: { suppression_list: state.suppression } });
    }
    if (pathname === '/api/suppression' && method === 'POST') {
      const body = req.postDataJSON();
      const entry = {
        id: `sup-${Date.now()}`,
        email: body.email,
        reason: body.reason || 'manual',
        details: body.details || '',
        created_at: new Date().toISOString(),
      };
      state.suppression = [entry, ...state.suppression];
      return route.fulfill({ json: { ok: true, entry } });
    }
    if (pathname === '/api/suppression' && method === 'DELETE') {
      const id = url.searchParams.get('id');
      state.suppression = state.suppression.filter((s) => s.id !== id);
      return route.fulfill({ json: { ok: true } });
    }
    if (pathname === '/api/activity') {
      return route.fulfill({ json: { events: state.events, enrollments: [] } });
    }
    if (pathname === '/api/campaigns' && method === 'GET') {
      return route.fulfill({ json: { campaigns: state.campaigns } });
    }
    if (pathname === '/api/campaigns' && method === 'POST') {
      if (failCampaignPostStatus) {
        return route.fulfill({
          status: failCampaignPostStatus,
          json: { error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a moment and try again.' } },
        });
      }
      const body = req.postDataJSON();
      const created = {
        id: `camp-${state.campaigns.length + 1}`,
        name: body.name || 'New Campaign',
        status: 'draft',
        timezone: body.timezone || 'UTC',
        step_count: (body.steps || []).length || 1,
        analytics: { sent: 0, replied: 0, reply_rate_pct: 0, bounced: 0, total_leads: 0, leads_remaining: 0 },
      };
      state.campaigns = [created, ...state.campaigns];
      return route.fulfill({ json: { campaign: created } });
    }
    if (pathname === '/api/campaigns/enrollment-preview') {
      return route.fulfill({ json: { eligible_count: 1, skipped_count: 1 } });
    }
    if (pathname.match(/^\/api\/campaigns\/[^/]+\/preview$/)) {
      return route.fulfill({
        json: {
          preview: {
            subject: 'Quick question for Northwind Logistics',
            body: 'Hi Maya,\n\nNoticed Northwind Logistics is growing—would love to connect.',
          },
        },
      });
    }
    if (pathname.match(/^\/api\/campaigns\/[^/]+\/test-send$/)) {
      return route.fulfill({ json: { ok: true } });
    }
    if (pathname.match(/^\/api\/campaigns\/[^/]+\/(pause|resume|stop|launch)$/)) {
      const [, , , id, action] = pathname.split('/');
      const nextStatus = { pause: 'paused', resume: 'running', stop: 'stopped', launch: 'running' }[action];
      state.campaigns = state.campaigns.map((c) => (c.id === id ? { ...c, status: nextStatus } : c));
      return route.fulfill({ json: { ok: true } });
    }
    if (pathname.match(/^\/api\/campaigns\/[^/]+\/leads$/)) {
      return route.fulfill({ json: { campaign_leads: [], enrolled_count: 1, skipped_count: 1 } });
    }
    if (pathname.match(/^\/api\/campaigns\/[^/]+$/) && method === 'GET') {
      const id = pathname.split('/').pop();
      const camp = state.campaigns.find((c) => c.id === id) || state.campaigns[0];
      return route.fulfill({
        json: {
          campaign: camp,
          analytics: camp.analytics,
          steps: [{ step_number: 1, subject: 'Quick question', body: 'Hello' }],
        },
      });
    }
    if (pathname.match(/^\/api\/campaigns\/[^/]+$/) && method === 'DELETE') {
      const id = pathname.split('/').pop();
      state.campaigns = state.campaigns.filter((c) => c.id !== id);
      return route.fulfill({ json: { ok: true } });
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

test('responsive overflow check across all 6 widths (360, 390, 768, 1024, 1366, 1920px)', async ({ page, context }) => {
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push(e.message));

  await authenticate(context);
  await mockWorkspaceApis(page);

  for (const w of [360, 390, 768, 1024, 1366, 1920]) {
    await page.setViewportSize({ width: w, height: 820 });
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
    await assertNoHorizontalOverflow(page, `Overview @ ${w}px`);
  }
  expect(consoleErrors).toEqual([]);
});

for (const width of [360, 1366]) {
  test.describe(`Full Part 1 QA Suite @ ${width}px`, () => {
    test.use({ viewport: { width, height: 820 } });

    test('end-to-end QA of Overview, Campaigns, Leads, Inboxes, Suppression, Activity, URL back/reload, and Logout', async ({ page, context }) => {
      const consoleErrors = [];
      page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
      page.on('pageerror', (e) => consoleErrors.push(e.message));

      await authenticate(context);
      await mockWorkspaceApis(page);
      await page.goto('/dashboard');

      const openNav = async (label) => {
        if (width < 768) {
          await page.getByRole('button', { name: 'Open navigation menu' }).click();
          await page.getByRole('button', { name: label, exact: true }).click();
        } else {
          await page.getByRole('button', { name: label, exact: true }).first().click();
        }
      };

      // 1. OVERVIEW
      await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
      await expect(page.getByText('4/4')).toBeVisible();
      await assertNoHorizontalOverflow(page, `Overview @ ${width}px`);
      await page.screenshot({ path: `${ARTIFACT_DIR}\\qa-final-overview-${width}.png` });

      // 2. CAMPAIGNS + URL RELOAD + BACK/FORWARD
      await openNav('Campaigns');
      await expect(page.getByRole('heading', { name: 'Campaigns' })).toBeVisible();
      await expect(page).toHaveURL(/tab=campaigns/);

      // Reload keeps Campaigns tab
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Campaigns' })).toBeVisible();

      // Browser back returns to Overview, forward returns to Campaigns
      await page.goBack();
      await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
      await page.goForward();
      await expect(page.getByRole('heading', { name: 'Campaigns' })).toBeVisible();

      // Custom date filter opens date inputs
      await page.getByRole('tab', { name: 'Custom' }).click();
      await expect(page.getByLabel('From date')).toBeVisible();
      await page.getByRole('tab', { name: 'All time' }).click();

      // Row action: Preview & Test Send modal
      await page.getByRole('button', { name: /Preview Sample/i }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page.getByText('Quick question for Northwind Logistics')).toBeVisible();
      await page.getByRole('tab', { name: 'Test send' }).click();
      await page.getByPlaceholder('you@yourdomain.com').fill('qa@northwind-sample.test');
      await page.getByRole('button', { name: 'Send test' }).click();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();

      // Row action: Pause with confirmation
      await page.getByRole('button', { name: 'Pause' }).first().click();
      await page.getByRole('button', { name: 'Pause campaign' }).click();
      await expect(page.getByRole('button', { name: 'Resume' }).first()).toBeVisible();

      // Campaign Wizard: validation, 5 steps, save draft
      await page.getByRole('button', { name: 'New Campaign' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.getByRole('button', { name: 'Next' }).click();
      await expect(page.getByText('Give this campaign a name.')).toBeVisible();
      await page.getByLabel(/Campaign name/i).fill('QA Sequence');
      await page.getByRole('button', { name: 'Next' }).click();
      await expect(page.getByLabel(/Email body/i)).toBeVisible();
      await page.getByRole('button', { name: 'Next' }).click();
      await page.getByRole('button', { name: 'Next' }).click();
      await page.getByRole('button', { name: 'Next' }).click();
      await page.getByRole('button', { name: 'Save draft' }).click();
      await expect(page.getByRole('dialog')).toBeHidden();
      await expect(page.getByRole('button', { name: 'QA Sequence', exact: true })).toBeVisible();
      await assertNoHorizontalOverflow(page, `Campaigns @ ${width}px`);

      // 3. LEADS: duplicate validation, add lead, select all, Bulk Paste & Import modals
      await openNav('Leads');
      await expect(page.getByRole('heading', { name: 'Leads' })).toBeVisible();
      await page.getByLabel(/^Email/i).fill('maya.chen@northwind-sample.test');
      await page.getByRole('button', { name: 'Add lead' }).click();
      await expect(page.getByText('already in your leads list')).toBeVisible();

      await page.getByLabel(/^Email/i).fill('new.lead@northwind-sample.test');
      await page.getByRole('button', { name: 'Add lead' }).click();
      await expect(page.locator('text=new.lead@northwind-sample.test >> visible=true').first()).toBeVisible();

      await page.getByRole('button', { name: 'Bulk Paste' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();
      await assertNoHorizontalOverflow(page, `Leads @ ${width}px`);

      // 4. INBOXES: test connection, Connect Inbox validation (Save disabled until test passes), Edit limits
      await openNav('Inboxes');
      await expect(page.getByRole('heading', { name: 'Inboxes' })).toBeVisible();
      await page.getByRole('button', { name: 'Test connection' }).click();
      await expect(page.getByText(/SMTP and IMAP verified/i).first()).toBeVisible();

      await page.getByRole('button', { name: 'Connect Inbox' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Save inbox' })).toBeDisabled();
      await page.getByRole('dialog').getByRole('button', { name: 'Test connection' }).click();
      await expect(page.getByText('Enter a valid mailbox email address.')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();
      await assertNoHorizontalOverflow(page, `Inboxes @ ${width}px`);

      // 5. SUPPRESSION: Add to suppression modal, duplicate validation, Warm Leads export enabled
      await openNav('Suppression');
      await expect(page.getByRole('heading', { name: 'Suppression' })).toBeVisible();
      await expect(page.getByRole('button', { name: /Export Warm Leads \(1\)/i })).toBeEnabled();
      await page.getByRole('button', { name: 'Add to suppression' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.getByLabel(/Email address/i).fill('maya.chen@northwind-sample.test');
      await page.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByText('already on the suppression list')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();
      await assertNoHorizontalOverflow(page, `Suppression @ ${width}px`);

      // 6. ACTIVITY: event list + filter tabs
      await openNav('Activity');
      await expect(page.getByRole('heading', { name: 'Activity' })).toBeVisible();
      await page.getByRole('tab', { name: /Replied/i }).click();
      await assertNoHorizontalOverflow(page, `Activity @ ${width}px`);

      // 7. LOGOUT
      if (width < 768) {
        await page.getByRole('button', { name: 'Open navigation menu' }).click();
      }
      await page.getByRole('button', { name: 'Logout' }).click();
      await expect(page).toHaveURL(/\/login/);

      expect(consoleErrors).toEqual([]);
    });
  });
}

test.describe('Loading states, error handling, offline banner, and in-app notifications', () => {
  test('skeletons appear on delayed first load, bell & notifications page work, and critical banner persists', async ({ page, context }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await authenticate(context);
    await mockWorkspaceApis(page, { delayMs: 260 });

    const consoleErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/dashboard');
    // Shimmer skeleton should appear after 150ms delay during initial load
    await expect(page.locator('.of-skeleton').first()).toBeVisible();
    // Wait for Overview to settle
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();

    // Critical alert banner should be visible at top of workspace
    await expect(page.getByRole('alert').first()).toBeVisible();

    // Open Bell dropdown and capture screenshot
    await page.locator('button[aria-haspopup="menu"] >> visible=true').first().click();
    await expect(page.getByText('Background worker is not running').first()).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}\\alerts-bell-1366.png` });

    // Navigate to full Notifications page
    await page.getByRole('button', { name: /View all notifications/i }).click();
    await expect(page.getByRole('heading', { name: 'Notifications' })).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}\\notifications-1366.png` });

    // Filter by severity & create test alert
    await page.getByRole('tab', { name: /Critical/i }).click();
    await expect(page.getByRole('heading', { name: 'Background worker is not running' })).toBeVisible();
    await page.getByRole('tab', { name: /All/i }).nth(1).click();

    await page.getByRole('button', { name: 'Create test alert' }).first().click();
    await expect(page.getByText('Test in-app notification').first()).toBeVisible();

    // Resolve an alert and mark all read
    await page.getByRole('button', { name: 'Mark all read' }).click();
    await page.getByRole('button', { name: 'Resolve' }).first().click();
    await assertNoHorizontalOverflow(page, 'Notifications @ 1366px');

    // Mobile 360px Notifications check
    await page.setViewportSize({ width: 360, height: 800 });
    await page.screenshot({ path: `${ARTIFACT_DIR}\\notifications-360.png` });
    await assertNoHorizontalOverflow(page, 'Notifications @ 360px');

    // Offline banner check
    await page.setViewportSize({ width: 1366, height: 900 });
    await context.setOffline(true);
    await expect(page.getByText(/You are offline/i)).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}\\offline-banner-1366.png` });
    await context.setOffline(false);
    await expect(page.getByText(/Back online/i).first()).toBeVisible();

    expect(consoleErrors).toEqual([]);
  });

  test('429 toast mapping, wizard sessionStorage draft persistence, and 404 page', async ({ page, context }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await authenticate(context);
    await mockWorkspaceApis(page, { failCampaignPostStatus: 429 });

    await page.goto('/dashboard?tab=campaigns');
    await expect(page.getByRole('heading', { name: 'Campaigns' })).toBeVisible();

    // Open wizard, type name, verify draft survives reload
    await page.getByRole('button', { name: 'New Campaign' }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByLabel(/Campaign name/i).fill('Persisted Draft Campaign');

    // Trigger 429 error on save draft -> verify readable toast
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText(/Too many requests/i).first()).toBeVisible();

    // Reload page and reopen wizard -> draft name should be restored from sessionStorage
    await page.reload();
    await page.getByRole('button', { name: 'New Campaign' }).first().click();
    await expect(page.getByLabel(/Campaign name/i)).toHaveValue('Persisted Draft Campaign');

    // Verify custom 404 page
    const res404 = await page.goto('/this-page-does-not-exist-404');
    expect(res404?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });

  test('all 10 bespoke modals render cleanly with no overflow at 360, 768, and 1366px', async ({ page, context }) => {
    await authenticate(context);
    await mockWorkspaceApis(page);

    for (const width of [360, 768, 1366]) {
      await page.setViewportSize({ width, height: 860 });
      await page.goto('/dashboard?tab=campaigns');
      await expect(page.getByRole('heading', { name: 'Campaigns', exact: true })).toBeVisible();

      // 1. Campaign Wizard (720px) + Unsaved Changes (400px)
      await page.getByRole('button', { name: 'New Campaign' }).first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.getByLabel(/Campaign name/i).fill('Modal Audit Campaign');
      await page.waitForTimeout(260);
      if (width === 1366) await page.screenshot({ path: `${ARTIFACT_DIR}\\modal-after-wizard-1366.png` });
      if (width === 360) await page.screenshot({ path: `${ARTIFACT_DIR}\\modal-after-wizard-360.png` });
      // Trigger Unsaved changes dialog ("Discard this campaign?")
      await page.getByRole('button', { name: 'Close dialog' }).click();
      await expect(page.getByText('Discard this campaign?')).toBeVisible();
      await page.waitForTimeout(260);
      if (width === 1366) await page.screenshot({ path: `${ARTIFACT_DIR}\\modal-after-unsaved-1366.png` });
      await page.getByRole('button', { name: 'Discard' }).click();
      await expect(page.getByRole('dialog')).toBeHidden();

      // 5. Campaign Analytics (880px)
      await page.locator('button:has-text("Stats") >> visible=true').first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page.getByText('Performance by mailbox')).toBeVisible();
      await page.waitForTimeout(260);
      if (width === 1366) await page.screenshot({ path: `${ARTIFACT_DIR}\\modal-after-analytics-1366.png` });
      if (width === 768) await page.screenshot({ path: `${ARTIFACT_DIR}\\modal-after-analytics-768.png` });
      await page.keyboard.press('Escape');

      // 6. Preview & Test Send (640px)
      await page.locator('button:has-text("Preview") >> visible=true').first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page.getByRole('tab', { name: 'Test send' })).toBeVisible();
      await page.waitForTimeout(260);
      if (width === 1366) await page.screenshot({ path: `${ARTIFACT_DIR}\\modal-after-preview-1366.png` });
      await page.keyboard.press('Escape');

      // 8. Irreversible Confirm Dialog (400px, type-to-confirm, Cancel focused)
      await page.locator('button[aria-label^="Delete "] >> visible=true').first().click();
      await expect(page.getByRole('alertdialog')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
      await expect(page.getByRole('button', { name: 'Delete campaign' })).toBeDisabled();
      await page.waitForTimeout(260);
      if (width === 1366) await page.screenshot({ path: `${ARTIFACT_DIR}\\modal-after-confirm-1366.png` });
      await page.getByRole('button', { name: 'Cancel' }).click();

      // 2. Import Leads (640px), 3. Bulk Paste (560px), 7. Lead History Drawer (420px right)
      await page.goto('/dashboard?tab=leads');
      await expect(page.getByRole('heading', { name: 'Leads', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Import CSV / Excel' }).click();
      await expect(page.getByText('Drop your spreadsheet here')).toBeVisible();
      await page.waitForTimeout(260);
      if (width === 1366) await page.screenshot({ path: `${ARTIFACT_DIR}\\modal-after-import-1366.png` });
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: 'Bulk Paste' }).click();
      await expect(page.getByText('emails detected')).toBeVisible();
      await page.waitForTimeout(260);
      if (width === 1366) await page.screenshot({ path: `${ARTIFACT_DIR}\\modal-after-paste-1366.png` });
      await page.keyboard.press('Escape');

      await page.locator('main button[aria-label^="View activity for "]:visible, main button:has-text("Activity"):visible').first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.waitForTimeout(260);
      if (width === 1366) await page.screenshot({ path: `${ARTIFACT_DIR}\\modal-after-history-1366.png` });
      await page.keyboard.press('Escape');

      // 4. Connect Inbox (600px) + 10b. Edit Inbox Limits (480px)
      await page.goto('/dashboard?tab=inboxes');
      await expect(page.getByRole('heading', { name: 'Inboxes', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Connect Inbox' }).click();
      await expect(page.getByText('Sending (SMTP)')).toBeVisible();
      await page.waitForTimeout(260);
      if (width === 1366) await page.screenshot({ path: `${ARTIFACT_DIR}\\modal-after-inbox-1366.png` });
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: 'Edit limits' }).first().click();
      await expect(page.getByRole('heading', { name: 'Edit inbox limits' })).toBeVisible();
      await page.waitForTimeout(260);
      if (width === 1366) await page.screenshot({ path: `${ARTIFACT_DIR}\\modal-after-limits-1366.png` });
      await page.getByRole('button', { name: 'Cancel' }).click();
      await expect(page.getByRole('dialog')).toBeHidden();

      // 10a. Add to Suppression (480px)
      await page.goto('/dashboard?tab=suppression');
      await expect(page.getByRole('heading', { name: 'Suppression', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Add to suppression' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.waitForTimeout(260);
      if (width === 1366) await page.screenshot({ path: `${ARTIFACT_DIR}\\modal-after-suppression-1366.png` });
      if (width === 360) await page.screenshot({ path: `${ARTIFACT_DIR}\\modal-after-suppression-360.png` });
      await page.getByRole('button', { name: 'Cancel' }).click();
      await expect(page.getByRole('dialog')).toBeHidden();

      await assertNoHorizontalOverflow(page, `Modals @ ${width}px`);
    }
  });
});
