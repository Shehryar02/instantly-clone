import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const running = new WeakSet();
const memoryClaims = new WeakMap();
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');

async function stateDirectory() {
  if (process.env.NODE_ENV === 'production' && !process.env.WORKER_STATE_DIR) {
    throw new Error('WORKER_STATE_DIR must point to persistent shared storage before running workers in production.');
  }
  const dir = path.resolve(/* turbopackIgnore: true */ process.env.WORKER_STATE_DIR || '.runtime');
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

// All worker processes that share a spreadsheet must also share this directory.
// Locks never expire automatically: a crashed worker cannot silently permit a duplicate send.
export async function withWorkerLock(repo, operation) {
  if (running.has(repo)) return { busy: true };
  running.add(repo);
  let file;
  let handle;
  try {
    if (!repo.tables) {
      file = path.join(await stateDirectory(), `worker-${hash(process.env.GOOGLE_SHEETS_SPREADSHEET_ID || 'default')}.lock`);
      try { handle = await fs.open(/* turbopackIgnore: true */ file, 'wx'); }
      catch (err) {
        if (err.code !== 'EEXIST') throw err;
        if (!(await lockIsStale(file))) throw new Error('Another worker is active, or a previous worker needs recovery. Check the worker lock before retrying.');
        await fs.unlink(file).catch(() => {});
        handle = await fs.open(/* turbopackIgnore: true */ file, 'wx');
      }
      await handle.writeFile(JSON.stringify({ pid: process.pid, started_at: new Date().toISOString() }));
    }
    return await operation();
  } finally {
    if (handle) { await handle.close(); await fs.unlink(file); }
    running.delete(repo);
  }
}

const HEARTBEAT_FILE = 'worker-heartbeat.json';
const LOCK_MAX_AGE_MS = 15 * 60 * 1000;

async function lockIsStale(file) {
  try {
    const data = JSON.parse(await fs.readFile(file, 'utf8'));
    const started = new Date(data.started_at).getTime();
    if (!Number.isFinite(started) || Date.now() - started > LOCK_MAX_AGE_MS) return true;
    if (!data.pid) return true;
    try {
      process.kill(data.pid, 0);
      return false;
    } catch {
      return true;
    }
  } catch {
    return true;
  }
}

export async function writeHeartbeat(section, stats = {}, error = '') {
  try {
    const file = path.join(await stateDirectory(), HEARTBEAT_FILE);
    let current = {};
    try { current = JSON.parse(await fs.readFile(file, 'utf8')); } catch { current = {}; }
    const at = new Date().toISOString();
    current.updated_at = at;
    current.last_error = error || '';
    current[section] = { at, ...stats, error: error || '' };
    await fs.writeFile(file, JSON.stringify(current));
  } catch {
    // A heartbeat failure must not stop sending.
  }
}

export async function readHeartbeat() {
  try {
    const file = path.join(await stateDirectory(), HEARTBEAT_FILE);
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

export function isHeartbeatStale(heartbeat, now = Date.now(), maxAgeMs = 3 * 60 * 1000) {
  const at = heartbeat?.updated_at;
  if (!at) return true;
  const time = new Date(at).getTime();
  return !Number.isFinite(time) || now - time > maxAgeMs;
}

export async function claimDelivery(repo, key) {
  if (repo.tables) {
    let claims = memoryClaims.get(repo);
    if (!claims) { claims = new Set(); memoryClaims.set(repo, claims); }
    if (claims.has(key)) return null;
    claims.add(key);
    return async () => { claims.delete(key); };
  }
  const file = path.join(await stateDirectory(), `delivery-${hash(key)}.json`);
  let handle;
  try { handle = await fs.open(/* turbopackIgnore: true */ file, 'wx'); }
  catch (err) { if (err.code === 'EEXIST') return null; throw err; }
  try { await handle.writeFile(JSON.stringify({ key, started_at: new Date().toISOString() })); await handle.sync(); }
  finally { await handle.close(); }
  return async () => { await fs.unlink(file); };
}
