# OutreachFlow — Cold-Email Campaign System

A Next.js cold-email outreach & automated follow-up platform backed by **Google Sheets** (batched API repository) with support for both **SMTP/IMAP** and **Gmail API (OAuth2)** sender inboxes.

> The platform focuses on reliable sending, human-like pacing, follow-up threading, reply/bounce/OOO detection, global suppression, and compliance—with **no open or click tracking**.

---

## 1. Prerequisites & Environment Setup

### 1.1 Install Dependencies
```bash
npm install
```

### 1.2 Environment Variables (`.env`)
Create or update `.env` in the project root:

```env
# Google Sheets Database (Service Account)
GOOGLE_SERVICE_ACCOUNT_EMAIL=your-sa@your-project.iam.gserviceaccount.com
GOOGLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
GOOGLE_SHEETS_SPREADSHEET_ID=your_spreadsheet_id_here

# App URL (used to build signed one-click unsubscribe links)
NEXT_PUBLIC_APP_URL=https://app.yourdomain.com

# Security secrets. All of these are required. The app refuses to start without them.
# UNSUBSCRIBE_SECRET must be different from CRON_SECRET.
# CREDENTIALS_ENCRYPTION_KEY is 64 hex characters:
# node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
UNSUBSCRIBE_SECRET=replace-with-32-byte-random-hex
CRON_SECRET=replace-with-worker-bearer-secret
CREDENTIALS_ENCRYPTION_KEY=
SESSION_SECRET=replace-with-session-signing-secret
ADMIN_PASSWORD=replace-with-a-long-password

# Optional: Only required if using Gmail OAuth2 inboxes
GOOGLE_OAUTH_CLIENT_ID=...
GOOGLE_OAUTH_CLIENT_SECRET=...
```

### 1.3 Google Sheets Setup
1. Create a Google Spreadsheet and copy its ID from the URL (`https://docs.google.com/spreadsheets/d/<ID>/edit`).
2. Share the spreadsheet with `GOOGLE_SERVICE_ACCOUNT_EMAIL` as **Editor**.
3. The batched repository (`src/lib/sheets/client.js`) automatically provisions the application tabs and header rows on first access:
   - `Leads` (staging + outreach leads, including custom columns)
   - `campaigns`
   - `campaign_steps`
   - `campaign_leads` (per-lead campaign state)
   - `inboxes`
   - `suppression_list`
   - `send_log`

---

## 2. Running the App, Workers & Tests

### Web Server & API
```bash
npm run dev
# or production:
npm run build && npm run start
```

The workspace requires a password (`ADMIN_PASSWORD`). Sign in at `/login`. The session cookie is httpOnly. Standalone production disables HTTP worker triggers. Explicit development/HTTP mode uses `Authorization: Bearer <CRON_SECRET>` for external requests and the admin session for manual buttons.

### Background Workers (Scheduler + Reply/Bounce Poller)
Option A — **Standalone Node worker** (runs scheduler every 60s and inbox polling every 120s):
```bash
npm run worker
```

Legacy alternative only — **Explicit HTTP mode** (`WORKER_MODE=http`; never run alongside standalone, and not supported on independent serverless filesystems). Pass `Authorization: Bearer <CRON_SECRET>`:
- Every 1 minute: `POST /api/workers/scheduler`
- Every 2–5 minutes: `POST /api/workers/inbox-poll`

### Unit Tests
```bash
npm test
```

---

## 3. REST API Reference

