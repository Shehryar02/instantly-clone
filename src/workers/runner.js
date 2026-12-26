import { pathToFileURL } from 'node:url';
import { getEnv } from '../lib/env.js';
import { runSchedulerTick } from '../lib/campaigns/scheduler.js';
import { runReplyBounceWorker } from '../lib/campaigns/reply-worker.js';
import { acquireWorkerOwnership, writeHeartbeat, requestWorkerShutdown, workerMode } from '../lib/campaigns/worker-state.js';
import { outboundSendingEnabled } from '../lib/campaigns/sending-policy.js';
import { resolvePublicAppUrl } from '../lib/app-url.js';
import { getSharedRepository } from '../lib/db/repository.js';
import { evaluateSystemAlerts } from '../lib/monitoring/health-monitor.js';
import { formatEngineError } from '../lib/engine-errors.js';

export function createWorkerLoop({ scheduler = runSchedulerTick, poll = runReplyBounceWorker, heartbeat = writeHeartbeat, monitor = null, verifyLease = null, clock = Date.now } = {}) {
  let active = null, stopping = false, lastPoll = -Infinity;
  async function cycle() {
    if (stopping || active) return;
    active = (async () => {
      if (verifyLease) {
        await verifyLease();
      }
      for (const [section, operation] of [['scheduler', scheduler], ['inbox_poll', poll]]) {
        if (stopping) break;
        if (section === 'inbox_poll' && clock() - lastPoll < 120_000) continue;
        if (section === 'inbox_poll') lastPoll = clock();
        const started = clock();
        try {
          const stats = await operation();
          const pollErr =
            section === 'inbox_poll' && Number(stats?.pollErrors || 0) > 0
              ? stats.pollErrorDetails?.[0] || {
                  code: 'POLL_FAILED',
                  message: `Reply and bounce polling failed for ${stats.pollErrors} mailbox(es). Open Inboxes, run Test connection, and check worker logs.`,
                }
              : null;
          await heartbeat(
            section,
            { ...(stats || {}), durationMs: Math.max(0, clock() - started), errorCode: pollErr?.code || '' },
            pollErr?.message || ''
          );
        } catch (err) {
          const formatted = formatEngineError(err, { section });
          console.error(`[${section}] (${formatted.code}) ${formatted.message}`);
          await heartbeat(
            section,
            { durationMs: Math.max(0, clock() - started), errorCode: formatted.code },
            formatted.message
          ).catch(() => {});
        }
      }
      if (!stopping && monitor) {
        try { await monitor(); } catch { /* monitoring never blocks worker */ }
      }
    })();
    try { await active; } finally { active = null; }
  }
  return { cycle, async stop(timeoutMs = 30_000) {
    stopping = true;
    requestWorkerShutdown();
    if (!active) return true;
    let timer;
    try { return await Promise.race([active.then(() => true), new Promise((resolve) => { timer = setTimeout(() => resolve(false), timeoutMs); })]); }
    finally { clearTimeout(timer); }
  } };
}

export async function main() {
  getEnv();
  if (workerMode() === 'http') throw new Error('Standalone runner cannot start in HTTP worker mode');
  const shutdownTimeout = Number(process.env.WORKER_SHUTDOWN_TIMEOUT_MS || 30_000);
  if (!Number.isInteger(shutdownTimeout) || shutdownTimeout < 1 || shutdownTimeout > 300_000) throw new Error('WORKER_SHUTDOWN_TIMEOUT_MS must be between 1 and 300000');
  const ownership = await acquireWorkerOwnership();
  if (!outboundSendingEnabled()) {
    console.log('Outbound sending is disabled. Reconciliation and inbox diagnostics still run.');
    try {
      resolvePublicAppUrl();
    } catch (err) {
      console.warn(`[config] ${err.message}`);
    }
  } else {
    resolvePublicAppUrl();
  }
  // Fail startup before scheduling any work if heartbeat storage is unavailable.
  const startedAt = new Date().toISOString();
  await writeHeartbeat('process', { running: true, started_at: startedAt, outboundSendingEnabled: outboundSendingEnabled() });
  const worker = createWorkerLoop({
    scheduler: () => runSchedulerTick({ baseUrl: process.env.NEXT_PUBLIC_APP_URL }),
    verifyLease: () => ownership.verify(),
    monitor: async () => {
      const repo = getSharedRepository();
      await evaluateSystemAlerts(repo);
    },
  });
  let stopping = false;
  const timer = setInterval(() => worker.cycle(), 60_000);
  const pulse = setInterval(
    () => writeHeartbeat('process', { running: true, started_at: startedAt, outboundSendingEnabled: outboundSendingEnabled() }).catch(() => {}),
    30_000
  );
  const shutdown = async () => {
    if (stopping) return;
    stopping = true; clearInterval(timer); clearInterval(pulse);
    const finished = await worker.stop(shutdownTimeout);
    if (finished) { await writeHeartbeat('process', { running: false, outboundSendingEnabled: outboundSendingEnabled() }).catch(() => {}); await ownership.release(); process.exit(0); }
    // Process exit releases kernel ownership. Delivery journals stay on disk and are not resent.
    console.error('Shutdown deadline reached. Kernel ownership will release on exit. Unresolved delivery claims are retained.');
    process.exit(1);
  };
  process.once('SIGINT', shutdown); process.once('SIGTERM', shutdown);
  console.log('Standalone worker started; scheduler 60s, inbox poll 120s');
  await worker.cycle();
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    const formatted = formatEngineError(err);
    console.error(`Worker startup blocked (${formatted.code}): ${formatted.message}`);
    process.exitCode = 1;
  });
}
