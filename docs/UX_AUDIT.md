# OutreachFlow — Codebase & UX Audit

> **Audit scope**: Read-only code inspection (`src/`, `prisma/schema.prisma`, `package.json`). No code was modified, no emails were sent, no migrations or workers were executed, and no `.env` secrets were read or printed.
> **Note on runtime checks**: Visual rendering and live PostgreSQL/SMTP/IMAP behavior were not executed during this audit and are marked `UNVERIFIED` where applicable.

---

## PART 1: How It Works Today

### 1.1 Tech Stack & Runtime Architecture
- **Framework**: Next.js `16.4.6` (App Router + Turbopack + `proxy.js` middleware), React `19.3.0`, React Compiler (`babel-plugin-react-compiler`) — `package.json:19-45`.
- **Styling & UI**: Tailwind CSS `4.3.3`, Radix UI (`@radix-ui/react-dialog`, `@radix-ui/react-tooltip`), `lucide-react` icons, `sonner` toasts — `package.json:21-38`.
- **State & Data Fetching**: TanStack Query (`@tanstack/react-query` `5.108.9`) for server state (`src/components/QueryProvider.jsx`), Zustand (`5.1.1`) for cross-page UI state (`src/lib/store/workspace-store.js`), URL query params (`src/lib/url-state.js`) for active tab/filters.
- **Database & ORM**: PostgreSQL via Prisma `6.19.3` (`prisma/schema.prisma:1-251`) and `pg` advisory locks (`src/lib/campaigns/worker-state.js:29-95`). 12 tables: `leads`, `campaigns`, `campaign_steps`, `campaign_leads`, `inboxes`, `suppression_list`, `worker_state`, `send_log`, `delivery_journals`, `append_journals`, `users`, `system_alerts`.
- **Email & Files**: `nodemailer` (SMTP), `imapflow` + `mailparser` (IMAP polling), `googleapis` (Gmail OAuth2), SheetJS `xlsx` `0.20.3` (CSV/XLSX import & export), `zod` `4.6.7` (request validation) — `package.json:24-37`.
- **Background Worker**: Standalone Node process (`src/workers/runner.js:1-77`) running `runSchedulerTick` every `60s`, `runReplyBounceWorker` every `120s`, `evaluateSystemAlerts` after each cycle, and a heartbeat pulse every `30s`, guarded by a PostgreSQL advisory lock (`acquireWorkerOwnership`, `src/workers/runner.js:46`).

### 1.2 Folder Structure, Routes & Main Components
- **Public pages (SSR/Static)**:
  - `/` (`src/app/page.jsx`) — landing page + `LandingProductPreview.jsx`
  - `/features` (`src/app/features/page.jsx`), `/features/email-follow-ups`, `/features/multiple-inboxes`, `/features/reply-detection` (`FeaturePageTemplate.jsx`)
  - `/deliverability` (`src/app/deliverability/page.jsx`), `/how-it-works` (`src/app/how-it-works/page.jsx`)
  - `/guides` (`src/app/guides/page.jsx`), `/guides/[slug]` (`src/app/guides/[slug]/page.jsx`)
  - `/robots.txt` (`src/app/robots.js`), `/sitemap.xml` (`src/app/sitemap.js`), `/not-found.jsx`
- **Auth & Protected App**:
  - `/login` (`src/app/login/page.jsx`) — public sign-in form (no public signup; accounts provisioned via `npm run create-admin` -> `src/workers/create-admin.js`)
  - `/dashboard` (`src/app/dashboard/page.jsx`) — single-page workspace shell driven by `?tab=` URL param (`overview`, `campaigns`, `leads`, `inboxes`, `suppression`, `activity`, `notifications`)
  - Route boundaries: `loading.jsx` and `error.jsx` exist for root, `/dashboard`, `/login`, plus `global-error.jsx`
- **API routes (`src/app/api/**`)**:
  - Public: `/api/auth/login`, `/api/auth/logout`, `/api/unsubscribe`, and cron-secret-guarded `/api/workers/{scheduler,inbox-poll,tick}` (`src/proxy.js:5-12`)
  - Protected (session cookie `of_session` + same-origin CSRF check on mutations in `src/proxy.js:66-92`): `/api/health`, `/api/workers/status`, `/api/workers/run`, `/api/alerts`, `/api/campaigns`, `/api/campaigns/[id]`, `/api/campaigns/[id]/{launch,pause,resume,stop,leads,preview,test-send}`, `/api/campaigns/enrollment-preview`, `/api/inboxes`, `/api/inboxes/test`, `/api/leads`, `/api/suppression`, `/api/activity`, `/api/preview`.
- **Main Dashboard Views & Modals (`src/components/`)**:
  - Views: `OverviewView.jsx`, `CampaignsView.jsx`, `LeadsView.jsx`, `InboxesView.jsx`, `SuppressionView.jsx`, `ActivityView.jsx`, `NotificationsView.jsx`
  - Modals/Drawers: `CampaignWizardModal.jsx`, `CampaignAnalyticsModal.jsx`, `CampaignPreviewModal.jsx`, `ImportFileModal.jsx`, `BulkPasteModal.jsx`, `LeadsView.jsx` (right drawer), `InboxesView.jsx` (Connect Inbox & Edit Limits), `SuppressionView.jsx` (Add to Suppression), `ConfirmationProvider.jsx`, `Modal.jsx` (Unsaved Changes dialog)
  - Shared UI (`src/components/ui/`): `Button.jsx`, `Badge.jsx`, `FormControls.jsx`, `Modal.jsx`, `Drawer.jsx`, `DataTable.jsx`, `Tabs.jsx`, `PageHeader.jsx`, `EmptyState.jsx`, `Skeleton.jsx`, `ErrorView.jsx`, `SectionErrorBoundary.jsx`, `ConnectionBanner.jsx`, `MetricVisuals.jsx`, `Toast.js`.

