# Phase 2 operations and recovery

This guide describes implemented commands; it is not a deployment or authorization to send real mail. The supported target is one persistent Linux host, one web process and one standalone worker. Do not run any command against live Sheets during automated tests.

## Configuration and normal operation

Use `.env.example` for variable names. Production needs an explicit absolute `WORKER_STATE_DIR` on the same persistent local filesystem for both processes. Use a private directory owned by their common service account (0700; journal files are created 0600). Do not use /tmp, ephemeral mounts, separate containers without the same local mount, NFS, independent VM hosts, or a directory copied while sending. The code can reject temporary paths and test write/fsync operations; it cannot prove that a VM disk is persistent, mounted correctly, healthy or backed up. Verify those infrastructure properties before production.

Production defaults to `WORKER_MODE=standalone`. The runner refuses `http` mode, and all HTTP execution routes refuse standalone mode; GET execution always returns 405. Development can use `WORKER_MODE=development`; production cannot. The optional explicit `http` mode is a legacy alternative, not a second scheduler. Keep the web and worker mode/path/sheet/key configuration consistent. Do not configure external cron for standalone.

Start the web using `NODE_ENV=production npm start` after a production build, and the worker separately using `NODE_ENV=production npm run worker`. No services were installed by this phase. The process supervisor, HTTPS proxy and persistent volume are deployment prerequisites. Polling is immediate on startup and every 120 seconds; scheduler cycles run immediately and at 60-second intervals without overlap. Missed cycles are not replayed in a burst. Logs intentionally omit raw provider exceptions; use stable journal IDs and provider-side diagnostics for investigation.

SIGTERM/SIGINT stop new work and drain current work for up to `WORKER_SHUTDOWN_TIMEOUT_MS` (30000 by default; valid range 1–300000 milliseconds). A normal exit releases ownership only after the operation lock is released. A forced exit retains the locks and journals. Configure the eventual supervisor stop deadline longer than the application drain timeout. A process pulse updates every 30 seconds, with last scheduler/poll statistics recorded separately. A fresh heartbeat means the process is reporting, not that all deliveries succeeded. Investigate last errors and paused records.

## Lock recovery after a crash

1. Stop **both web and worker processes**, including any automatic restart supervision. Ensure no process, cron or other host can access this sheet/state directory. Take a consistent backup.
2. Inspect `standalone-owner.lock` and any `worker-<hash>.lock` locally. These contain a random owner token, PID, Linux boot ID, process start ticks and timestamp; they contain no credentials. Old age alone never permits takeover.
3. On Linux, run the following for each abandoned lock, substituting its actual filename and token:

```sh
npm run worker:recover -- unlock --file standalone-owner.lock --token OWNER_TOKEN --all-processes-stopped
```

The command refuses a live matching boot/PID/start identity, incomplete metadata and changed tokens. PID reuse and a changed boot ID are distinguishable from the original process. The offline requirement remains essential: checking a file and unlinking is not a kernel compare-and-delete primitive. On Windows, or with corrupt/missing identity metadata, automatic ownership verification is deliberately refused. Preserve evidence and recover the lock offline only after independently verifying all processes are stopped; do not remove delivery/append journals. A crash before writing complete lock metadata may require this manual investigation.

## Delivery reconciliation

Inspect states without sending or accessing Sheets:

```sh
npm run worker:recover -- inspect
```

`claimed` means a fsynced claim exists; a crash could have happened before or after external acceptance. Startup recovery conservatively changes a version-1 claimed record to `uncertain`. `accepted` means provider acceptance and a recovery snapshot were persisted, but Sheets effects may be incomplete. `committed` means log/progress/counter effects were observed or applied. `definitively_failed` means positive rejection/non-acceptance; only explicitly retryable failures may obtain another bounded claim. Legacy claim files block sending and need operator review. Corrupt journals block automatic sending; never recreate an empty journal to clear the error.

With both processes stopped and crash locks recovered:

```sh
npm run worker:recover -- reconcile --all-processes-stopped
```

This performs database reconciliation only. It never invokes SMTP/Gmail sending. It checks stable event IDs, preserves unsubscribe/reply/bounce/stop states, advances incomplete enrollment progress and derives daily/hourly inbox counters from unique sent/test events plus stored counter floors. An observed completed effect is not repeated. Accepted records are recovered even when their campaign is paused. Accepted records with unresolved Sheets writes block further scheduler execution.

A write-start flag is persisted **before** each recoverable log/progress/counter write. If the response is lost but the effect is visible, recovery continues. If the effect is not visible, recovery blocks instead of assuming that a late Sheets commit is impossible. There is no automatic timeout or expiry. This intentionally trades availability for conservative duplicate prevention.

For an uncertain transport result, use positive provider evidence, such as a verified provider acceptance record or an explicit rejection with a traceable transaction ID. **Not finding the message in Sent is never sufficient evidence of non-delivery.** Do not switch mailboxes, change sequence IDs, clear claims, or create a new test request to bypass an unresolved attempt.

To attest positively established non-delivery and permit the normal bounded retry policy:

```sh
npm run worker:recover -- not-delivered --key 'EXACT_LOGICAL_KEY' --evidence 'PROVIDER-REJECTION-REFERENCE' --all-processes-stopped
```

