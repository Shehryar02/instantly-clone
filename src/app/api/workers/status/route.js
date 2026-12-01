import { NextResponse } from 'next/server';
import { isHeartbeatStale, readHeartbeat } from '@/lib/campaigns/worker-state';

export async function GET() {
  const heartbeat = await readHeartbeat();
  return NextResponse.json({
    ok: true,
    stale: isHeartbeatStale(heartbeat, Date.now(), 20 * 60 * 1000),
    heartbeat,
  });
}
