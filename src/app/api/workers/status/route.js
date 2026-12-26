import { NextResponse } from 'next/server.js';
import { getHeartbeatLoopHealth, isHeartbeatStale, readHeartbeat, workerMode } from '../../../../lib/campaigns/worker-state.js';
import { outboundSendingEnabled } from '../../../../lib/campaigns/sending-policy.js';

export async function GET() {
  let heartbeat = null;
  let persistentStateReady = true;
  try {
    heartbeat = await readHeartbeat();
  } catch {
    persistentStateReady = false;
    heartbeat = null;
  }
  const nowMs = Date.now();
  const loopHealth = getHeartbeatLoopHealth(heartbeat, nowMs);
  const heartbeatStale = isHeartbeatStale(heartbeat, nowMs, 3 * 60 * 1000);
  return NextResponse.json({
    ok: true,
    mode: workerMode(),
    manualExecutionEnabled: workerMode() !== 'standalone',
    outboundSendingEnabled: outboundSendingEnabled(),
    persistentStateReady,
    schedulerStale: loopHealth.schedulerStale,
    pollStale: loopHealth.pollStale,
    stale:
      !persistentStateReady ||
      (workerMode() === 'standalone' && heartbeat?.process?.running === false) ||
      heartbeatStale ||
      loopHealth.schedulerStale ||
      loopHealth.pollStale,
    heartbeat,
  });
}
