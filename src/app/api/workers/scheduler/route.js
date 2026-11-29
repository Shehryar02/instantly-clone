import { NextResponse } from 'next/server';
import { verifyCronAuth } from '@/lib/api/auth';
import { runSchedulerTick } from '@/lib/campaigns/scheduler';

async function handle(req) {
  const denied = verifyCronAuth(req);
  if (denied) return denied;

  try {
    const baseUrl = new URL(req.url).origin;
    const stats = await runSchedulerTick({ baseUrl });
    return NextResponse.json({ ok: true, stats });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Scheduler tick failed' },
      { status: 500 }
    );
  }
}

export const GET = handle;
export const POST = handle;
