# OutreachFlow audit

Single-operator Google Sheets app. Status is updated as hardening lands.

Legend: OPEN = still to fix in this pass. FIXED = done. WON'T FIX = out of scope for this product.

## Broken or half-built flows

| Item | Status |
|---|---|
| No login; the workspace is public | FIXED (step 1) |
| Worker key typed into the page and sent as `x-cron-secret` | FIXED (step 1) |
| `/api/workers/status` is public | FIXED (step 1) |
| `CRON_SECRET` unset allows every cron call | FIXED (step 2) |
| Open and click tracking | WON'T FIX |
| Microsoft OAuth and Google connect-button flow | WON'T FIX (Gmail stays paste-a-refresh-token) |
| No campaign Stop (only pause/resume) | FIXED (step 5) |
| Delete campaign leaves `send_log` rows | FIXED (step 5) |
| No per-hour mailbox cap | FIXED (step 4) |
| No spam-rate auto-pause | WON'T FIX (bounce-rate pause stays) |
| Follow-up delay is days only | FIXED (step 4, hours added) |
| Preview lead picker capped at 50 | FIXED (step 6) |
| Lead row has no outreach status | FIXED (step 5, derived, not a new sheet column) |
| CSV import is synchronous and has no error report | FIXED (step 6, report + dedupe; still synchronous) |
| BullMQ / Redis queue | WON'T FIX (existing worker process stays) |
| Postgres | WON'T FIX |

## Backend gaps

| Item | Status |
|---|---|
| No Zod, no shared error shape, no startup env check, no `.env.example` | FIXED (steps 2–3) |
| Plain JavaScript, not TypeScript | WON'T FIX |
| `/api/leads` is GET-only; writes go through `/api/sheets/sync` | WON'T FIX (sync route is validated) |
| No rate limit | FIXED for login (step 1). Other routes stay unlimited for the single operator |
| Launch does not preflight template variables | FIXED (step 5) |
| Every bounce is terminal | FIXED (step 4, soft vs hard) |
| Timeouts pause the lead with no Sent-folder check | FIXED (step 4) |
| Follow-up can send before the reply poller has run | FIXED (step 4) |

## Data leakage and security

| Item | Status |
|---|---|
| No `userId` / workspace; one spreadsheet | WON'T FIX (single operator). Session auth is the gate |
| Unauthenticated writes to campaigns, inboxes, leads, suppression | FIXED (step 1) |
| No CSRF check | FIXED (step 1, SameSite + Origin) |
| Dev encryption key file `.runtime/credentials.key` | FIXED (step 2) |
| Unsubscribe secret falls back to other secrets or a hardcoded string | FIXED (step 2) |
| Unsubscribe HTML interpolates the email | FIXED (step 2) |
| Inbox secrets returned to the client | Already redacted on GET. Stays that way |

## Scheduling and sending reliability

| Item | Status |
|---|---|
| Scheduler is a full-sheet scan, not a job queue | WON'T FIX |
| One file lock; crash leaves the lock until a human deletes it | FIXED (step 4, stale lock) |
| Idempotency is a delivery-claim file, not a database unique key | WON'T FIX (claim file stays). Enrollment uniqueness added in the repository |
| Inbox daily counters reset at UTC midnight | FIXED (step 4, inbox timezone) |
| Successful send flushes log and state together | FIXED (step 4, log first) |
| Two hosts that do not share `WORKER_STATE_DIR` can double-send | WON'T FIX. Deploy notes require one shared directory |

## Data model

| Item | Status |
|---|---|
| Sheets have no SQL indexes, foreign keys, or transactions | WON'T FIX |
| No unique `(campaign_id, lead_id)` | FIXED (step 5, repository guard) |
| `scheduled_emails` table | WON'T FIX (`campaign_leads.next_send_at` stays) |

## Frontend

| Item | Status |
|---|---|
| No server-side pagination | WON'T FIX. Client page size added |
| Forms are not react-hook-form + Zod | WON'T FIX. API inputs are Zod |
| No date filter on stats | FIXED (step 6) |
| No SPF/DKIM/DMARC check UI | WON'T FIX (README text stays) |
| Empty states missing on some lists | FIXED (step 6) |
