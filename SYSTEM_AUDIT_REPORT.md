# OutreachFlow — Full System Audit & Instantly.ai Replacement Blueprint

**Audit Date:** 2026-12-26  
**Codebase:** `instantly-clone` (OutreachFlow)  
**Stack:** Next.js 16.4.6 (App Router + Turbopack) · React 19 · Tailwind CSS v4 · TanStack Query · Zustand · Prisma 6.19.3 · PostgreSQL · Standalone Node Worker (`src/workers/runner.js`) · Nginx + systemd  
**Goal:** Audit every layer of the current platform, diagnose active production bugs, and define the exact roadmap to make OutreachFlow a production-grade **Instantly.ai replacement** for cold email outreach and automated follow-ups.

---

## 1. Executive Summary

OutreachFlow already has a **stronger reliability core** than most early-stage cold email tools:
- Durable delivery journaling (`delivery_journals`, `append_journals`) that prevents duplicate sends across crashes/restarts.
- PostgreSQL advisory locks (`pg_try_advisory_lock`) guaranteeing single-worker ownership and serialized mutations.
- AES-256-GCM encryption at rest for SMTP/IMAP and Gmail OAuth2 credentials.
- Working multi-step sequences with same-thread follow-ups (`In-Reply-To` / `References` / Gmail `threadId`), reply/OOO/bounce/unsubscribe classification, suppression enforcement, daily/hourly caps, gradual ramp, and in-app health monitoring (`system_alerts`).
- Clean, responsive dashboard UI with 10 purpose-built modals, skeletons, error boundaries, and SEO-ready public pages.

However, **several real bugs and architectural bottlenecks** must be fixed before running high-volume client campaigns, and **key Instantly.ai features** (Unibox / Unified Inbox, Email Verification, Warmup Network, A/B Testing UI, Multi-Workspace/Team Access, DNS Deliverability Checker, Webhooks/CRM) are not yet built.

---

## 2. Active Bugs & Code-Level Audit Findings

### P0 — Critical Bugs (Currently Blocking Live Sending)

#### BUG-01: `SEND_ALLOWLIST` blocks live recipients AND wrongly auto-pauses healthy mailboxes
- **Observed in production:**
  - Activity log: `Failed: Recipient flow26849@gmail.com is blocked by SEND_ALLOWLIST` (and `flow27598@gmail.com`, `kratecx@gmail.com`).
  - Notification: `Mailbox auto-paused: mukamranatt@gmail.com — Repeated send errors (3): Recipient kratecx@gmail.com is blocked by SEND_ALLOWLIST (×499)`.
- **Root cause (Config + Code):**
  1. **Server config (`/etc/outreachflow/outreachflow.env`)**: `SEND_ALLOWLIST` is still populated with a test-only list, so `assertRecipientAllowed()` in `src/lib/campaigns/sending-policy.js` rejects all real leads.
  2. **Code bug in `src/lib/campaigns/scheduler.js` (lines 625–636)**: When `sendWithRetry()` returns `ok: false` due to `RECIPIENT_NOT_ALLOWED`, `scheduler.js` increments `chosenInbox.consecutive_errors += 1`. After 3 allowlist blocks, it **auto-pauses the healthy mailbox** (`status = 'paused'`). A policy block is NOT an SMTP/mailbox failure.
- **Fix:**
  - **Server immediately:** Clear `SEND_ALLOWLIST=` in `/etc/outreachflow/outreachflow.env`, set `OUTBOUND_SENDING_ENABLED=true`, restart services, and click **Activate** on `mukamranatt@gmail.com` in **Inboxes**.
  - **Code fix (recommended):** In `scheduler.js`, check `sendResult.code === 'RECIPIENT_NOT_ALLOWED'` (or `err.code`) and skip incrementing `chosenInbox.consecutive_errors` for policy blocks.