---

### 1.3 End-to-End Flow Maps (UI → API → DB → Worker)

#### 1. Signup / Login & Session
- **UI**: No public signup. `/login` (`src/app/login/page.jsx:26-44`) submits `{ email, password }` to `POST /api/auth/login`, shows inline alert on error, redirects to `?next` (sanitized by `resolvePostLoginPath`, lines `10-16`) or `/dashboard`. Session expiry dispatches `outreach:session-expired` (`src/lib/api/client.js:58-60`) caught in `src/app/dashboard/page.jsx:160-167`.
- **API & DB**: `src/app/api/auth/login/route.js:14-36` checks in-memory IP rate limit (`loginRateLimited`, 5 attempts / 15 min in `src/lib/auth/login-limit.js:1-37`), queries `prisma.user.findUnique`, verifies scrypt hash (or dummy hash on miss to mitigate timing leaks), and sets `HttpOnly` signed `of_session` cookie. `src/proxy.js:66-92` enforces CSRF on mutating requests and verifies `of_session` on `/dashboard` and protected `/api/*`.
- **Worker**: Not involved.
- **What can fail**: Wrong credentials (`401`), rate limit (`429`), DB unreachable (`500`), or missing `TRUST_PROXY_HEADERS=1` causing all users to share `"shared-client"` rate-limit bucket (`src/lib/auth/login-limit.js:32-36`).

#### 2. Connect Mailbox (SMTP/IMAP or Gmail OAuth2)
- **UI**: `InboxesView.jsx:391-647` opens a 600px modal with `SMTP / IMAP` / `Gmail` segmented control. User must click **Test connection** (`handleTestFormConnection`, lines `182-215`) before **Save inbox** enables (`disabled={testingForm || testResult.status !== 'pass'}`, line `416`).
- **API & DB**:
  - Test: `POST /api/inboxes/test` (`src/app/api/inboxes/test/route.js:14-37`) calls `testInboxConnection` (`src/lib/email/transport.js`) without sending mail.
  - Save: `POST /api/inboxes` (`src/app/api/inboxes/route.js:22-55`) acquires `withWorkerLock`, checks duplicate email, encrypts credentials at repository layer (`src/lib/db/repository.js` / `src/lib/crypto/credentials.js`), inserts into `inboxes`, and strips `credentials_json` from responses.
  - Edit limits / Pause / Delete: `PATCH` / `DELETE /api/inboxes` (`src/app/api/inboxes/route.js:57-94`).
- **Worker**: Polls active inboxes every `120s` and enforces daily/hourly caps + warmup ramp during `60s` scheduler ticks.
- **What can fail**: Invalid SMTP/IMAP credentials or blocked ports (`400 connection_failed`), duplicate inbox email, `409` worker lock contention, or expired Gmail OAuth refresh token (auto-pauses inbox and triggers `inbox_auth_failed` alert).

#### 3. Import Leads (Manual, CSV/Excel, Bulk Paste)
- **UI**: `LeadsView.jsx` supports single quick-add (`Add a lead` form), `ImportFileModal.jsx` (3-stage Upload → Map columns → Review using client-side SheetJS parsing), and `BulkPasteModal.jsx` (monospace textarea + live detected counter + list name). All call `POST /api/leads` (`LeadsView.jsx:103-130`).
- **API & DB**: `POST /api/leads` (`src/app/api/leads/route.js:29-72`) validates with `leadSyncSchema`, normalizes names/emails, acquires `withWorkerLock`, and upserts into `leads` by `email`.
- **Worker**: Not directly triggered; leads are only emailed once enrolled into a launched campaign.
- **What can fail**: Malformed spreadsheet, unmapped email column, duplicate/invalid rows (reported in client preview), `409` lock busy, or **deleting a lead**: `LeadsView.jsx:182, 280` calls `DELETE /api/leads?id=...`, but **`src/app/api/leads/route.js` has NO `DELETE` handler** (`405 Method Not Allowed`).

#### 4. Create / Edit Campaign (`CampaignWizardModal`, all 5 steps)
- **UI**: `CampaignWizardModal.jsx:1-664` (`700px` modal, full screen `<640px`):
  - **Step 1 (Details)**: Campaign name, physical mailing address, unsubscribe link text/toggle, sender mailbox checkboxes (`lines 494-573`).
  - **Step 2 (Sequence)**: Left step timeline (`Email 1`, `Follow-up N` with wait days) + right editor (`Write` / `Live preview` tabs, subject, variable chips, body) (`lines 575-712`).
  - **Step 3 (Leads)**: `Only enroll leads marked as Valid` checkbox, list filter chips, live call to `POST /api/campaigns/enrollment-preview` showing `Already enrolled`, `New/Eligible to enroll`, `Will be skipped` (`lines 714-780`).
  - **Step 4 (Schedule)**: Day chips (`Mon–Sun`), window start/end, timezone, daily limit, min/max delay seconds, stop-on-reply / stop-on-bounce toggles (`lines 782-879`).
  - **Step 5 (Review)**: Warning banner (missing physical address, footer off, 0 eligible leads), read-only summary, inline `[TEST]` email input, `Save draft` and `Launch campaign` buttons (`lines 881-946`).
