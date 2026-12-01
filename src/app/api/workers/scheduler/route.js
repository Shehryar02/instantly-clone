import { NextResponse } from 'next/server';
import { apiFailure } from '@/lib/api/http';
import { verifyCronAuth } from '@/lib/api/auth';
import { runSchedulerTick } from '@/lib/campaigns/scheduler';
import { writeHeartbeat } from '@/lib/campaigns/worker-state';

async function handle(req) {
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

export const GET = handle;
export const POST = handle;
