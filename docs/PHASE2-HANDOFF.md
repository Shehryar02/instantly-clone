# Phase 2 implementation handoff

## 1. Executive Summary

Implemented single-host hardening for the existing Next.js 16 / JavaScript / Google Sheets / SMTP-IMAP / Gmail application. Production execution defaults to one standalone worker and disables competing HTTP triggers. Fsynced ownership, operation locks, delivery journals and stable event IDs conservatively prevent blind resend after uncertain outcomes. Existing providers, schema and campaign features remain in place. No cloud resources, deployment services, real email, live campaign, credential migration or production Sheets operation was performed. Browser checking was not performed.

## 2. Baseline Test Results

The working tree was clean at baseline. With inherited provider settings replaced by fake values and outbound networking blocked, the baseline suite ran 38 tests: 37 passed, 1 failed. The failure was `step 1 is logged, the follow-up stays on the same thread, and a reply stops later sends` (`src/tests/regressions.test.js`), caused by enrollment/launch fixture time versus the historical scheduler time. That fixture now explicitly makes the lead due and injects its reply lookup. An existing timeout test expected an unsafe second transmission; it was updated to require one transmission and positive-only Sent reconciliation. Repository mocks were updated to honor fresh row-index reads. The old checkpoint regression now expects successful committed progress recovery rather than an unconditional paused state. See `docs/PHASE2-BASELINE.md`.

## 3. Files Created

- `src/lib/campaigns/durable-files.js`: exclusive create, fsync and atomic same-directory replacement.
- `src/lib/campaigns/delivery-state.js`: delivery claims, transitions, durable acceptance and effect reconciliation.
- `src/lib/campaigns/append-state.js`: stable-row append markers and evidence-based rejection recovery.
- `src/lib/campaigns/test-send.js`: coordinated, capped and audited test-send service.
- `src/lib/campaigns/unsubscribe.js`: signed, idempotent POST operation and form parsing.
- `src/lib/email/headers.js`: shared SMTP/Gmail control-character validation.
- `src/lib/runtime-safety.js`: real-provider prohibition during automated tests.
- `src/lib/sheets/retry.js`: bounded safe-read backoff with jitter.
- `src/workers/recover.js`: offline inspection, lock recovery, positive-evidence delivery/write reconciliation.
- `src/tests/production-hardening.test.js`: process/filesystem/fault/security regression tests.
- `src/tests/build-safety.js`, `src/tests/font-mocks.cjs`: fake-config, outbound-blocked build verification fixtures; never deployment configuration.
- `docs/PHASE2-BASELINE.md`, `docs/PHASE2-OPERATIONS.md`, this handoff.

## 4. Files Modified

Configuration/documentation: `.env.example`, `README.md`, `package.json`, `vercel.json`.

Worker execution: `src/workers/runner.js`, `src/lib/campaigns/worker-state.js`, all worker route files, including status and manual run (`src/app/api/workers/*/route.js`).

Delivery/database: `src/lib/campaigns/scheduler.js`, `reply-worker.js`, `service.js`, `src/lib/email/transport.js`, `smtp-imap.js`, `gmail.js`, `src/lib/sheets/client.js`, `repository.js`, `schema.js`.

Security/recipient flows: `src/lib/api/auth.js`, `http.js`, `schemas.js`, `src/lib/auth/login-limit.js`, `csrf.js`, `src/lib/crypto/credentials.js`, `tokens.js`, `src/proxy.js`, login/test-send/unsubscribe routes, `src/workers/encrypt-inboxes.js`.

UI/test compatibility: `src/app/page.jsx`, `src/components/CampaignWizardModal.jsx`, `src/tests/env-setup.js`, `src/tests/regressions.test.js`. Diff scope: 36 existing files modified and 15 files created (51 total). No dependencies were added; package-lock dependency contents were preserved.

## 5. Architecture Changes