#### BUG-02: False-positive `Campaign may be stuck` alert storm (`×1294`)
- **Observed in production:** `Campaign may be stuck: Roofing Outreach — 6 lead(s) are overdue with no sends in the last 2 hours (×1294)`.
- **Root cause:**
  - In `src/lib/monitoring/health-monitor.js` (lines 226–247), `campaign_stuck` checks only whether `next_send_at < twoHoursAgo` and `recentSends.length === 0`.
  - It does **not** check:
    1. Whether the campaign is currently **inside its configured sending window / allowed weekdays** (it triggers all night and all weekend!).
    2. Whether `OUTBOUND_SENDING_ENABLED=false` (safe mode).
    3. Whether all assigned inboxes are paused (in which case the root cause is already reported by `inbox_auto_paused` / `inbox_auth_failed`).
  - Furthermore, because `GET /api/alerts` runs `evaluateSystemAlerts` on every 30s dashboard poll AND the worker runs it on every tick, `occurrences` balloons rapidly (`×1294`).
- **Fix:** Gate `campaign_stuck` on `outboundSendingEnabled()`, active assigned inbox availability, and `isWithinSendingWindow(campaign, null, now)`.

---

### P1 — High-Priority Functional & Scalability Bugs

#### BUG-03: Full-table loading in `DatabaseRepository` (`loadTables` / `getAll`) will degrade at scale
- **Location:** `src/lib/db/repository.js`, `src/lib/campaigns/scheduler.js`, `src/lib/campaigns/service.js`, `src/lib/monitoring/health-monitor.js`.
- **Issue:** Every scheduler tick, inbox poll, alert evaluation, and API read calls `repo.loadTables(['campaigns', 'campaign_leads', 'leads', 'inboxes', 'send_log', ...])`, loading **entire tables into Node.js RAM** on every tick.
- **Impact:** Fine for 500 leads, but at 50,000+ leads / 200,000+ `send_log` rows on a 2GB VPS, this will cause OOM crashes and multi-second DB locks.
- **Fix:** Add targeted indexed Prisma queries (`findMany` with `where: { status: { in: ['pending', 'in_progress'] }, next_send_at: { lte: nowIso } }`, `take: batchSize`) and SQL `COUNT`/`GROUP BY` for analytics and health monitoring.

#### BUG-04: `campaign_leads` failed sends are paused after `maxLeadErrors` with no UI "Retry failed leads" action
- **Location:** `src/lib/campaigns/scheduler.js` (lines 638–643), `src/components/CampaignAnalyticsModal.jsx`.
- **Issue:** When a lead fails 3 times (e.g., during the `SEND_ALLOWLIST` misconfiguration), `cl.status` becomes `'paused'`. There is no button in the dashboard to reset/retry paused leads after fixing the inbox or config.
- **Fix:** Add a `Retry paused leads` action per campaign (and per lead) that resets `status = 'pending'`, `error_count = 0`, `last_error = ''`, `next_send_at = now` for non-uncertain failures.

#### BUG-05: Lead status (`Valid` / `Risky` / `Invalid` / `Unverified`) cannot be edited inline in the UI
- **Location:** `src/components/LeadsView.jsx`, `src/app/api/leads/route.js`.
- **Issue:** Users can add, import, filter, enroll, and delete leads, but cannot edit a lead's name, company, list, or verification status after import.
- **Fix:** Add `PATCH /api/leads` and an inline edit drawer/action in `LeadsView`.

#### BUG-06: Login rate limiter is in-memory only and resets on restart
- **Location:** `src/lib/auth/login-limit.js`.
- **Issue:** `attempts = new Map()` lives in process memory. Additionally, if `TRUST_PROXY_HEADERS !== "1"` on the server behind Nginx, `clientIp()` returns `"shared-client"` for **every user**, meaning 5 failed logins from any IP locks out the admin.
- **Fix:** Set `TRUST_PROXY_HEADERS=1` in `/etc/outreachflow/outreachflow.env` (since Nginx already sets `X-Real-IP $remote_addr`), and consider moving rate-limit buckets to PostgreSQL.

#### BUG-07: Gmail OAuth2 UI has no live OAuth redirect flow
- **Location:** `src/components/InboxesView.jsx`.
- **Issue:** The "Connect with Google" button currently expands manual `refresh_token` / `client_id` / `client_secret` inputs rather than initiating a real Google OAuth2 authorization code flow (`/api/auth/google/start` → `/api/auth/google/callback`).
- **Fix:** Implement server-side Google OAuth2 redirect + callback routes that exchange the auth code for a refresh token and save the encrypted inbox automatically.