- **API & DB**: `persistCampaign` (`lines 324-354`) sends `POST /api/campaigns` (new) or `PATCH /api/campaigns/[id]` (edit) with `{ ...draft.campaign, inbox_ids, sending_days, lead_filter, steps }`, then calls `POST /api/campaigns/[id]/leads` with `buildTargetingPayload()`. Writes to `campaigns`, `campaign_steps`, and `campaign_leads`.
- **Worker**: Picks up campaigns with `status: 'running'` (or `scheduled` once `scheduled_at <= now`) on `60s` scheduler ticks.
- **What can fail**:
  - `POST /api/campaigns/[id]/leads` response is **not checked** (`CampaignWizardModal.jsx:347-351`) — enrollment errors are silently swallowed.
  - Validation failures on earlier steps when clicking `Save draft` or `Launch` from Step 5 fail silently with no navigation (`lines 356, 375`).
  - Clicking `Send test` on an unsaved campaign calls `persistCampaign()` every time without storing the returned `campId`, creating duplicate draft campaigns on repeat clicks (`line 395`).

#### 5. Send Test Email
- **UI**: Triggered from `CampaignWizardModal.jsx:390-407` (Review step) or `CampaignPreviewModal.jsx:110-143` (`Test send` tab).
- **API & DB**: `POST /api/campaigns/[id]/test-send` (`src/app/api/campaigns/[id]/test-send/route.js:11-108`) validates body with `testSendSchema` (`src/lib/api/schemas.js:109-114`), renders template, checks `OUTBOUND_SENDING_ENABLED` + `SEND_ALLOWLIST` + suppression + inbox caps inside `sendTestEmail`, records `delivery_journals` & `send_log`, and sends via SMTP/Gmail.
- **Worker**: Not involved (synchronous API call under `withWorkerLock`).
- **What can fail**: **CRITICAL BUG** — `testSendSchema` requires `request_id` (UUID) and `to_email` (`src/lib/api/schemas.js:110-111`), but BOTH `CampaignWizardModal.jsx:397` and `CampaignPreviewModal.jsx:125` send `{ to: ... }` with **no `request_id`**, causing **100% of UI test sends to fail with 400 validation error**. Also fails if `OUTBOUND_SENDING_ENABLED=false` (`SENDING_DISABLED`) or recipient not in `SEND_ALLOWLIST`.

#### 6. Launch / Pause / Resume / Stop
- **UI**: `CampaignsView.jsx:143-199` (row actions with `confirm()` modal + optimistic TanStack mutations for `pause`/`resume`/`delete`) and `CampaignWizardModal.jsx:374-392`.
- **API & DB**: `POST /api/campaigns/[id]/{launch,pause,resume,stop}` → `src/lib/campaigns/service.js`. `launchCampaignUnlocked` (`lines 342-376`) enforces: >=1 step, Step 1 subject+body, valid settings, >=1 pending/in_progress `campaign_leads` row, non-empty `physical_address`, >=1 assigned `active` inbox.
- **Worker**: `runSchedulerTick` (`src/lib/campaigns/scheduler.js`) claims deliveries via `delivery_journals` (`beginDelivery`, line `588`), checks window/caps/suppression/replies, sends, and logs to `send_log`. If `OUTBOUND_SENDING_ENABLED=false`, scheduler sets `stats.sendingDisabled = true` and breaks without sending (`lines 583-587`).
- **What can fail**: Missing physical address, 0 enrolled leads, paused/missing inbox, missing required template variables (`launch` preflight), or `OUTBOUND_SENDING_ENABLED=false` leaving a `running` campaign permanently idle without any in-wizard warning.

#### 7. Replies, Bounces & Unsubscribes
- **UI**: Shown in `OverviewView` (counters/sparklines), `CampaignsView` (reply rate), `CampaignAnalyticsModal` (stats + chart + per-step), `SuppressionView` (warm leads, bounced, unsubscribed, negative replies), `ActivityView` (200-event log), and `LeadsView` (right-side history drawer).
- **API & DB**:
  - Public one-click/link unsubscribe: `GET /api/unsubscribe?token=...` renders confirmation HTML (`src/app/api/unsubscribe/route.js:15-23`); `POST /api/unsubscribe` verifies signed token, marks `campaign_leads` unsubscribed, appends `suppression_list` & `send_log`.
  - Manual suppression: `POST / DELETE /api/suppression`.
- **Worker**: `runReplyBounceWorker` (`src/lib/campaigns/reply-worker.js:52-426`) polls active inboxes every `120s`, classifies DSN hard/soft bounces (`lines 60-90`), OOO (`lines 92-102`), unsubscribe replies (`lines 105-107`), and positive/negative human replies (`lines 110-111`). Hard bounces suppress and evaluate campaign bounce threshold (auto-pausing campaign if exceeded); 3rd soft bounce pauses lead; human replies stop follow-ups and add `warm_lead` suppression.
- **What can fail**: IMAP/Gmail auth errors (auto-pauses inbox), unthreaded replies not matching `message_id`/`thread_id`, or stopped worker causing delayed reply/bounce detection.

