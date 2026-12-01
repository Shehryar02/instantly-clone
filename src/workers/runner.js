import { getEnv } from '../lib/env.js';
import { runSchedulerTick } from '../lib/campaigns/scheduler.js';
import { runReplyBounceWorker } from '../lib/campaigns/reply-worker.js';
import { writeHeartbeat } from '../lib/campaigns/worker-state.js';

const SCHEDULER_INTERVAL_MS = 60_000;
const POLL_EVERY_N_TICKS = 2;

let tickCount = 0;
let isShuttingDown = false;
let schedulerBusy = false;
let pollBusy = false;

async function loop() {
  if (isShuttingDown) return;
  tickCount += 1;

  if (!schedulerBusy) {
    schedulerBusy = true;
    try {
      const stats = await runSchedulerTick();
      console.log(`[scheduler] ${new Date().toISOString()}`, JSON.stringify(stats));
      await writeHeartbeat('scheduler', stats || {});
    } catch (err) {
      console.error('[scheduler] error:', err);
      await writeHeartbeat('scheduler', {}, err instanceof Error ? err.message : 'Scheduler failed');
    } finally {
      schedulerBusy = false;
    }
  }

  if (tickCount % POLL_EVERY_N_TICKS === 0 && !pollBusy) {
    pollBusy = true;
    try {
      const pollStats = await runReplyBounceWorker();
      console.log(`[inbox-poll] ${new Date().toISOString()}`, JSON.stringify(pollStats));
      await writeHeartbeat('inbox_poll', pollStats || {});
    } catch (err) {
      console.error('[inbox-poll] error:', err);
      await writeHeartbeat('inbox_poll', {}, err instanceof Error ? err.message : 'Inbox poll failed');
    } finally {
      pollBusy = false;
    }
  }
}

getEnv();
console.log('OutreachFlow workers started (scheduler every 60s, inbox poll every 120s)...');
loop();
const timer = setInterval(loop, SCHEDULER_INTERVAL_MS);

function shutdown() {
  if (isShuttingDown) return;
  isShuttingDown = true;
  clearInterval(timer);
  console.log('Workers stopped cleanly.');
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
