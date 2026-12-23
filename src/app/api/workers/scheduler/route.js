import { denyHttpWorker } from '../../../../lib/api/auth.js';
import { NextResponse } from 'next/server.js';
import { apiFailure } from '../../../../lib/api/http.js';
import { verifyCronAuth } from '../../../../lib/api/auth.js';
import { runSchedulerTick } from '../../../../lib/campaigns/scheduler.js';
import { writeHeartbeat } from '../../../../lib/campaigns/worker-state.js';

async function handle(req) {
  const disabled = denyHttpWorker();
  if (disabled) return disabled;
  const denied = verifyCronAuth(req);
  if (denied) return denied;

  try {
    const baseUrl = new URL(req.url).origin;
    const stats = await runSchedulerTick({ baseUrl });
    await writeHeartbeat('scheduler', stats || {});
    return NextResponse.json({ ok: true, stats });
  } catch (error) {
    await writeHeartbeat('scheduler', {}, error instanceof Error ? error.message : 'Scheduler tick failed');
    return apiFailure(error, 'Scheduler tick failed');
  }
}

export function GET() { return NextResponse.json({ ok: false, error: { code: 'method_not_allowed', message: 'Use POST' } }, { status: 405, headers: { Allow: 'POST' } }); }
export const POST = handle;
