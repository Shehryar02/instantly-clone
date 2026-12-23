#!/bin/sh
# Stop writers, dump PostgreSQL and copy the host env file, and leave services stopped
# until the operator has copied the backup off-host.
set -eu
root="$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)"
dest="${1:-}"
if [ -z "$dest" ]; then
  echo "Usage: deploy/backup.sh /path/outside/the/repo"
  exit 2
fi
case "$dest" in
  "$root"|"$root"/*) echo "Refusing to write a backup inside the git checkout"; exit 2 ;;
esac
if [ -f /etc/outreachflow/outreachflow.env ]; then
  set -a
  # shellcheck disable=SC1091
  . /etc/outreachflow/outreachflow.env
  set +a
fi
if [ -z "${DATABASE_URL:-}" ]; then
  echo "DATABASE_URL must be set"
  exit 2
fi
mkdir -p "$dest"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
out="$dest/outreachflow-$stamp"
mkdir -p "$out"
chmod 700 "$out"
git -C "$root" rev-parse HEAD > "$out/git-commit.txt"

echo "Stopping web and worker for a quiet backup..."
systemctl stop outreachflow-worker.service outreachflow-web.service
pg_dump --format=custom --no-owner --no-privileges --file="$out/outreachflow.dump" "$DATABASE_URL"
if [ -f /etc/outreachflow/outreachflow.env ]; then
  install -m 600 /etc/outreachflow/outreachflow.env "$out/outreachflow.env"
fi
chmod 700 "$out"
echo "Backup saved in $out"
echo "Copy $out to encrypted off-host storage, then start the services:"
echo "  systemctl start outreachflow-web.service outreachflow-worker.service"