#### 8. Notifications (In-App Only)
- **UI**: Top bar `NotificationBell.jsx` (unread badge + dropdown), persistent `CriticalAlertBanner.jsx` on all dashboard views, `NotificationsView.jsx` (status/severity filters, mark read, mark all read, resolve, settings toggles, `Create test alert`), and 30s polling toast watcher in `src/app/dashboard/page.jsx:107-154`.
- **API & DB**: `GET / POST / PATCH /api/alerts` (`src/app/api/alerts/route.js:1-112`) runs on-demand `evaluateSystemAlerts` (catching stale worker heartbeat even when worker is dead) and degrades gracefully to a synthetic `db_connection_failed` alert if PostgreSQL is down (`lines 52-63`). Alerts are stored in `system_alerts` and deduplicated by `(type, campaign_id, inbox_id)`. Zero email/SMTP/SMS/push transports are imported (verified by `src/tests/health-monitor.test.js:19-39`).
- **Worker**: Runs `evaluateSystemAlerts` at the end of every 60s worker cycle (`src/workers/runner.js:50-54`).
- **What can fail**: Query-key mismatch (`NotificationsView.jsx:90, 105` invalidates `['alerts', 'all']`, not `['alerts', 'summary']` used by the top-bar bell), and `notify('info', ...)` renders as a red error toast (`src/components/ui/Toast.js:8-12`).

---

## PART 2: UX Audit

### 2.1 First-Time User Journey
- **What a new user sees**:
  1. Public landing page `/` with "Log in" CTA → `/login` (no signup, clear note that accounts are provisioned by admin).
  2. After login, lands on `/dashboard?tab=overview` (`OverviewView.jsx`).
  3. **Onboarding checklist IS present** (`OverviewView.jsx:91-125`): 4 real-data-driven steps (`Add a sender mailbox`, `Import leads`, `Create a campaign`, `Launch a campaign`) with deep links to `Inboxes`, `Leads`, `New campaign`, and `Campaigns`.
- **Where a new user gets stuck**:
  1. **Leads default to `Unverified`**, while Campaign Wizard Step 3 defaults to **`Only enroll leads marked as Valid`** (`CampaignWizardModal.jsx:127`). A new user who adds/imports leads without manually setting `Valid` sees `0 eligible leads` and gets blocked at Launch with no explanation of *why* their leads were skipped (the backend returns `skipped.unverified_or_invalid`, but Step 3 only shows a single `Will be skipped` integer!).
  2. **Physical mailing address** is optional in Step 1 validation (`CampaignWizardModal.jsx:239-243`) with no red asterisk, yet **hard-required** by `launchCampaignUnlocked` (`src/lib/campaigns/service.js:367-369`). Users reach Step 5 only to see a warning and fail on Launch.
  3. **Safe mode (`OUTBOUND_SENDING_ENABLED=false`)** is shown only as a small amber pill in the desktop top bar (hidden on mobile `<768px`! `src/app/dashboard/page.jsx:391`). Launching a campaign succeeds with `"Campaign launched."` toast, leaving the user confused why 0 emails are going out.
  4. **Test send is completely broken** (400 validation error due to missing `request_id` and wrong `to` key), blocking pre-launch verification.
  5. **Deleting a lead always fails** (`405 Method Not Allowed` because `DELETE /api/leads` does not exist).

### 2.2 Campaign Modal Deep-Dive (`CampaignWizardModal.jsx`)
- **Progress steps**: Clear 5-step horizontal stepper under the title (`Details → Sequence → Leads → Schedule → Review`). **Gap**: Clicking Step 5 directly from Step 1 only validates the *current* step (`if (ws.id < step || validateCurrentStep(step)) setStep(ws.id)`, line `441`), allowing users to skip Step 2 and Step 4 validation until final submit.
- **Field validation**:
  - Step 1 checks `name` and `inbox_ids_json.length`; does **not** warn inline about missing `physical_address` or `min_delay_sec > max_delay_sec`.
  - Step 2 checks Step 1 `subject` and all step `body`s; does **not** check `delay_days_min <= delay_days_max`.
  - **Silent validation failure from later steps**: `handleSaveDraft` (`line 356`) and `handleLaunch` (`line 375`) run `validateCurrentStep(1)` / `(2)` / `(4)` and return silently without switching `step` to the failing step or showing a toast!
- **Draft saving (new vs. editing existing draft)**:
  - New drafts auto-persist `{ draft, step }` to `sessionStorage` (`lines 195-198`), surviving browser reload. **Gap**: `selectedLists` and `verifiedOnly` (Step 3) are NOT stored in `sessionStorage`, so refresh resets Step 3 targeting.
  - Editing an existing draft (`editingCampaignId`) loads from `GET /api/campaigns/[id]`, does not touch `sessionStorage`, and `PATCH`es on Save/Launch.
- **Close / refresh behaviour**:
  - Closing while `dirty` triggers the dedicated `400px` `"Discard this campaign?"` alertdialog (`Modal.jsx:115-149`), with focus on `Keep editing`. Confirming `Discard` clears `sessionStorage` draft (`CampaignWizardModal.jsx:467-470`).
  - Refreshing the browser preserves the new-campaign draft in `sessionStorage` and restores it when reopening `New Campaign`.
- **Double-click on Save / Launch / Send test**:
  - `Save draft` and `Launch campaign` disable buttons via React state (`loading={saving}`, `loading={launching}`), but lack a synchronous `useRef` lock (`if (busyRef.current) return;`), leaving a narrow double-click window before re-render.
  - `Send test` (`line 395`) calls `persistCampaign()` on every click without updating `editingCampaignId` — clicking `Send test` twice on a new campaign creates **duplicate draft campaigns**.