#### BUG-08: A/B Testing (`variants_json`) exists in the scheduler & DB, but has NO UI in the Campaign Wizard
- **Location:** `prisma/schema.prisma` (`CampaignStep.variants_json`), `src/lib/campaigns/scheduler.js` (`pickStepVariant`), `src/components/CampaignWizardModal.jsx`.
- **Issue:** The backend already supports weighted A/B variants per step and logs `variant_id` in `send_log`, but `CampaignWizardModal` only edits a single subject/body per step.
- **Fix:** Add an `+ Add variant (A/B)` tab bar inside Step 2 (`Sequence`) and show per-variant reply rates in `CampaignAnalyticsModal`.

#### BUG-09: `send_log` and `system_alerts` have no retention/archival policy
- **Location:** `prisma/schema.prisma`, `src/workers/runner.js`.
- **Issue:** Both tables grow indefinitely. Over months of sending, `send_log` and resolved `system_alerts` will bloat disk and slow queries.
- **Fix:** Add a daily cleanup job in `runner.js` to prune resolved `system_alerts` older than 30 days and archive/index old `send_log` entries.

#### BUG-10: `reply-worker.js` reply/bounce/OOO classification is keyword-only
- **Location:** `src/lib/campaigns/reply-worker.js`.
- **Issue:** Works reliably for standard English bounces/OOO/unsubscribes, but non-English OOO replies, nuanced positive/negative replies (e.g. "Let's chat next quarter" vs "Not now"), and custom bounce formats can be misclassified.
- **Fix:** Expand DSN/RFC 3464 multipart parsing for bounces and optionally add an AI reply sentiment classifier (Interested / Meeting Request / Not Interested / OOO / Referral) for Instantly-level lead categorization.

---

## 3. System-Wide Architecture & File Audit

| Layer | Key Files | Current Health | Notes |
| :--- | :--- | :---: | :--- |
| **Database & Schema** | `prisma/schema.prisma`, `src/lib/db/repository.js`, `src/lib/db/client.js` | **Good (Needs Query Optimization)** | Clean relational schema (12 models + `system_alerts`). Needs paginated/filtered queries instead of full-table `loadTables()`. |
| **Sending Engine** | `src/lib/campaigns/scheduler.js`, `delivery-state.js`, `append-state.js`, `sending-policy.js` | **Very Strong** | Crash-safe delivery claims, stable `Message-ID`, Sent-folder reconciliation, timezone windows, pacing, caps, gradual ramp. Fix `SEND_ALLOWLIST` counting as inbox error. |
| **Email Transports** | `src/lib/email/transport.js`, `smtp-imap.js`, `gmail.js`, `headers.js` | **Strong** | CRLF header injection protection, retry/backoff for transient 4xx only, IMAP & Gmail thread lookup. |
| **Reply & Bounce Poller** | `src/lib/campaigns/reply-worker.js` | **Good** | Stops follow-ups on reply, suppresses warm/unsub/hard-bounce, pauses lead after 3 soft bounces, auto-pauses campaign on bounce threshold. |
| **Standalone Worker** | `src/workers/runner.js`, `worker-state.js`, `recover.js` | **Strong** | Single-instance PostgreSQL advisory lock, graceful shutdown, heartbeat persistence, integrated health monitor. |
| **Auth & Security** | `src/proxy.js`, `src/lib/auth/session.js`, `csrf.js`, `login-limit.js`, `crypto/credentials.js` | **Strong** | Signed HTTP-only session cookies, CSRF origin checks, AES-256-GCM credentials, canonical HTTPS 301 redirect. Single-admin model (no multi-tenant workspaces yet). |
| **API Layer** | `src/app/api/**`, `src/lib/api/http.js`, `schemas.js`, `client.js` | **Good** | Zod validation, structured error envelope `{ error: { code, message, requestId } }`, typed client with 401 handling. |
| **Dashboard UI & Modals** | `src/app/dashboard/page.jsx`, `src/components/**`, `src/components/ui/**` | **Strong** | Responsive 360–1920px, TanStack Query + Zustand, 10 bespoke modals, shimmer skeletons, error boundaries, offline & critical alert banners. |
| **Monitoring & Alerts** | `src/lib/monitoring/health-monitor.js`, `alert-types.js`, `src/app/api/alerts/route.js` | **Good (Needs Window Gate)** | Strictly in-app (tested with no-mail-transport guard). Deduplicates & auto-resolves. Needs sending-window gate on `campaign_stuck`. |
| **Public Site & SEO** | `src/app/page.jsx`, `features/**`, `guides/**`, `deliverability`, `sitemap.js`, `robots.js` | **Strong** | SSR pages, JSON-LD, dynamic OG images, `noindex` on `/login` & `/dashboard`. |
| **Deployment & Ops** | `deploy/systemd/*`, `deploy/preflight.sh`, `deploy/backup.sh` | **Strong** | Dedicated `outreachflow` system user, hardened systemd units, quiet pg_dump backup script. |

