import { NextResponse } from 'next/server.js';
import { isHeartbeatStale, readHeartbeat, workerMode } from '../../../../lib/campaigns/worker-state.js';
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
  return NextResponse.json({
    ok: true,
    mode: workerMode(),
    manualExecutionEnabled: workerMode() !== 'standalone',
    outboundSendingEnabled: outboundSendingEnabled(),
    persistentStateReady,
    stale: !persistentStateReady || (workerMode() === 'standalone' && heartbeat?.process?.running === false) || isHeartbeatStale(heartbeat, Date.now(), 3 * 60 * 1000),
    heartbeat,
  });
}