The web process serves the authenticated dashboard and coordinated mutations; the standalone process independently loads due work from Sheets. Both share one persistent local state directory and service identity. There is no Redis, new database, external scheduler, serverless schedule or browser dependency. The active Vercel schedule was removed without inventing new deployment configuration. Explicit development/HTTP modes retain local/legacy execution; production development mode is rejected. Standalone HTTP execution returns 409; GET execution returns 405. Status reports mode, manual-execution availability, process heartbeat and last per-worker statistics.

## 6. Worker Ownership and Locking Design

`acquireWorkerOwnership()` holds `standalone-owner.lock` for the runner lifetime. `withWorkerLock()` coordinates scheduler, polling, test sends, unsubscribe and repository mutations using a spreadsheet-scoped operation lock. AsyncLocalStorage permits nested operations under the same lease. Exclusive filesystem creation arbitrates across processes; release verifies owner token and file identity. No age threshold or ordinary PID-only check steals a lease.

Production requires an absolute writable state path, rejects temporary paths including resolved symlinks, and probes write/fsync support. Linux recovery checks boot ID and process start ticks to distinguish PID reuse, requires the original token and explicitly stopped processes, and rejects unknown/live identities. Recovery is an offline administrative operation, not automatic acquisition. Directory fsync is implemented on Linux; Windows skips it and refuses automatic stale-owner verification. Infrastructure must independently prove persistent storage and correct mounting.

## 7. Delivery State Machine

Stable logical keys use campaign ID, enrollment ID, sequence step ID and step number. Existing older three-part keys are checked and blocked. A deterministic Message-ID is persisted before transport. Stable send_log IDs are derived from the logical key. Journals never auto-expire.

```mermaid
stateDiagram-v2
    [*] --> claimed: exclusive create + fsync
    claimed --> accepted: provider acceptance + fsynced snapshot
    claimed --> uncertain: ambiguous result or crash
    claimed --> definitively_failed: explicit non-acceptance
    uncertain --> accepted: positive provider evidence
    uncertain --> definitively_failed: positive non-delivery evidence
    accepted --> committed: stable log / progress / counters reconciled
    definitively_failed --> claimed: retryable policy + bounded attempts
    committed --> [*]
```

`beginDelivery`, `transitionDelivery`, `commitAcceptedDelivery` and `reconcileDeliveries` implement these rules. Another claim is limited to explicitly retryable definitive failures and fewer than three prior claim attempts. SMTP temporary rejection can receive bounded transport retries with the same Message-ID. Authentication/permanent rejection does not automatically reopen an attempt. There is no exactly-once guarantee across SMTP/Gmail, Sheets and the filesystem.

## 8. Crash Recovery Behavior

A crash before sending and a crash after provider acceptance but before acceptance fsync are indistinguishable; both retain a claim and become uncertain. They pause enrollment and inbox rather than resend. An accepted snapshot is fsynced before any Sheets progress write. Recovery first searches for its stable log ID; a visible log is not appended again. It then applies/observes enrollment progress and derives counters without incrementing twice, preserving terminal reply/unsubscribe/bounce/stop states.

Each recoverable Sheets effect has a durable write-start marker. If an effect is absent after a lost response, recovery blocks; absence does not prove a late commit cannot occur. Accepted-but-blocked recovery suspends scheduler sending. Positive evidence can clear a specifically rejected effect via the offline CLI. Forced shutdown retains ownership/operation locks and unresolved claims. Detailed commands, snapshot requirements and backups are in `docs/PHASE2-OPERATIONS.md`.

## 9. Database Consistency Improvements

Safe reads use up to three exponential backoff delays with jitter for quota/transient errors. Google client hidden retries are disabled; mutations are never blindly replayed. All repository mutations share coordination and refresh row positions while locked. Stable-ID deduplication protects observed log/suppression rows; durable append markers cover unobserved write outcomes. Accepted progress/counter effects are reconciled by observation or deliberately blocked. Unique sent/test events plus counter floors avoid double increments.

Sheets remains non-transactional. Operators and third-party integrations can bypass app locks; manual sorting, deleting or editing during execution is unsupported. A partial batch can still require offline reconciliation. Full historical send_log scans remain unchanged in principle and can become expensive.

## 10. Security Fixes