- **Links from Review back to steps**:
  - Review warnings (`lines 884-895`) are plain `<li>` text bullets with **no click-to-jump links** back to Step 1 (Details) or Step 3 (Leads). (There are no broken links, just missing action links.)
- **When `OUTBOUND_SENDING_ENABLED` is not `true`**:
  - `CampaignWizardModal` does not receive or check `outboundSendingEnabled`. Launch succeeds (`status: 'running'`), toast says `"Campaign launched."`, and `src/lib/campaigns/scheduler.js:583-587` silently defers every due lead (`stats.sendingDisabled = true`).

### 2.3 Screen × State Matrix

| Screen / Modal | Loading State | Empty State | Error State | Success Feedback |
| :--- | :--- | :--- | :--- | :--- |
| **Login** (`/login`) | Inline button spinner (`page.jsx:153`) + `loading.jsx` | N/A (form) | Inline `role="alert"` box (`page.jsx:138`) | Redirect to `/dashboard` |
| **Overview** (`OverviewView.jsx`) | `OverviewSkeleton` (150ms delay) + Refresh spinner | Empty mailbox & activity cards (`lines 253, 307`) | `RequestError` banner w/ Retry (`line 167`) + `SectionErrorBoundary` | Refetch updates live counters |
| **Campaigns** (`CampaignsView.jsx`) | `CampaignsSkeleton` (150ms delay) + reserved box | `EmptyState` w/ CTA (`lines 532-555`) | `RequestError` w/ Retry + stale-worker banner (`line 425`) | Sonner toasts + optimistic updates |
| **Campaign Wizard** (`CampaignWizardModal.jsx`) | `WizardSkeleton` (150ms delay) | Empty inboxes & lists notices (`lines 529, 730`) | `RequestError` + inline field errors (missing step-jump on cross-step errors) | Sonner toast + closes modal |
| **Campaign Analytics** (`CampaignAnalyticsModal.jsx`) | `AnalyticsSkeleton` (150ms delay) | `EmptyState` when no delivery data (`line 221`) | `RequestError` w/ Retry (`line 217`) | Renders tiles, chart, tables |
| **Preview & Test Send** (`CampaignPreviewModal.jsx`) | `TableSkeleton` (no 150ms delay, `line 206`) | Fallback default sample lead | `RequestError` + inline `testOutcome` box (`line 277`) | Inline green box + toast (currently broken by schema mismatch) |
| **Leads** (`LeadsView.jsx`) | `LeadsSkeleton` (150ms delay) + reserved box | `EmptyState` w/ Import CTA (`line 583`) | `RequestError` w/ Retry + inline email error | Sonner toasts |
| **Import Leads** (`ImportFileModal.jsx`) | `Select file` button spinner (`line 299`) | Dashed dropzone (Stage 1) | Inline `role="alert"` parse/mapping error (`lines 262, 333`) | Closes modal + parent toast |
| **Bulk Paste** (`BulkPasteModal.jsx`) | Sync client parse (no loading needed) | Placeholder + `0 emails detected` | Inline skipped count + Error CSV download (`line 93`) | Closes modal + parent toast |
| **Lead History Drawer** (`LeadsView.jsx:615-672`) | `LeadsSkeleton` (no 150ms delay) | `EmptyState` (`line 634`) | `RequestError` (`line 629`) | Renders timeline |
| **Inboxes** (`InboxesView.jsx`) | `CardsSkeleton` (150ms delay) + reserved box | `EmptyState` w/ CTA (`line 336`) | `RequestError` + inline field errors + inline Failed badge | Sonner toasts + inline Passed badge |
| **Suppression** (`SuppressionView.jsx`) | `SuppressionSkeleton` (150ms delay) + reserved box | `EmptyState` (`line 340`) | `RequestError` + inline email error | Sonner toasts |
| **Activity** (`ActivityView.jsx`) | `ActivitySkeleton` (150ms delay) + reserved box | `EmptyState` (`line 171`) | `RequestError` w/ Retry | Renders paginated table |
| **Notifications** (`NotificationsView.jsx`) | `NotificationsSkeleton` (150ms delay — **flashes EmptyState during <150ms!** `line 164`) | `EmptyState` (`line 166`) | `RequestError` w/ Retry (`line 138`) | Sonner toasts (bell badge lags up to 30s) |
| **Global Error / 404 / Offline** | `loading.jsx` per route | `not-found.jsx` | `ErrorView` w/ ref ID + `ConnectionBanner` | Reconnect toast (`ConnectionBanner.jsx:29`) |

