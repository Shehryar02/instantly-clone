import { NextResponse } from 'next/server';
import { verifyCronAuth } from '@/lib/api/auth';
import { runReplyBounceWorker } from '@/lib/campaigns/reply-worker';

async function handle(req) {
  const denied = verifyCronAuth(req);
  if (denied) return denied;

  try {
    const stats = await runReplyBounceWorker();
    return NextResponse.json({ ok: true, stats });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Inbox poll worker failed' },
      { status: 500 }
    );
  }
}

export const GET = handle;
export const POST = handle;