Worker secrets use equal-length timing-safe comparison; missing/invalid secrets fail. Standalone execution cannot be started via cron/manual HTTP or GET. Both send providers validate all user-controlled header fields for CR/LF/NUL before networking. SMTP uses structured From fields; Gmail display names use encoded words. Transport timeouts/resets/socket failures are uncertain; a negative Sent lookup never causes retransmission. Google server-side ambiguity is treated conservatively.

AES-256-GCM remains in place. Dry-run reports inspect raw cells without printing decrypted credentials or provisioning tabs; migration requires explicit apply and backup flags. Opt-in strict reads reject plaintext. Forwarding headers are ignored by default, rate-limit memory is bounded, and existing Secure/HttpOnly/SameSite production cookies remain. Explicit proxy trust requires a private proxy that strips/replaces client headers. Test-send explicitly verifies an administrator session and same-origin policy before loading data, then uses shared coordination, suppression, inbox limits, durable audit and request IDs. Test recipient unsubscribe tokens no longer target a selected sample lead.

## 11. Environment Variable Changes

Added/documented: `WORKER_MODE` (production default standalone; development/http alternatives), `WORKER_SHUTDOWN_TIMEOUT_MS` (30000), `CREDENTIALS_ENCRYPTED_ONLY` (opt-in), `UNSUBSCRIBE_PREVIOUS_SECRET` (optional signing rotation), `TRUST_PROXY_HEADERS` (off by default). Strengthened `WORKER_STATE_DIR` to an explicit absolute persistent local path in production; no Vercel /tmp fallback.