---

## 4. Instantly.ai Replacement — Feature Gap Analysis

To replace **Instantly.ai** for cold email agencies or B2B outbound teams, here is how OutreachFlow compares today:

| Capability | Instantly.ai | OutreachFlow Today | Priority |
| :--- | :---: | :---: | :---: |
| Multi-step cold email sequences | Yes | **Yes** | Done |
| Same-thread follow-ups & spintax | Yes | **Yes** | Done |
| Multi-inbox rotation (round-robin / least-used) | Yes | **Yes** | Done |
| Daily/hourly limits & gradual send ramp | Yes | **Yes** | Done |
| Auto-stop on reply, bounce, unsubscribe | Yes | **Yes** | Done |
| Global suppression list & Excel/CSV import-export | Yes | **Yes** | Done |
| **Unibox (Unified Reply Inbox — read & reply in-app)** | Yes | **Missing** | **P1 (Must-Have)** |
| **A/B Testing UI + Per-Variant Analytics** | Yes | Backend only (no UI) | **P1 (Must-Have)** |
| **Lead Editing & CRM Pipeline Statuses** (Interested, Meeting Booked, Won, Lost) | Yes | **Missing** | **P1 (Must-Have)** |
| **Built-in DNS Checker** (SPF, DKIM, DMARC, MX verification per inbox) | Yes | **Missing** | **P1 (Must-Have)** |
| **Real 1-Click Google & Microsoft OAuth2 Connect** | Yes | Manual refresh token only | **P1 (Must-Have)** |
| **Email Verification Integration** (ZeroBounce / MillionVerifier / SMTP MX check) | Yes | Manual status field only | **P1 (Must-Have)** |
| **Webhooks & Zapier/CRM Sync** (on reply, bounce, unsub, campaign done) | Yes | **Missing** | **P2** |
| **Peer-to-Peer Warmup Network** | Yes | Gradual cap ramp only | **P2** |
| **Multi-Workspace / Client Sub-Accounts & Team Roles** | Yes | Single workspace/admin | **P2** |
| **Subsequences** (auto-branch on reply sentiment or link click) | Yes | **Missing** | **P2** |
| **Custom Tracking Domain** (optional open/click tracking) | Yes | Intentionally omitted (plain-text deliverability focus) | **Optional** |
| **Bulk Inbox CSV Import** (connect 20–50 SMTP accounts at once) | Yes | One-by-one modal | **P2** |

---

## 5. Prioritized Engineering Roadmap

### Phase 0 — Immediate Production Stability (1–2 Days)
1. **Server config**: Set `OUTBOUND_SENDING_ENABLED=true`, clear `SEND_ALLOWLIST=`, set `TRUST_PROXY_HEADERS=1`, restart services, and reactivate `mukamranatt@gmail.com`.
2. **Fix `BUG-01`**: Do not increment `inbox.consecutive_errors` on `RECIPIENT_NOT_ALLOWED` policy errors.
3. **Fix `BUG-02`**: Only fire `campaign_stuck` when sending is enabled, at least one assigned inbox is active, and the campaign is inside its sending window.
4. **Fix `BUG-04`**: Add a **"Retry paused leads"** button in Campaigns/Analytics so leads paused during transient config issues can be resumed without SQL edits.

