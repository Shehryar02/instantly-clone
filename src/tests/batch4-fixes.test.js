import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { inboxCreateSchema, inboxPatchSchema } from '../lib/api/schemas.js';

test('Schema: inboxCreateSchema validates status enum and required credentials per provider without breaking inboxPatchSchema', () => {
  // Valid SMTP/IMAP
  const smtpOk = inboxCreateSchema.safeParse({
    email: 'alex@example.com',
    provider: 'smtp_imap',
    status: 'active',
    credentials: {
      smtp_host: 'smtp.example.com',
      smtp_port: 587,
      smtp_pass: 'app-pass',
      imap_host: 'imap.example.com',
      imap_port: 993,
    },
  });
  assert.equal(smtpOk.success, true);

  // Valid Gmail OAuth2 (client_id/client_secret optional when configured in server env)
  const gmailOk = inboxCreateSchema.safeParse({
    email: 'alex@gmail.com',
    provider: 'gmail_oauth',
    status: 'paused',
    credentials: {
      refresh_token: '1//0g-sample-token',
    },
  });
  assert.equal(gmailOk.success, true);

  // Invalid status rejected
  const badStatus = inboxCreateSchema.safeParse({
    email: 'alex@example.com',
    provider: 'smtp_imap',
    status: 'archived',
    credentials: { smtp_host: 'smtp.example.com', smtp_pass: 'secret', imap_host: 'imap.example.com' },
  });
  assert.equal(badStatus.success, false);

  // Missing SMTP fields rejected
  const missingSmtp = inboxCreateSchema.safeParse({
    email: 'alex@example.com',
    provider: 'smtp_imap',
    credentials: { smtp_host: 'smtp.example.com' },
  });
  assert.equal(missingSmtp.success, false);
  const paths = missingSmtp.error.issues.map((i) => i.path.join('.'));
  assert.ok(paths.includes('credentials.smtp_pass'));
  assert.ok(paths.includes('credentials.imap_host'));

  // Missing Gmail refresh_token rejected
  const missingGmail = inboxCreateSchema.safeParse({
    email: 'alex@gmail.com',
    provider: 'gmail_oauth',
    credentials: {},
  });
  assert.equal(missingGmail.success, false);
  assert.ok(missingGmail.error.issues.some((i) => i.path.join('.') === 'credentials.refresh_token'));

  // Partial PATCH without credentials still works
  const patchOk = inboxPatchSchema.safeParse({ id: 'inb-1', status: 'paused', daily_cap: 25 });
  assert.equal(patchOk.success, true);

  const patchBadStatus = inboxPatchSchema.safeParse({ id: 'inb-1', status: 'invalid_state' });
  assert.equal(patchBadStatus.success, false);
});

test('UX-12, UX-13, UX-16 & NotificationBell: Tabs 2D indicator, Field aria-describedby, DataTable search label, Login shared controls, Bell keyboard nav', async () => {
  const tabsSrc = await fs.readFile(path.join(process.cwd(), 'src/components/ui/Tabs.jsx'), 'utf8');
  assert.match(tabsSrc, /translate3d\(\$\{indicator\.x\}px, \$\{indicator\.y\}px, 0\)/);
  assert.match(tabsSrc, /height:\s*`\$\{indicator\.h\}px`/);

  const formSrc = await fs.readFile(path.join(process.cwd(), 'src/components/ui/FormControls.jsx'), 'utf8');
  assert.match(formSrc, /React\.cloneElement\(children/);
  assert.match(formSrc, /aria-describedby/);

  const tableSrc = await fs.readFile(path.join(process.cwd(), 'src/components/ui/DataTable.jsx'), 'utf8');
  assert.match(tableSrc, /aria-label=\{searchPlaceholder\}/);

  const campsSrc = await fs.readFile(path.join(process.cwd(), 'src/components/CampaignsView.jsx'), 'utf8');
  assert.match(campsSrc, /<Input\s+type="date"/);

  const loginSrc = await fs.readFile(path.join(process.cwd(), 'src/app/login/page.jsx'), 'utf8');
  assert.match(loginSrc, /import Button from '@\/components\/ui\/Button'/);
  assert.match(loginSrc, /import \{ Field, Input \} from '@\/components\/ui\/FormControls'/);

  const bellSrc = await fs.readFile(path.join(process.cwd(), 'src/components/NotificationBell.jsx'), 'utf8');
  assert.match(bellSrc, /triggerRef\.current\?\.focus\(\)/);
  assert.match(bellSrc, /e\.key === 'ArrowDown'/);
  assert.match(bellSrc, /e\.key === 'ArrowUp'/);
  assert.match(bellSrc, /role="menuitem"/);
});