Existing required names remain: `CRON_SECRET`, `CREDENTIALS_ENCRYPTION_KEY`, `UNSUBSCRIBE_SECRET`, `SESSION_SECRET`, `ADMIN_PASSWORD`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_SHEETS_SPREADSHEET_ID`. Existing optional OAuth/file and public URL settings remain. Automated tests overwrite provider/auth settings with fake values and prohibit real provider calls even if inherited credentials exist. Build-only font/network fixture variables are not deployment configuration.

## 12. Spreadsheet Schema Changes

No destructive or additive column migration was required. Existing IDs and columns remain. New `sent` event IDs are deterministic delivery IDs; `test_sent` distinguishes live administrator tests; unsubscribe/suppression events use stable IDs. New/missing campaign footer values default true while existing explicit false remains false. The existing worker_state tab can remain but is no longer a heartbeat write target. No live spreadsheet/schema/credential migration was executed.

## 13. New Tests and Test Results

`npm test`: **75 passed, 0 failed**, including **37 new hardening tests** and the original 38 tests. `npm run lint`: exit 0, no errors; one existing `react-hooks/exhaustive-deps` warning at `src/components/LeadsView.jsx:127` (untouched by this phase). `git diff --check` passed. The two scheduler error lines in test output are expected injected recoverable failures.

Coverage includes separate-process filesystem contention, an old-but-live owner, token-safe release, production directory rejection, atomic unresolved claims, cross-process claim persistence, crashes before sending/after acceptance/after log writes, uncertain restart, ambiguous timeout with absent Sent, explicit temporary/permanent rejection, quota backoff and retry budget, ambiguous append outcomes, recovery without resend or duplicate counters, GET confirmation, signed form one-click POST, header injection, standalone route restrictions, suppression, graceful and forced drain, non-overlapping error recovery, test-send audit/caps/idempotency/admin gating, ambiguous reply matching, encrypted-only reports, untrusted proxy handling and ambiguous update blocking. Tests use fake providers, inherited-secret replacement, socket/HTTP/fetch blocks and temporary directories. No live network/email/Sheets operation was used for tests.

## 14. Production Build Results

`npm run build` (default Turbopack) failed in this Windows sandbox when Next attempted to create the `.next/node_modules/pino-...` junction: Windows error 5 / Access denied. The failure is an observed filesystem/bundler limitation, not a successful production build. A supported fallback verification, `npm run build -- --webpack`, completed compilation, static page generation (25/25), build traces and all route generation with exit 0. The default bundler/configuration was not changed. Webpack does not validate the existing Turbopack-specific Tailwind loader path or visual output; the default production build and UI must still be verified on Linux.

Build fixtures use fake public/provider settings, block outbound application networking, permit compiler loopback IPC and mock Google Fonts CSS. They are compilation/prerender verification only; do not deploy their output or use their preload at runtime. A normal deployment build must use reviewed production configuration. No browser check or live connectivity verification was performed.

## 15. Backward Compatibility Assessment

Campaign scheduling, follow-up threading, reply/bounce/OOO logic, verification, limits, warmup, suppression, provider integrations and existing schema are retained. Behavior intentionally changes for GET worker execution, production HTTP/manual worker triggers, unsubscribe GET, unsafe transport retries and credential migration script defaults. Test-send clients must now supply UUID `request_id`; the shipped wizard does so. Ambiguous deliveries/writes require evidence instead of automatic retry. Existing plaintext is readable unless strict mode is explicitly enabled. Existing signed links use the same secret/token format, with an optional prior secret. Historical claims fail closed; old/corrupt state needs operator review rather than silent deletion.

## 16. Remaining Known Risks

SMTP and Sheets cannot share an atomic transaction. Conservative uncertainty can pause work that actually failed before sending; operators may need positive evidence that is not available. Uncertainty never expires automatically. An in-flight message cannot be recalled after a reply/unsubscribe arrives. Shared locks can delay one-click POST or web mutations during a long send; callers must retry busy responses. Polling initializes new inboxes with only the preceding 24 hours; older installations need an intentional checkpoint/backfill plan after prolonged downtime.

Single-host disk loss, an unmounted replacement directory, inconsistent restores, manual sheet edits or integrations bypassing locks can defeat assumptions. Linux fsync/boot/start-tick recovery and real provider connectivity were not exercised on this Windows development host. In-memory login throttling resets at restart and shared-client mode can block all login users after failed attempts; deploy proxy-level throttling. Journals/log scans grow; retention optimization is deferred. Build/environment findings are described above and must be resolved/verified on the target host before deployment.

## 17. Deferred Improvements

No database migration, distributed locks, Redis, paid service, multi-user auth, cloud resource or systemd service was added. Future optimization: maintain a separately validated per-inbox day/hour counter checkpoint and message/enrollment index with a log high-water mark, rebuildable from stable event IDs. Benchmark quota/read costs first; preserve historical rows, handle late events and prove crash recovery before enabling incremental scans. Also defer journal retention/compaction, replay/backfill tooling, provider acceptance reconciliation UI and proxy-level security configuration.

## 18. Deployment Prerequisites

A persistent Linux VM with one web process/one worker, common private persistent local state mount, reviewed environment and unchanged keys, controlled Node version/dependencies, HTTPS/reverse proxy, tested disk permissions/fsync, consistent offline backups, process supervision and recovery rehearsal are required. Stop old processes/cron before enabling standalone. Verify encrypted credential reports and explicitly authorize any migration. Start with reviewed paused campaigns and controlled sending permissions; no deployment was performed by this task.

## 19. Mailbox Connectivity Requirements

Verify outbound DNS, HTTPS 443 to OAuth/Gmail/Sheets, provider SMTP port (commonly 587/465) and TLS IMAP (commonly 993) from the actual VM; hosting providers may restrict SMTP. Verify TLS, OAuth scopes/refresh tokens or app passwords, provider caps, time synchronization and SPF/DKIM/DMARC. No connectivity or real-message test has been performed; require a separately authorized controlled test before unattended production sends.

## 20. Final Readiness Assessment

Implementation is ready for code review and a controlled Linux deployment-rehearsal phase, **not yet approved for unattended production sending**. The isolated 75-test suite and Webpack build pass, but the default Turbopack build is blocked by Windows junction permissions. Linux ownership/fsync behavior, persistent mount/backup recovery, actual mailbox connectivity, HTTPS/proxy configuration, a normal production-config build and an explicitly authorized controlled send remain unverified. No deployment or real sending was attempted. The intended safety behavior is fail-closed uncertainty with operator reconciliation, not exactly-once delivery.