### Phase 1 — Core Instantly.ai Replacement Features (2–3 Weeks)
1. **Unibox (Unified Inbox)**: Store incoming replies in a new `inbox_messages` table during `reply-worker.js` polling, display threaded conversations in a dedicated **Unibox** tab, allow replying directly from OutreachFlow, and tag leads (`Interested`, `Meeting Booked`, `Not Interested`, `Out of Office`).
2. **A/B Testing UI**: Expose `variants_json` in Step 2 of `CampaignWizardModal` (`Variant A`, `Variant B`, weight/toggle) and show per-variant reply rates in `CampaignAnalyticsModal`.
3. **DNS Health Checker**: Run live DNS lookups (`dns.resolveTxt` / `dns.resolveMx`) for each connected inbox domain to display green/amber/red badges for **SPF**, **DKIM**, **DMARC**, and **MX** directly on the Inbox card.
4. **Lead Editor & Verification API**: Add `PATCH /api/leads`, inline edit drawer, and pluggable email verification (MX/syntax built-in + optional MillionVerifier/ZeroBounce API key).
5. **1-Click Google & Microsoft 365 OAuth2**: Add full OAuth authorize/callback routes so non-technical users never copy refresh tokens.

### Phase 2 — Scale & Agency Readiness (3–4 Weeks)
1. **Query Optimization (`BUG-03`)**: Replace `loadTables()` full-table reads in `scheduler.js` and `health-monitor.js` with indexed, batched Prisma queries (supports 100k+ leads cleanly on a small VPS).
2. **Outbound Webhooks**: Fire signed JSON webhooks on `reply.received`, `lead.bounced`, `lead.unsubscribed`, and `campaign.completed` for HubSpot / Pipedrive / Slack / Make / Zapier.
3. **Multi-Workspace & Team Roles**: Add `workspace_id` scoping to tables so agencies can manage separate clients in isolated workspaces.
4. **Bulk Inbox Onboarding**: CSV upload for connecting 10–50 SMTP/IMAP mailboxes in one step.

---

## 6. Server Operations Runbook (Enabling Live Sending Safely)

Run these commands on your Ubuntu server (`kamran@kamran`) to enable outbound sending and remove the `SEND_ALLOWLIST` restriction:

```bash
# 1. Inspect current sending flags (does NOT print passwords)
sudo grep -E '^(OUTBOUND_SENDING_ENABLED|SEND_ALLOWLIST|TRUST_PROXY_HEADERS)=' /etc/outreachflow/outreachflow.env

# 2. Enable outbound sending, clear SEND_ALLOWLIST, and trust Nginx X-Real-IP
sudo sed -i 's|^OUTBOUND_SENDING_ENABLED=.*|OUTBOUND_SENDING_ENABLED=true|' /etc/outreachflow/outreachflow.env
sudo sed -i 's|^SEND_ALLOWLIST=.*|SEND_ALLOWLIST=|' /etc/outreachflow/outreachflow.env
grep -q '^TRUST_PROXY_HEADERS=' /etc/outreachflow/outreachflow.env \
  && sudo sed -i 's|^TRUST_PROXY_HEADERS=.*|TRUST_PROXY_HEADERS=1|' /etc/outreachflow/outreachflow.env \
  || echo 'TRUST_PROXY_HEADERS=1' | sudo tee -a /etc/outreachflow/outreachflow.env >/dev/null

# 3. Verify updated flags
sudo grep -E '^(OUTBOUND_SENDING_ENABLED|SEND_ALLOWLIST|TRUST_PROXY_HEADERS)=' /etc/outreachflow/outreachflow.env

# 4. Restart web and worker services
sudo systemctl restart outreachflow-web.service outreachflow-worker.service
sudo systemctl status outreachflow-web.service outreachflow-worker.service --no-pager -n 15
```

**After restarting on the server:**
1. Open **Inboxes** in the dashboard → click **Activate** on `mukamranatt@gmail.com` (this resets `consecutive_errors = 0` and clears the auto-pause reason).
2. Check **Notifications** → both `Mailbox auto-paused` and `Campaign may be stuck` will auto-resolve on the next worker tick once sending resumes.
3. *(Optional, if your 6 leads in `Roofing Outreach` hit `error_count >= 3` and became `paused`)*: Reset paused leads for `Roofing Outreach` via PostgreSQL:
   ```bash
   sudo -u outreachflow sh -c 'set -a && . /etc/outreachflow/outreachflow.env && set +a && psql "$DATABASE_URL" -c "UPDATE campaign_leads SET status = '\''pending'\'', error_count = 0, last_error = '\'''\'' WHERE status = '\''paused'\'' AND last_error LIKE '\''%SEND_ALLOWLIST%'\'';"'
   ```