| Endpoint | Methods | Purpose |
|---|---|---|
| `/api/inboxes` | `GET`, `POST`, `PATCH` | Register/update SMTP+IMAP or Gmail OAuth sender inboxes & warm-up caps |
| `/api/campaigns` | `GET`, `POST` | List campaigns with analytics; create a campaign + sequence steps |
| `/api/campaigns/[id]` | `GET`, `PATCH` | Fetch campaign details + analytics; edit settings & steps |
| `/api/campaigns/[id]/leads` | `GET`, `POST` | Assign leads by `list_names`, `lead_ids`, or verification filters (dedup + suppression enforced) |
| `/api/campaigns/[id]/preview` | `POST` | Render template (`{{var\|fallback}}`, `{spin\|tax}`, footer) for a sample lead |
| `/api/campaigns/[id]/test-send` | `POST` | Send a live `[TEST]` email before launch |
| `/api/campaigns/[id]/launch` | `POST` | Validate steps/address/inboxes and launch (`running` or `scheduled`) |
| `/api/campaigns/[id]/pause` | `POST` | Pause campaign while preserving all per-lead progress |
| `/api/campaigns/[id]/resume` | `POST` | Resume paused campaign |
| `/api/suppression` | `GET`, `POST` | View or manually add entries to the global suppression list |
| `/api/unsubscribe` | `GET`, `POST` | Signed one-click unsubscribe handler (`List-Unsubscribe-Post`) |
| `/api/workers/scheduler` | `POST` | Development/HTTP mode only: trigger one scheduler cycle |
| `/api/workers/inbox-poll` | `POST` | Development/HTTP mode only: trigger reply, OOO, bounce, and unsubscribe polling |

---

## 4. Sending Domain DNS Requirements (SPF, DKIM, DMARC)

Before sending cold outreach from any domain/inbox, configure all three authentication records at your DNS provider. **Never send cold outreach from your primary corporate domain**—use dedicated secondary domains (e.g., `tryacme.com`, `getacme.io`) with warm-up enabled.

### 4.1 SPF (Sender Policy Framework)
Authorizes which mail servers can send on behalf of your domain. Only **one** `v=spf1` TXT record may exist on the root (`@`) domain.

- **Google Workspace:**
  ```text
  Type: TXT   Host: @   Value: v=spf1 include:_spf.google.com ~all
  ```
- **Microsoft 365:**
  ```text
  Type: TXT   Host: @   Value: v=spf1 include:spf.protection.outlook.com ~all
  ```
- **Custom SMTP relay:** Include your provider's `include:...` mechanism and keep DNS lookups `<= 10`. Use `~all` (SoftFail) or `-all` (Fail).

### 4.2 DKIM (DomainKeys Identified Mail)
Cryptographically signs every outgoing email and headers (`From`, `Subject`, `Message-ID`, `In-Reply-To`).

- **Google Workspace:** Admin Console → *Apps → Google Workspace → Gmail → Authenticate email* → Generate 2048-bit key → publish the `TXT` record at `google._domainkey` → click **Start authentication**.
- **Microsoft 365 / Custom SMTP:** Publish the two `CNAME` or `TXT` selector records (`selector1._domainkey`, `selector2._domainkey`, or `default._domainkey`) provided by your ESP, then verify signing is active in raw message headers (`DKIM-Signature: ...`).

### 4.3 DMARC (Domain-based Message Authentication, Reporting & Conformance)
Tells receiving servers how to handle messages that fail SPF/DKIM alignment and enables aggregate reporting.

Add a `TXT` record at `_dmarc`:
- **Initial monitoring (recommended during warm-up):**
  ```text
  Type: TXT   Host: _dmarc   Value: v=DMARC1; p=none; rua=mailto:dmarc@yourdomain.com; adkim=r; aspf=r; pct=100
  ```
- **Enforced (after verifying 100% SPF/DKIM pass rates):**
  ```text
  Type: TXT   Host: _dmarc   Value: v=DMARC1; p=quarantine; rua=mailto:dmarc@yourdomain.com; adkim=s; aspf=s; pct=100
  ```
  (Upgrade to `p=reject` once all legitimate senders are confirmed aligned.)

### 4.4 Additional Deliverability Checklist
- **Custom Tracking Domain:** Not needed (open/click tracking is intentionally disabled in Phase 1).
- **Reverse DNS (rDNS / PTR):** If self-hosting SMTP, ensure the sending IP's PTR record matches your SMTP `EHLO` hostname.
- **Warm-up Ramp:** Enable `warmup_enabled: true` on new inboxes (`warmup_start_cap: 5`, `warmup_increment_per_day: 3`) and keep campaign `bounce_threshold_pct` at `<= 4%`.


## Phase 2: single-host worker architecture

Production consists of one Next.js web process and exactly one standalone worker on the **same persistent Linux VM**, using Google Sheets and a shared local filesystem. It does not depend on browser visits. Multiple hosts, ephemeral/serverless workers and independent state directories for the same sheet are unsupported. No deployment or systemd service is included in this phase.