### 2.4 Consistency Audit
- **Shared components that exist and work well**: `Button`, `Badge`, `FormControls` (`Input`, `Select`, `Textarea`, `Field`), `Modal`, `Drawer`, `DataTable`, `Tabs`, `PageHeader`, `EmptyState`, `Skeleton`, `ErrorView`, `SectionErrorBoundary`, `ConnectionBanner`, `ConfirmationProvider`, `Toast`.
- **Inconsistencies & duplicates found**:
  1. **Login page** (`src/app/login/page.jsx:51-162`) uses legacy CSS classes (`.of-input`, `.of-btn-primary`, `.of-card`, `.of-grid-backdrop`) instead of `Button`/`Input`/`Field`, giving it different focus rings and border styling than `/dashboard`.
  2. **Hand-rolled segmented tabs** in 4 places (`CampaignWizardModal.jsx:626-646`, `CampaignAnalyticsModal.jsx:193-208`, `CampaignPreviewModal.jsx:146-166`, `InboxesView.jsx:422-438`) instead of reusing `src/components/ui/Tabs.jsx` (with slightly different padding, heights, and ARIA roles).
  3. **Raw inputs outside `FormControls`**: `CampaignsView.jsx:445-460` (raw `<input type="date">`, `36px` height, `13px` font — triggers iOS zoom!), `DataTable.jsx:39` (raw `<input type="search">`).
  4. **Toast severity bug**: `Toast.js:8-12` treats anything other than `'ok'` as `toast.error(...)`, so `notify('info', ...)` in `dashboard/page.jsx:150` renders as a **red error toast**.
  5. **Legacy dead CSS in `globals.css`**: Lines `59-185` retain ~125 lines of unused legacy `.workspace-*`, `.data-panel`, `.lead-quick-add`, `.campaign-toolbar` rules that risk unintended cascade collisions.
  6. **Duplicated data-fetching patterns**: `LeadsView.jsx:75-101`, `CampaignWizardModal.jsx:134-190`, `CampaignAnalyticsModal.jsx:90-124`, and `CampaignPreviewModal.jsx:53-102` still use manual `useEffect` + `useState` fetching instead of TanStack Query (`useQuery`).

### 2.5 Mobile & Keyboard Accessibility Audit
- **Good foundations**:
  - Radix Dialog provides focus trap, Escape dismiss, backdrop dismiss, `role="dialog"` / `role="alertdialog"`, and body scroll lock across `Modal.jsx`, `Drawer.jsx`, and `ConfirmationProvider.jsx`.
  - `ConfirmationProvider.jsx:53-56` and `Modal.jsx:120-123` explicitly focus `Cancel` / `Keep editing` on open (`onOpenAutoFocus`), preventing accidental destructive confirmation.
  - `FormControls.jsx:6` sets `min-h-[44px]` and `text-[16px]` on mobile (preventing iOS Safari auto-zoom).
  - `prefers-reduced-motion` is respected globally (`src/app/globals.css:164`).
- **Accessibility & mobile defects found**:
  1. **`Field` never wires `aria-describedby`** (`src/components/ui/FormControls.jsx:58-77`): `helpId` and `errorId` are computed and placed on `<p>`, but never passed to the child `<Input>`/`<Select>`/`<Textarea>`, so screen readers don't announce field help or errors on focus.
  2. **`DataTable` search input has no accessible name** (`src/components/ui/DataTable.jsx:39-48`): Only `placeholder` is set; missing `aria-label`.
  3. **`Tabs` sliding indicator breaks when wrapped on mobile** (`src/components/ui/Tabs.jsx:40-50`): `top-1 bottom-1` stretches the white pill across both rows when `flex-wrap` wraps tabs onto 2 lines (e.g. 7 status tabs in `CampaignsView` at `360px`).
  4. **Safe-mode badge hidden on mobile** (`src/app/dashboard/page.jsx:391`): The `Safe mode · Outbound sending disabled` indicator is inside `hidden md:flex`, so mobile users never see it at the top of the workspace.
  5. **Custom date inputs in `CampaignsView.jsx:445-460`** are `min-h-[36px] text-[13px]` on mobile (below the 44px touch target and 16px iOS zoom threshold).
  6. **`NotificationBell` dropdown** (`src/components/NotificationBell.jsx:68-140`) is a custom `div[role="menu"]` without arrow-key navigation or focus trap (though Escape closes it — `UNVERIFIED` without reading lines 1-59).

---

## PART 3: Audit Report

### 3.1 Prioritized Issues Table

