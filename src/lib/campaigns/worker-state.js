import { AsyncLocalStorage } from 'node:async_hooks';
import { Client } from 'pg';
import { getEnv } from '../env.js';
import { redactSecrets } from '../engine-errors.js';

const context = new AsyncLocalStorage();
const memoryBusy = new WeakSet();
let ownerLease = null;
let shutdownRequested = false;
let testHeartbeat = null;

const WORKER_OWNER_LOCK_KEY = 'outreachflow_standalone_worker';
const MUTATION_LOCK_KEY = 'outreachflow_mutation_lock';

export function workerMode() {
  const mode = process.env.WORKER_MODE || (process.env.NODE_ENV === 'production' ? 'standalone' : 'development');
  if (!['standalone', 'http', 'development'].includes(mode)) throw new Error('Invalid WORKER_MODE');
  if (process.env.NODE_ENV === 'production' && mode === 'development') throw new Error('Development worker mode is forbidden in production');
  return mode;
}

export function assertWorkerExecutionAllowed() {
  if (shutdownRequested) throw new Error('Worker is shutting down');
  if (process.env.NODE_ENV === 'production' && workerMode() === 'standalone' && !ownerLease) {
    throw new Error('Standalone production execution requires dedicated worker ownership');
  }
}

export function requestWorkerShutdown() { shutdownRequested = true; }
export function resetWorkerShutdownForTests() { shutdownRequested = false; }
export function workerIsStopping() { return shutdownRequested; }

export const PG_LOCK_CLIENT_OPTIONS = {
  keepAlive: true,
  keepAliveInitialDelayMillis: 10_000,
  connectionTimeoutMillis: 10_000,
};

function sleepMs(ms) {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    t.unref?.();
  });
}

export async function acquireWorkerOwnership(options = {}) {
  const createClient =
    options.createClient ||
    (() =>
      new Client({
        connectionString: getEnv().DATABASE_URL,
        ...PG_LOCK_CLIENT_OPTIONS,
      }));
  const onLeaseLost =
    options.onLeaseLost ||
    ((reason) => {
      console.error(`PostgreSQL advisory lock connection lost (${reason}). Stopping worker.`);
      process.exit(1);
    });

  const client = createClient();
  await client.connect();
  try {
    const res = await client.query('SELECT pg_try_advisory_lock(hashtext($1)) AS acquired', [WORKER_OWNER_LOCK_KEY]);
    const acquired = Boolean(res.rows?.[0]?.acquired);
    if (!acquired) {
      await client.end().catch(() => {});
      throw new Error('A standalone worker already owns this database');
    }
  } catch (error) {
    await client.end().catch(() => {});
    throw error;
  }

  let released = false;
  let lostNotified = false;
  const handleDisconnect = (reason) => {
    if (released || lostNotified) return;
    lostNotified = true;
    if (ownerLease === lease) ownerLease = null;
    onLeaseLost(reason);
  };

  client.on?.('error', () => handleDisconnect('connection error'));
  client.on?.('end', () => handleDisconnect('connection closed'));

  const lease = {
    mechanism: 'pg_advisory_lock',
    async verify() {
      if (released) throw new Error('Worker ownership lease has already been released');
      try {
        await client.query('SELECT 1');
        return true;
      } catch (err) {
        handleDisconnect('health check failed');
        throw err;
      }
    },
    async release() {
      if (released) return;
      released = true;
      if (ownerLease === lease) ownerLease = null;
      await client.query('SELECT pg_advisory_unlock(hashtext($1))', [WORKER_OWNER_LOCK_KEY]).catch(() => {});
      await client.end().catch(() => {});
    },
  };
  ownerLease = lease;
  return lease;
}

export async function withWorkerLock(repo, operation, options = {}) {
  const isMemory = Boolean(repo?.tables && !repo?._prisma && typeof repo?.prisma === 'undefined');
  const key = isMemory ? repo : MUTATION_LOCK_KEY;
  if (context.getStore()?.has(key)) return operation();

  const waitMs = Math.max(0, Number(options.waitMs || 0));
  const pollIntervalMs = Math.max(10, Number(options.pollIntervalMs || 150));
  const deadline = waitMs > 0 ? Date.now() + waitMs : 0;

  if (isMemory) {
    while (memoryBusy.has(repo)) {
      if (!deadline || Date.now() >= deadline) return { busy: true };
      await sleepMs(Math.min(pollIntervalMs, Math.max(10, deadline - Date.now())));
    }
    memoryBusy.add(repo);
    try {
      return await context.run(new Set([...(context.getStore() || []), key]), operation);
    } finally {
      memoryBusy.delete(repo);
    }
  }

  // DatabaseRepository: acquire session-level PostgreSQL advisory lock so concurrent
  // web/worker mutations serialize and optionally wait briefly before returning { busy: true }.
  const createClient =
    options.createClient ||
    (() =>
      new Client({
        connectionString: getEnv().DATABASE_URL,
        ...PG_LOCK_CLIENT_OPTIONS,
      }));
  const client = createClient();
  await client.connect();
  let acquired = false;
  try {
    while (true) {
      const res = await client.query('SELECT pg_try_advisory_lock(hashtext($1)) AS acquired', [MUTATION_LOCK_KEY]);
      acquired = Boolean(res.rows?.[0]?.acquired);
      if (acquired) break;
      if (!deadline || Date.now() >= deadline) return { busy: true };
      await sleepMs(Math.min(pollIntervalMs, Math.max(10, deadline - Date.now())));
    }
    return await context.run(new Set([...(context.getStore() || []), key]), operation);
  } finally {
    if (acquired) {
      await client.query('SELECT pg_advisory_unlock(hashtext($1))', [MUTATION_LOCK_KEY]).catch(() => {});
    }
    await client.end().catch(() => {});
  }
}

