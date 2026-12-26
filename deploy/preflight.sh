#!/bin/sh
# Non-destructive deployment checks. Does not print secret values, send mail, or modify data.
set -eu
cd "$(dirname "$0")/.."
if [ -f /etc/outreachflow/outreachflow.env ]; then
  set -a
  # shellcheck disable=SC1091
  . /etc/outreachflow/outreachflow.env
  set +a
fi
fail=0
note() { printf '%s\n' "$1"; }
bad() { printf 'FAIL %s\n' "$1"; fail=1; }

if [ "$(uname -s)" != "Linux" ]; then bad "Linux is required"; else note "Linux: ok"; fi

if ! command -v node >/dev/null 2>&1; then
  bad "node is missing"
else
  node -e 'const [M,m]=process.versions.node.split(".").map(Number); if (M<22 || (M===22 && m<15)) process.exit(1)' \
    && note "Node.js: ok" || bad "Node.js must be 22.15 or newer"
fi

for tool in psql pg_dump pg_restore systemctl timedatectl awk; do
  command -v "$tool" >/dev/null 2>&1 && note "$tool: present" || bad "$tool is missing"
done

if [ ! -f package.json ] || [ ! -f src/workers/runner.js ] || [ ! -f prisma/schema.prisma ]; then
  bad "expected application directory"
else
  note "application directory: ok"
fi

node --input-type=module -e '
import { resolvePublicAppUrl, PUBLIC_APP_URL_ENV } from "./src/lib/app-url.js";
const names = ["DATABASE_URL","NEXT_PUBLIC_APP_URL","CRON_SECRET","CREDENTIALS_ENCRYPTION_KEY","UNSUBSCRIBE_SECRET","SESSION_SECRET","OUTBOUND_SENDING_ENABLED"];
const missing = names.filter((name) => !String(process.env[name] || "").trim());
if (missing.length) { console.log("FAIL missing environment names: " + missing.join(", ")); process.exit(1); }
const dbUrl = new URL(process.env.DATABASE_URL);
if (!["127.0.0.1", "localhost", "::1"].includes(dbUrl.hostname)) {
  console.log("FAIL DATABASE_URL host must be localhost/127.0.0.1");
  process.exit(1);
}
try {
  resolvePublicAppUrl({ requirePublic: true });
} catch (err) {
  console.log("FAIL " + PUBLIC_APP_URL_ENV + ": " + err.message);
  process.exit(1);
}
const sending = String(process.env.OUTBOUND_SENDING_ENABLED).trim().toLowerCase();
if (!["0","false","no"].includes(sending)) { console.log("FAIL outbound sending must be disabled for initial deployment"); process.exit(1); }
console.log("environment names: present");
console.log("database host: localhost");
console.log("public app URL: ok");
console.log("outbound sending: disabled");
' || fail=1

if [ -n "${DATABASE_URL:-}" ]; then
  psql "$DATABASE_URL" -c "SELECT 1;" >/dev/null 2>&1 && note "postgresql connection: ok" || bad "cannot connect to PostgreSQL"
fi

mem="$(awk "/MemAvailable/ {print \$2}" /proc/meminfo 2>/dev/null || true)"
note "available memory KiB: ${mem:-unknown}"

if timedatectl show -p NTPSynchronized --value 2>/dev/null | grep -qx yes; then note "clock sync: ok"; else bad "clock is not NTP synchronized"; fi

count="$(pgrep -af "src/workers/runner.js" | grep -v preflight | wc -l | tr -d " ")"
note "worker processes matching runner.js: ${count}"
if [ "${count:-0}" -gt 1 ]; then bad "more than one worker process is running"; fi

exit "$fail"
