# OutreachFlow — Cold-Email Campaign System (Phase 1)

A Next.js cold-email outreach & automated follow-up platform backed by **Google Sheets** (batched API repository) with support for both **SMTP/IMAP** and **Gmail API (OAuth2)** sender inboxes.

> Phase 1 focuses purely on reliable sending, human-like pacing, follow-up threading, reply/bounce/OOO detection, global suppression, and compliance—with **no open or click tracking**.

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

# Security secrets
UNSUBSCRIBE_SECRET=replace-with-32-byte-random-hex
CRON_SECRET=replace-with-worker-bearer-secret

# Optional: Only required if using Gmail OAuth2 inboxes
GOOGLE_OAUTH_CLIENT_ID=...
GOOGLE_OAUTH_CLIENT_SECRET=...
```

### 1.3 Google Sheets Setup
1. Create a Google Spreadsheet and copy its ID from the URL (`https://docs.google.com/spreadsheets/d/<ID>/edit`).
2. Share the spreadsheet with `GOOGLE_SERVICE_ACCOUNT_EMAIL` as **Editor**.
3. The batched repository (`src/lib/sheets/client.js`) automatically provisions all 7 tabs and header rows on first access:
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

### Background Workers (Scheduler + Reply/Bounce Poller)
Option A — **Standalone Node worker** (runs scheduler every 60s and inbox polling every 120s):
```bash
npm run worker
```

Option B — **External Cron / Vercel Cron** (pass `Authorization: Bearer <CRON_SECRET>`):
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
| `/api/workers/scheduler` | `GET`, `POST` | Trigger one scheduler cycle |
| `/api/workers/inbox-poll` | `GET`, `POST` | Trigger reply, OOO, bounce, and unsubscribe polling |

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
