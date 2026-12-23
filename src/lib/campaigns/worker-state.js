import { AsyncLocalStorage } from 'node:async_hooks';
import { Client } from 'pg';
import { getEnv } from '../env.js';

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

export async function acquireWorkerOwnership(options = {}) {
  const createClient = options.createClient || (() => new Client({ connectionString: getEnv().DATABASE_URL }));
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
  client.on('error', () => {
    if (!released) {
      console.error('PostgreSQL advisory lock connection lost. Stopping worker.');
      process.exit(1);
    }
  });

  const lease = {
    mechanism: 'pg_advisory_lock',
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

export async function withWorkerLock(repo, operation) {
  const isMemory = Boolean(repo?.tables && !repo?._prisma && typeof repo?.prisma === 'undefined');
  const key = isMemory ? repo : MUTATION_LOCK_KEY;
  if (context.getStore()?.has(key)) return operation();

  if (isMemory) {
    if (memoryBusy.has(repo)) return { busy: true };
    memoryBusy.add(repo);
    try {
      return await context.run(new Set([...(context.getStore() || []), key]), operation);
    } finally {
      memoryBusy.delete(repo);
    }
  }

  // DatabaseRepository: acquire session-level PostgreSQL advisory lock so concurrent
  // web/worker mutations serialize and immediately return { busy: true } on contention.
  const client = new Client({ connectionString: getEnv().DATABASE_URL });
  await client.connect();
  let acquired = false;
  try {
    const res = await client.query('SELECT pg_try_advisory_lock(hashtext($1)) AS acquired', [MUTATION_LOCK_KEY]);
    acquired = Boolean(res.rows?.[0]?.acquired);
    if (!acquired) return { busy: true };
    return await context.run(new Set([...(context.getStore() || []), key]), operation);
  } finally {
    if (acquired) {
      await client.query('SELECT pg_advisory_unlock(hashtext($1))', [MUTATION_LOCK_KEY]).catch(() => {});
    }
    await client.end().catch(() => {});
  }
}

let heartbeatQueue = Promise.resolve();
export function writeHeartbeat(section, stats = {}, error = '', repo = null) {
  const write = async () => {
    const at = new Date().toISOString();
    const isMemory = Boolean(repo?.tables) || process.env.NODE_ENV === 'test' || process.env.OUTREACH_TEST_MODE === '1';
    if (isMemory && !repo?._prisma) {
      const current = testHeartbeat ? { ...testHeartbeat } : {};
      current.updated_at = at;
      current.mode = workerMode();
      current.pid = process.pid;
      current.last_error = error ? 'Worker operation failed; inspect the restricted service log.' : '';
      current[section] = { at, ...stats, error: current.last_error };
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
    current.last_error = error ? 'Worker operation failed; inspect the restricted service log.' : '';
    current[section] = { at, ...stats, error: current.last_error };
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