Use Node.js 24, install with `npm ci`, and configure the variable **names** in [.env.example](.env.example). Keep the real `.env` outside source control. Production defaults to `WORKER_MODE=standalone`; use an explicit absolute persistent `WORKER_STATE_DIR` such as `/var/lib/outreachflow`. The web and worker must use the same Unix service account, state path, spreadsheet ID and encryption/signing keys. Temporary directories are rejected. The directory needs exclusive file creation, atomic same-directory rename and working file/directory fsync. Never clear its journals as maintenance.

```sh
npm run build
NODE_ENV=production npm start
# In a separate supervised process on the same host:
NODE_ENV=production npm run worker
```

`npm run worker` reads `.env`; the process supervisor must also supply `NODE_ENV=production`. The worker takes a lifetime ownership lock, performs an initial scheduler and inbox poll, then schedules every 60 seconds and polls every 120 seconds. It never overlaps cycles or compensates for downtime with unlimited sends. Campaign windows, verification, suppression, daily/hourly caps, warmup and pacing still apply. SIGINT/SIGTERM stop new work and drain the current operation up to `WORKER_SHUTDOWN_TIMEOUT_MS` (default 30 seconds); forced termination deliberately retains locks and claims.

HTTP scheduler/poll/tick/manual routes are disabled in standalone mode. GET execution returns 405 in every mode. `/api/workers/status` remains authenticated and read-only with respect to application data. The dashboard disables manual buttons in standalone mode. `WORKER_MODE=development` preserves local workflows and is forbidden in production. `WORKER_MODE=http` is an explicit legacy alternative; never use it alongside the standalone runner. Cron secrets belong in headers, never URLs. The Vercel worker schedule was removed.

Delivery states, stable Message-IDs, event IDs and fsynced local journals prevent blind resend after restart. **Exactly-once email delivery is not guaranteed.** A lost acceptance reply or ambiguous Sheets write pauses affected work and can require offline operator evidence. An absent Sent item is not proof of non-delivery. Read [the operations and recovery guide](docs/PHASE2-OPERATIONS.md) before starting production or recovering a stopped process.

`npm run encrypt-inboxes` is now a **read-only dry-run report**, including encrypted-valid/plaintext/unreadable counts. It never prints credentials. No live migration was performed. Only after an offline backup and explicit migration authorization, use `npm run encrypt-inboxes -- --apply --backup-confirmed`; rerun the report, then enable `CREDENTIALS_ENCRYPTED_ONLY=1`. Preserve the existing AES-256-GCM key and any legacy key file needed for decryption; rotating a signing key does not rotate encryption. `UNSUBSCRIBE_PREVIOUS_SECRET` optionally preserves old signed links during unsubscribe-secret rotation. Existing footer choices are preserved; new campaigns default to visible unsubscribe links. GET is a confirmation page; signed form-encoded POST supports one-click unsubscribe.

Production cookies remain Secure, HttpOnly and SameSite=Lax; HTTPS is required. Login ignores forwarding headers by default and uses one shared rate-limit bucket. Only enable `TRUST_PROXY_HEADERS=1` behind a private reverse proxy that strips and replaces client forwarding headers and prevents direct access to Next.js. Restarting the process resets its in-memory login limiter; add proxy-level throttling during deployment.

Back up Sheets, the entire state directory (including delivery/append journals), configuration and encryption keys consistently with **both processes stopped**. Store key backups separately and restrict backup access. Restore the matching state and spreadsheet together. Manual row deletion, sorting and sheet edits while app processes run can invalidate row assumptions; pause/stop the application first. Historical send_log scans remain intact; see the handoff for future indexing/checkpoint proposals.

Automated checks are `npm test`, `npm run lint` and `npm run build`. Tests replace inherited provider configuration with fake values and block outbound sockets/HTTP/fetch. They use injected repositories/transports and temporary filesystem directories. `src/tests/build-safety.js` can be preloaded through `NODE_OPTIONS=--import=<absolute-file-URL>` for a fake-config, outbound-blocked build check with mocked Google Fonts and compiler loopback IPC; never use that preload to deploy a runtime build.

Mailbox connectivity, domain authentication, provider policies/limits, persistent mounts, HTTPS, service supervision and Linux recovery behavior must be verified in the next deployment phase. No cloud resources, production Sheets writes, real email sends or systemd units were created here.