function sanitizeHeartbeatError(error) {
  if (!error) return '';
  const cleaned = redactSecrets(error);
  return cleaned.slice(0, 500);
}

let heartbeatQueue = Promise.resolve();
export function writeHeartbeat(section, stats = {}, error = '', repo = null) {
  const write = async () => {
    const at = new Date().toISOString();
    const safeError = sanitizeHeartbeatError(error);
    const isMemory = Boolean(repo?.tables) || process.env.NODE_ENV === 'test' || process.env.OUTREACH_TEST_MODE === '1';
    if (isMemory && !repo?._prisma) {
      const current = testHeartbeat ? { ...testHeartbeat } : {};
      current.updated_at = at;
      current.mode = workerMode();
      current.pid = process.pid;
      if (section !== 'process' || safeError) {
        current.last_error = safeError;
      }
      current[section] = { at, ...stats, error: safeError };
      testHeartbeat = current;
      return;
    }

    const { getPrismaClient } = await import('../db/client.js');
    const prisma = repo?._prisma || getPrismaClient();
    const existing = await prisma.workerState.findUnique({ where: { id: 'heartbeat' } });
    const current = existing?.payload_json && typeof existing.payload_json === 'object'
      ? { ...existing.payload_json }
      : {};
    current.updated_at = at;
    current.mode = workerMode();
    current.pid = process.pid;
    if (section !== 'process' || safeError) {
      current.last_error = safeError;
    }
    current[section] = { at, ...stats, error: safeError };
    await prisma.workerState.upsert({
      where: { id: 'heartbeat' },
      create: { id: 'heartbeat', updated_at: at, payload_json: current },
      update: { updated_at: at, payload_json: current },
    });
  };
  const result = heartbeatQueue.then(write);
  heartbeatQueue = result.catch(() => {});
  return result;
}

export async function readHeartbeat(repo = null) {
  if (process.env.NODE_ENV === 'test' || process.env.OUTREACH_TEST_MODE === '1') {
    return testHeartbeat;
  }
  try {
    const { getPrismaClient } = await import('../db/client.js');
    const prisma = repo?._prisma || getPrismaClient();
    const row = await prisma.workerState.findUnique({ where: { id: 'heartbeat' } });
    return row?.payload_json || null;
  } catch {
    return null;
  }
}

export function resetHeartbeatForTests() {
  testHeartbeat = null;
}

export function isHeartbeatStale(heartbeat, now = Date.now(), maxAgeMs = 3 * 60 * 1000) {
  const time = new Date(heartbeat?.updated_at || '').getTime();
  return !Number.isFinite(time) || now - time > maxAgeMs;
}

/**
 * Checks whether the scheduler or inbox-poll loop has stalled even when the
 * 30s `process` pulse keeps `heartbeat.updated_at` fresh.
 */
export function getHeartbeatLoopHealth(
  heartbeat,
  now = Date.now(),
  { schedulerMaxAgeMs = 5 * 60 * 1000, pollMaxAgeMs = 10 * 60 * 1000 } = {}
) {
  if (!heartbeat || typeof heartbeat !== 'object') {
    return { schedulerStale: false, pollStale: false, schedulerAgeMs: null, pollAgeMs: null };
  }

  const startedAtMs = Date.parse(heartbeat.process?.started_at || '');
  const processRunning = heartbeat.process?.running === true;

  const schedulerAtMs = Date.parse(heartbeat.scheduler?.at || '');
  let schedulerAgeMs = null;
  let schedulerStale = false;
  if (Number.isFinite(schedulerAtMs)) {
    schedulerAgeMs = Math.max(0, now - schedulerAtMs);
    schedulerStale = schedulerAgeMs > schedulerMaxAgeMs;
  } else if (processRunning && Number.isFinite(startedAtMs)) {
    schedulerAgeMs = Math.max(0, now - startedAtMs);
    schedulerStale = schedulerAgeMs > schedulerMaxAgeMs;
  }

  const pollAtMs = Date.parse(heartbeat.inbox_poll?.at || '');
  let pollAgeMs = null;
  let pollStale = false;
  if (Number.isFinite(pollAtMs)) {
    pollAgeMs = Math.max(0, now - pollAtMs);
    pollStale = pollAgeMs > pollMaxAgeMs;
  } else if (processRunning && Number.isFinite(startedAtMs)) {
    pollAgeMs = Math.max(0, now - startedAtMs);
    pollStale = pollAgeMs > pollMaxAgeMs;
  }

  return { schedulerStale, pollStale, schedulerAgeMs, pollAgeMs };
}
