import { NextResponse } from 'next/server';
import { apiFailure } from '@/lib/api/http';
import { verifyCronAuth } from '@/lib/api/auth';
import { runReplyBounceWorker } from '@/lib/campaigns/reply-worker';
import { writeHeartbeat } from '@/lib/campaigns/worker-state';

async function handle(req) {
  const denied = verifyCronAuth(req);
  if (denied) return denied;

  try {
    const stats = await runReplyBounceWorker();
    await writeHeartbeat('inbox_poll', stats || {});
    return NextResponse.json({ ok: true, stats });
  } catch (error) {
    await writeHeartbeat('inbox_poll', {}, error instanceof Error ? error.message : 'Inbox poll worker failed');
    return apiFailure(error, 'Inbox poll worker failed');
  }
}

export const GET = handle;
export const POST = handle;
