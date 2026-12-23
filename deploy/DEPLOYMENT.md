# OutreachFlow Ubuntu VPS Deployment Guide

This host runs one Next.js web process (`127.0.0.1:3000`), one `src/workers/runner.js` worker process, PostgreSQL on `127.0.0.1:5432` (localhost only), and Caddy as the public HTTPS reverse proxy.

Do not set `OUTBOUND_SENDING_ENABLED=true` until preflight passes and you have verified your mailboxes with **Test connection**.

## 1. Install system packages (Ubuntu 24.04)

```sh
sudo apt-get update
sudo apt-get install -y curl git ca-certificates gnupg postgresql postgresql-contrib debian-keyring debian-archive-keyring apt-transport-https
```

Install Node.js 22 LTS (NodeSource):

```sh
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v
```

Install Caddy (official apt repo):

```sh
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.tar.gz' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt-get update
sudo apt-get install -y caddy
```

## 2. Configure PostgreSQL (localhost only)

Verify PostgreSQL only listens on `localhost` (`/etc/postgresql/*/main/postgresql.conf` defaults to `listen_addresses = 'localhost'`):

```sh
sudo grep -E "^#?listen_addresses" /etc/postgresql/*/main/postgresql.conf
sudo systemctl enable --now postgresql
```

Create the `outreachflow` database user and database (replace `STRONG_DB_PASSWORD`):

```sh
sudo -u postgres psql -c "CREATE USER outreachflow WITH PASSWORD 'STRONG_DB_PASSWORD';"
sudo -u postgres psql -c "CREATE DATABASE outreachflow OWNER outreachflow;"
```

## 3. Install application & build

Create the `outreachflow` system user and clone/copy the repo into `/opt/outreachflow`:

```sh
sudo useradd --system --home-dir /opt/outreachflow --shell /usr/sbin/nologin outreachflow
sudo mkdir -p /opt/outreachflow
sudo chown -R outreachflow:outreachflow /opt/outreachflow
```

As `outreachflow`, install dependencies, generate Prisma client, and build:

```sh
cd /opt/outreachflow
sudo -u outreachflow npm ci
sudo -u outreachflow npx prisma generate
sudo -u outreachflow npm run build
```

## 4. Configure `/etc/outreachflow/outreachflow.env`

Create the environment file owned by `root:outreachflow` with mode `0640`:

```sh
sudo mkdir -p /etc/outreachflow
sudo cp /opt/outreachflow/.env.example /etc/outreachflow/outreachflow.env
sudo chown root:outreachflow /etc/outreachflow/outreachflow.env
sudo chmod 0640 /etc/outreachflow/outreachflow.env
```

Generate the required 32-byte hex secrets:

```sh
node -e "for (const k of ['CRON_SECRET','UNSUBSCRIBE_SECRET','CREDENTIALS_ENCRYPTION_KEY','SESSION_SECRET']) console.log(k + '=' + require('crypto').randomBytes(32).toString('hex'))"
```

Edit `/etc/outreachflow/outreachflow.env` and set:
- `DATABASE_URL="postgresql://outreachflow:STRONG_DB_PASSWORD@127.0.0.1:5432/outreachflow?schema=public"`
- `NEXT_PUBLIC_APP_URL=https://your-domain.com`
- `CRON_SECRET`, `UNSUBSCRIBE_SECRET`, `CREDENTIALS_ENCRYPTION_KEY`, `SESSION_SECRET`
- `OUTBOUND_SENDING_ENABLED=false`
- `WORKER_MODE=standalone`
- `TRUST_PROXY_HEADERS=1` (since Caddy is the only public listener and sets `X-Real-IP` / `X-Forwarded-Host`)

## 5. Run database migrations & create admin user

```sh
cd /opt/outreachflow
sudo -u outreachflow sh -c 'set -a && . /etc/outreachflow/outreachflow.env && set +a && npx prisma migrate deploy'
sudo -u outreachflow sh -c 'set -a && . /etc/outreachflow/outreachflow.env && set +a && npm run create-admin'
```

## 6. Start systemd services & Caddy HTTPS

Install the systemd units:

```sh
sudo cp /opt/outreachflow/deploy/systemd/outreachflow-web.service /etc/systemd/system/
sudo cp /opt/outreachflow/deploy/systemd/outreachflow-worker.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now outreachflow-web.service outreachflow-worker.service
```

Configure Caddy (`/etc/caddy/Caddyfile` from `deploy/Caddyfile.example`, replacing `example.com` with your domain):

```sh
sudo cp /opt/outreachflow/deploy/Caddyfile.example /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

Run preflight:

```sh
sudo sh /opt/outreachflow/deploy/preflight.sh
```

## 7. Enable outbound sending

1. Sign in at `https://your-domain.com/login` with your admin email and password.
2. Add your sender inboxes and click **Test connection** on each one.
3. Set `OUTBOUND_SENDING_ENABLED=true` in `/etc/outreachflow/outreachflow.env` and restart both services:

```sh
sudo systemctl restart outreachflow-web.service outreachflow-worker.service
```

## 8. Backup & Restore

Create a backup (stops web and worker, runs `pg_dump`, and copies the env file):

```sh
sudo sh /opt/outreachflow/deploy/backup.sh /var/backups/outreachflow
```

Restore from a backup:

```sh
sudo systemctl stop outreachflow-worker.service outreachflow-web.service
set -a && . /etc/outreachflow/outreachflow.env && set +a
pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$DATABASE_URL" /var/backups/outreachflow/outreachflow-TIMESTAMP/outreachflow.dump
sudo systemctl start outreachflow-web.service outreachflow-worker.service
```
