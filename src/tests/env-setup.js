import net from 'node:net';
import tls from 'node:tls';
import http from 'node:http';
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';
const originalSocketConnect = net.Socket.prototype.connect;
const blocked = () => { throw new Error('TEST_NETWORK_BLOCKED: use an injected fake provider'); };
net.connect = net.createConnection = blocked;
net.Socket.prototype.connect = blocked;
tls.connect = blocked;
http.request = http.get = https.request = https.get = blocked;
globalThis.fetch = blocked;
syncBuiltinESMExports();
process.env.NODE_ENV = 'test';
process.env.OUTREACH_TEST_MODE = '1';
for (const key of ['GOOGLE_OAUTH_CLIENT_ID','GOOGLE_OAUTH_CLIENT_SECRET','GOOGLE_OAUTH_CLIENT_SECRET_FILE','WORKER_STATE_DIR','WORKER_MODE','VERCEL','UNSUBSCRIBE_PREVIOUS_SECRET','CREDENTIALS_ENCRYPTED_ONLY','TRUST_PROXY_HEADERS','SEND_ALLOWLIST']) delete process.env[key];
process.env.CRON_SECRET = 'cron-secret-test-value-0001';
process.env.UNSUBSCRIBE_SECRET = 'unsubscribe-secret-test-value-0002';
process.env.CREDENTIALS_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.SESSION_SECRET = 'session-secret-test-value-0003';
process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:5432/outreachflow_test';
delete process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
delete process.env.GOOGLE_PRIVATE_KEY;
delete process.env.GOOGLE_SHEETS_SPREADSHEET_ID;

export function allowBuildLoopbackIPC() {
  net.Socket.prototype.connect = function (...args) {
    const input = Array.isArray(args[0]) ? args[0] : args;
    const options = input[0];
    const host = typeof options === 'object' ? options.host : (typeof input[1] === 'string' ? input[1] : undefined);
    if (host && !['localhost','127.0.0.1','::1'].includes(host)) return blocked();
    return originalSocketConnect.apply(this, args);
  };
  net.connect = net.createConnection = (...args) => new net.Socket().connect(...args);
  syncBuiltinESMExports();
}
