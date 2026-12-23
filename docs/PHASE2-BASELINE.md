# Phase 2 baseline (2026-12-13)

- Git working tree was clean before changes.
- Runtime: existing ES modules JavaScript, Next.js 16.4.6, Node.js 24 installed; package-lock matches package dependencies.
- Baseline: 38 tests, 37 passed, 1 failed. `regressions.test.js` / `step 1 is logged, the follow-up stays on the same thread, and a reply stops later sends` failed at line 60 (`0 !== 1`). The fixture uses 2026-12-02 while launch sets a real current date.
- Baseline ran with a temporary preload blocking net, TLS, HTTP, HTTPS and fetch, and clearing provider environment variables. Existing tests inject fake senders/pollers or fake Sheets clients; default follow-up lookups can otherwise reach providers if fixtures change.
- Sending entry points: `sendViaSmtp`, `sendViaGmail`, `dispatchSend`, `sendWithRetry`, scheduler, standalone runner, HTTP worker run/tick/scheduler/inbox-poll, and campaign test-send. `findSentMessage` and `findThreadReply` are network readers, not senders.
- Existing critical behavior: age-based stale-lock theft, Vercel /tmp fallback, one automatic ambiguous resend, blind second log append, immediate process.exit on shutdown, state-changing unsubscribe GET.
- No live sends, campaigns, spreadsheet writes, credential migrations or deployment were performed.