This records evidence in the journal; it does not send, clear claims or resume paused inboxes/enrollments. Review and resume only eligible records explicitly through the normal controls. It cannot turn an accepted/committed delivery into a failed one.

To attest positive acceptance after a crash before the acceptance fsync, prepare a restricted local JSON snapshot containing `log`, `enrollment` (campaign delivery only) and `inbox` counter fields. Copy IDs from the existing journal and Sheets; never include credentials. The log ID must equal the journal ID, enrollment ID must match the claimed enrollment, inbox and message/thread IDs must match provider evidence, and the desired step/next-send time must represent the original attempt. Have an operator review the snapshot before applying:

```sh
npm run worker:recover -- accepted --key 'EXACT_LOGICAL_KEY' --snapshot /restricted/reviewed-snapshot.json --evidence 'PROVIDER-ACCEPTANCE-REFERENCE' --all-processes-stopped
```

This persists acceptance and attempts database reconciliation; it never sends. There is deliberately no automated inference from an absent provider message. Old claims without a saved snapshot require manual reconstruction. Retain the evidence, original journal and backup.

## Ambiguous Sheets writes

Stable row IDs and durable `append-<hash>.json` markers prevent blind append replay. A row that is positively observed by its ID can be reconciled. A missing row is not proof that an earlier request cannot finish later. A rejected append can be unlocked **only with positive rejection evidence and all processes stopped**:

```sh
npm run worker:recover -- append-rejected --key 'EXACT_DELIVERY_KEY' --evidence 'SHEETS-REJECTION-REFERENCE' --all-processes-stopped
# Non-delivery-related append marker:
npm run worker:recover -- row-append-rejected --table send_log --id 'EXACT_ROW_ID' --evidence 'SHEETS-REJECTION-REFERENCE' --all-processes-stopped
# Accepted-delivery progress/counter write, positively known not to have applied:
npm run worker:recover -- update-rejected --key 'EXACT_DELIVERY_KEY' --target enrollment --evidence 'SHEETS-REJECTION-REFERENCE' --all-processes-stopped
# --target inbox selects the counter write instead.
```

These retain audit evidence, then allow a reviewed effect to be retried. They do not authorize an email resend. The CLI cannot independently validate a provider reference: the operator must establish the fact. Do not use these commands to clear a timeout simply because an effect is absent.

Safe Sheets reads retry 429 and transient server/network errors with three bounded exponential delays plus jitter. Mutations are not automatically replayed. All app-managed mutations share the workspace operation lock; row positions are refreshed inside that lock. Read/check/append remains non-transactional across Sheets and the filesystem. Manual edits, another integration, restoring mismatched backups, or clients bypassing these locks can invalidate safety assumptions. Stop app processes before sorting/deleting/editing rows. Full send_log scans and one local journal per delivery/append are intentionally retained; monitor disk growth and Sheets quota.

## Credential verification and backup

`npm run encrypt-inboxes` only reads raw inbox cells and reports counts: total, empty, plaintext, encrypted-valid, encrypted-unreadable and invalid JSON. It neither provisions tables nor prints decrypted data. No live report or migration was run during implementation. Stop processes and back up the spreadsheet and keys before any explicitly authorized `--apply --backup-confirmed` migration. Rerun the dry-run report after migration; enable `CREDENTIALS_ENCRYPTED_ONLY=1` only when no unexpected plaintext/unreadable credentials remain. Preserve the AES-256-GCM key, any legacy `credentials.key`, and separately secured configuration backups.

Back up the entire state directory and Sheets together while both processes are stopped. Include unresolved, committed, failed and append journals; do not selectively prune them. Encrypt backups and restrict access. Store encryption/signing keys separately. Restore matching backups with all automatic workers disabled, recover abandoned locks, inspect claims and reconcile before resuming. A stale/incomplete restore can lose knowledge of sends; no exactly-once guarantee is possible.

## Recipient protection and mailbox prerequisites

Unsubscribe GET is a confirmation page with no application-data writes. Signed JSON/form-encoded POST is idempotent by suppression and event IDs and supports `List-Unsubscribe=One-Click`. New campaigns default to visible unsubscribe footers; existing explicit settings remain. Keep `UNSUBSCRIBE_PREVIOUS_SECRET` only for a planned signing-secret rotation. Reply matching skips ambiguous enrollments rather than silently choosing one; review ambiguousMatches statistics. Messages after an old polling checkpoint are drained, but a new inbox initially polls only the previous 24 hours; arrange a checkpoint/backfill before resuming an older installation after extended downtime.

A reply/unsubscribe can arrive after the last suppression check while a message is already in flight; it cannot recall that message. Unsubscribe POST may return a busy response while a long send holds the shared lock; clients/provider retries should repeat the same signed request. Never run a second process to bypass the lock.

Before deployment, verify the actual VM can reach the chosen SMTP port (usually 587/465), IMAP over TLS (usually 993), Gmail OAuth/API and Sheets over HTTPS 443, DNS and time synchronization. Some VM providers restrict SMTP; availability was not tested here. Verify OAuth scopes/refresh tokens or app passwords, TLS validation, provider limits, SPF/DKIM/DMARC and recipient permissions with an explicitly authorized controlled test. No provider limits or safeguards were relaxed. No cloud resources, systemd services, external cron schedules, live sends or production data migrations were created.
