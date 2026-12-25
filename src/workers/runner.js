import { pathToFileURL } from 'node:url';
import { getEnv } from '../lib/env.js';
import { runSchedulerTick } from '../lib/campaigns/scheduler.js';
import { runReplyBounceWorker } from '../lib/campaigns/reply-worker.js';
import { acquireWorkerOwnership, writeHeartbeat, requestWorkerShutdown, workerMode } from '../lib/campaigns/worker-state.js';
import { outboundSendingEnabled } from '../lib/campaigns/sending-policy.js';
import { resolvePublicAppUrl } from '../lib/app-url.js';
import { getSharedRepository } from '../lib/db/repository.js';
import { evaluateSystemAlerts } from '../lib/monitoring/health-monitor.js';

export function createWorkerLoop({ scheduler = runSchedulerTick, poll = runReplyBounceWorker, heartbeat = writeHeartbeat, monitor = null, clock = Date.now } = {}) {
  let active = null, stopping = false, lastPoll = -Infinity;
  async function cycle() {
    if (stopping || active) return;
    active = (async () => {
      for (const [section, operation] of [['scheduler', scheduler], ['inbox_poll', poll]]) {
        if (stopping) break;
        if (section === 'inbox_poll' && clock() - lastPoll < 120_000) continue;
        if (section === 'inbox_poll') lastPoll = clock();
        const started = clock();
        try {
          const stats = await operation();
          await heartbeat(section, { ...(stats || {}), durationMs: Math.max(0, clock() - started) });
        } catch {
          console.error(`[${section}] operation failed; no automatic replay of uncertain deliveries`);
          await heartbeat(section, { durationMs: Math.max(0, clock() - started) }, 'Operation failed').catch(() => {});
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
  await writeHeartbeat('process', { running: true, outboundSendingEnabled: outboundSendingEnabled() });
  const worker = createWorkerLoop({
    scheduler: () => runSchedulerTick({ baseUrl: process.env.NEXT_PUBLIC_APP_URL }),
    monitor: async () => {
      const repo = getSharedRepository();
      await evaluateSystemAlerts(repo);
    },
  });
  let stopping = false;
  const timer = setInterval(() => worker.cycle(), 60_000);
  const pulse = setInterval(() => writeHeartbeat('process', { running: true, outboundSendingEnabled: outboundSendingEnabled() }).catch(() => {}), 30_000);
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
    if (err?.code === 'INVALID_PUBLIC_APP_URL') {
      console.error(`Worker startup blocked: ${err.message}`);
    } else {
      console.error('Worker startup failed; verify configuration and persistent lock ownership');
    }
    process.exitCode = 1;
  });
}