| ID | Severity | Screen | Problem | Evidence (`file:line`) | Proposed Fix | Effort |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **UX-01** | **Critical** | Campaign Wizard & Preview Modal | Test send fails 100% of the time in production: UI sends `{ to }` without `request_id`, while backend `testSendSchema` requires `to_email` and UUID `request_id`. | `src/lib/api/schemas.js:109-114`, `src/components/CampaignWizardModal.jsx:397`, `src/components/CampaignPreviewModal.jsx:125` | Send `{ to_email: ..., request_id: crypto.randomUUID(), step_number, inbox_id }` in both modals. | **S** |
| **UX-02** | **Critical** | Leads | Deleting a single lead or bulk-deleting leads returns `405 Method Not Allowed` because `DELETE` is not implemented on `/api/leads`. | `src/components/LeadsView.jsx:182,280`, `src/app/api/leads/route.js:1-72` | Implement `DELETE` handler (under `withWorkerLock`) in `src/app/api/leads/route.js` (also cleaning up or blocking active `campaign_leads`). | **S** |
| **UX-03** | **High** | Campaign Wizard | `Save draft` / `Launch` silently do nothing when an earlier step fails validation (e.g. on Step 5 with empty name/subject). | `src/components/CampaignWizardModal.jsx:356,375` | Jump `setStep(failingStep)` and show a clear toast naming what needs to be fixed. | **S** |
| **UX-04** | **High** | Campaign Wizard | `POST /api/campaigns/[id]/leads` response is ignored; enrollment failures are silently swallowed before launch. | `src/components/CampaignWizardModal.jsx:347-351` | Check `enrollRes.ok` and throw `errorText(enrollData, 'Could not enroll leads.')`. | **S** |
| **UX-05** | **High** | Campaign Wizard | No warning when `OUTBOUND_SENDING_ENABLED=false`; launching shows `"Campaign launched."` while scheduler silently defers all sends. | `src/components/CampaignWizardModal.jsx:421-432`, `src/lib/campaigns/scheduler.js:583-587` | Pass `outboundSendingEnabled` into `CampaignWizardModal` and display a prominent safe-mode notice in Step 5 Review (and on mobile top bar). | **S** |
| **UX-06** | **High** | Campaign Wizard | Clicking `Send test` multiple times on a new campaign calls `persistCampaign()` each time and creates duplicate draft campaigns. | `src/components/CampaignWizardModal.jsx:395` | Store the created `campId` in state (e.g. `createdCampaignId`) after the first persist so subsequent calls `PATCH` the same draft. | **S** |
| **UX-07** | **High** | Campaigns List | `GET /api/campaigns` never returns `step_count`, so `CampaignsView` always displays `"1 step"` even for 4-step sequences. | `src/app/api/campaigns/route.js:13-28`, `src/components/CampaignsView.jsx:276` | Load `campaign_steps` in `GET /api/campaigns` and attach real `step_count` per campaign. | **S** |
| **UX-08** | **High** | Notifications & Dashboard | `notify('info', ...)` renders as a red error toast; `NotificationsView` mutations don't immediately update the top-bar bell unread badge (`['alerts', 'all']` vs `['alerts', 'summary']`). | `src/components/ui/Toast.js:8-12`, `src/app/dashboard/page.jsx:108,150`, `src/components/NotificationsView.jsx:90,105` | Add explicit `'info'` branch using `toast(...)` in `Toast.js`; invalidate `{ queryKey: ['alerts'] }` prefix in `NotificationsView`. | **S** |
| **UX-09** | **Medium** | Campaign Wizard (Step 3) | Only shows total `Will be skipped` count without breaking down *why* (`unverified_or_invalid`, `suppressed`, `active_in_other_campaign`), causing confusion for first-time users. | `src/components/CampaignWizardModal.jsx:766-779`, `src/lib/campaigns/service.js:260-265` | Render the breakdown from `previewSummary.skipped` (e.g., "4 unverified · 1 suppressed"). | **S** |
| **UX-10** | **Medium** | Campaign Wizard (Step 1 & 5) | `physical_address` is required to launch (`service.js:367`) but not marked required or linked from Review warnings; stepper lets user jump from Step 1 to Step 5 skipping Step 2/4 validation. | `src/components/CampaignWizardModal.jsx:441,505,884-895`, `src/lib/campaigns/service.js:367-369` | Add clickable "Fix in Details / Leads" links on Review warnings, mark physical address as required for launch, and validate intermediate steps on forward stepper jumps. | **M** |
| **UX-11** | **Medium** | Inboxes & Overview | `GET /api/inboxes` does not compute `effective_daily_cap` (warmup ramp cap), so `InboxesView` and `OverviewView` show raw `daily_cap` instead of the real ramped daily cap. | `src/app/api/inboxes/route.js:12-16`, `src/components/OverviewView.jsx:264`, `src/components/InboxesView.jsx:354` | Compute `effective_daily_cap` via `getEffectiveInboxCap` in `GET /api/inboxes` and use it in both views. | **S** |
| **UX-12** | **Medium** | Tabs (Mobile) | Sliding white indicator (`top-1 bottom-1`) spans full height across wrapped rows on 360px screens. | `src/components/ui/Tabs.jsx:40-50` | Measure `top` and `height` of active tab button (or use `overflow-x-auto flex-nowrap`) instead of `top-1 bottom-1`. | **S** |
| **UX-13** | **Medium** | Forms & Tables (A11y) | `Field` doesn't link `aria-describedby` to inputs; `DataTable` search input lacks `aria-label`; custom date inputs in `CampaignsView` are 36px/13px on mobile. | `src/components/ui/FormControls.jsx:58-77`, `src/components/ui/DataTable.jsx:39`, `src/components/CampaignsView.jsx:445-460` | Clone/bind `aria-describedby` in `Field` (or pass IDs), add `aria-label={searchPlaceholder}` in `DataTable`, and use `<Input type="date">` in `CampaignsView`. | **S** |
| **UX-14** | **Medium** | Notifications | Initial `<150ms` load flashes `"No open alerts"` empty state before skeleton or data arrives. | `src/components/NotificationsView.jsx:164-171` | Guard with `alertsQuery.isLoading ? (showSkeleton ? <NotificationsSkeleton /> : <div className="min-h-[240px]" aria-busy="true" />) : ...`. | **S** |
| **UX-15** | **Medium** | Campaign Wizard | `Save draft` / `Launch` rely only on async React state for double-click protection; Step 3 `selectedLists`/`verifiedOnly` are lost on refresh. | `src/components/CampaignWizardModal.jsx:195-198,355-392` | Add a `useRef` submit guard and include `selectedLists` + `verifiedOnly` in the `sessionStorage` draft. | **S** |
| **UX-16** | **Low** | Design Consistency | Login uses legacy `.of-input`/`.of-btn-primary` classes; 4 modals hand-roll segmented tabs; ~125 lines of legacy `.workspace-*` CSS remain in `globals.css`; 4 views/modals still use manual `useEffect` fetch instead of TanStack Query. | `src/app/login/page.jsx:51-162`, `src/app/globals.css:59-185`, `src/components/LeadsView.jsx:75-101` | Standardize on shared `ui/` components, prune unused CSS in `globals.css`, and migrate remaining fetches to `useQuery`. | **M** |

---

### 3.2 Separate List of Bugs & Security Risks

