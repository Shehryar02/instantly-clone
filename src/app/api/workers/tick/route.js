import { NextResponse } from 'next/server';
import { apiFailure } from '@/lib/api/http';
import { verifyCronAuth } from '@/lib/api/auth';
import { runSchedulerTick } from '@/lib/campaigns/scheduler';
import { runReplyBounceWorker } from '@/lib/campaigns/reply-worker';
import { writeHeartbeat } from '@/lib/campaigns/worker-state';

export const maxDuration = 60;

async function handle(req) {
  const denied = verifyCronAuth(req);
  if (denied) return denied;

  try {
    const baseUrl = new URL(req.url).origin;
    const stats = await runSchedulerTick({ baseUrl });
    await writeHeartbeat('scheduler', stats || {});
    const poll = await runReplyBounceWorker();
    await writeHeartbeat('inbox_poll', poll || {});
    return NextResponse.json({ ok: true, stats, poll });
  } catch (error) {
    await writeHeartbeat('scheduler', {}, error instanceof Error ? error.message : 'Worker tick failed');
    return apiFailure(error, 'Worker tick failed');
  }
}

export const GET = handle;
export const POST = handle;