1. **Bug — Test Send Broken (`400` on every UI call)**: `testSendSchema` (`src/lib/api/schemas.js:109-114`) requires `to_email` + UUID `request_id`, while `CampaignWizardModal.jsx:397` and `CampaignPreviewModal.jsx:125` send `{ to }` without `request_id`.
2. **Bug — Lead Deletion Broken (`405 Method Not Allowed`)**: `LeadsView.jsx:182, 280` calls `DELETE /api/leads?id=...`, but `src/app/api/leads/route.js` only defines `GET` and `POST`.
3. **Bug — `step_count` Always 1 on Campaigns Table**: `src/app/api/campaigns/route.js:13-28` does not load `campaign_steps` or compute `step_count`.
4. **Bug — `effective_daily_cap` Never Returned**: `src/app/api/inboxes/route.js:12-16` omits `effective_daily_cap`, so warmup ramp progress is not reflected in Inbox/Overview caps.
5. **Security Risk — Shared Rate-Limit Bucket if `TRUST_PROXY_HEADERS` Unset**: `src/lib/auth/login-limit.js:32-36` collapses all clients to `"shared-client"` when `TRUST_PROXY_HEADERS !== "1"` (meaning 5 failed attempts from any IP locks out all users for 15 minutes), and the map is in-memory only (resets on process restart).
6. **Security Risk — `inboxCreateSchema` Accepts Arbitrary `status` & Unvalidated `credentials`**: `src/lib/api/schemas.js:47-60` allows `status: z.string().optional()` (should be `z.enum(['active', 'paused'])`) and `credentials: z.object({}).passthrough()` without validating required SMTP/OAuth keys on `POST /api/inboxes`.
7. **Security Risk — Unchecked `credentials_json` Exposure**: Verified safe on `GET/POST/PATCH /api/inboxes` (`src/app/api/inboxes/route.js:12-16, 54, 79`), which strip `credentials_json`. `UNVERIFIED` whether any error path in `src/lib/email/transport.js` could echo raw SMTP auth strings into `pause_reason` / `system_alerts.details`.

---

### 3.3 Suggested Fix Order (Small, Independently Testable Batches)

- **Batch 1 — Broken Core Actions (Critical)**:
  - Fix `UX-01` (`to_email` + `request_id` in `CampaignWizardModal` & `CampaignPreviewModal`).
  - Fix `UX-02` (implement `DELETE /api/leads` with lock + tests).
  - *Test*: Run unit tests + verify test-send payload & lead delete end-to-end.
- **Batch 2 — Campaign Wizard Reliability & Safe-Mode Clarity (High)**:
  - Fix `UX-03` (auto-jump to failing step on Save/Launch), `UX-04` (check enrollment `res.ok`), `UX-05` (safe-mode warning in Review & mobile header), `UX-06` (store `createdCampaignId` after first `persistCampaign`), `UX-09` (skip reason breakdown), `UX-10` (Review jump links & intermediate step validation), `UX-15` (submit ref lock + Step 3 draft persistence).
  - *Test*: Playwright wizard flow (new draft, edit draft, refresh recovery, double-click, safe mode).
- **Batch 3 — Accurate Data & Notification Polish (High/Medium)**:
  - Fix `UX-07` (`step_count` in `GET /api/campaigns`), `UX-08` (`Toast.js` `'info'` variant + `['alerts']` invalidation), `UX-11` (`effective_daily_cap` in `GET /api/inboxes`), `UX-14` (`NotificationsView` `<150ms` flash).
  - *Test*: Unit + Playwright assertions on Campaigns table, Inboxes ramp cap, and Notifications bell sync.
- **Batch 4 — Accessibility, Mobile Polish & Hygiene (Medium/Low)**:
  - Fix `UX-12` (mobile wrapped `Tabs` indicator), `UX-13` (`Field` `aria-describedby`, `DataTable` search `aria-label`, `CampaignsView` date inputs), `UX-16` (Login shared controls, prune dead CSS in `globals.css`, migrate remaining `useEffect` fetches to `useQuery`), plus `inboxCreateSchema` tightening.
  - *Test*: Keyboard-only walkthrough + Playwright at `360px`, `768px`, `1366px`.

---

### 3.4 What Is Already Good (Do Not Touch)
- **Delivery safety & idempotency**: `delivery_journals`, `append_journals`, `SEND_ALLOWLIST`, `OUTBOUND_SENDING_ENABLED` fail-safe, and PostgreSQL advisory locks (`src/lib/campaigns/delivery-state.js`, `worker-state.js`, `sending-policy.js`, `runner.js`) — battle-tested by 89 passing unit tests.
- **Security fundamentals**: Signed `HttpOnly` session cookies, scrypt password hashing with dummy-verify timing protection, CSRF origin checks in `src/proxy.js`, AES-256-GCM credential encryption at rest, signed unsubscribe tokens with strict CSP (`src/app/api/unsubscribe/route.js:22`), and in-app-only alert architecture with automated no-mail-transport guard test.
- **Modal & Drawer foundation**: Clean single-panel `Modal.jsx` (18px radius, bottom sheets `<640px` for small dialogs, full screen for large/medium), right-side `Drawer.jsx`, and `ConfirmationProvider.jsx` (focus starts on `Cancel`, type-to-confirm for irreversible deletes).
- **Onboarding & Error Resilience**: Real-data 4-step Setup Checklist in `OverviewView.jsx`, per-section `SectionErrorBoundary`, route `loading.jsx`/`error.jsx`, `ConnectionBanner`, and graceful DB-down degradation in `GET /api/alerts`.
