import { denyHttpWorker } from '../../../../lib/api/auth.js';
import { NextResponse } from 'next/server.js';
import { apiFailure } from '../../../../lib/api/http.js';
import { verifyCronAuth } from '../../../../lib/api/auth.js';
import { runSchedulerTick } from '../../../../lib/campaigns/scheduler.js';
import { runReplyBounceWorker } from '../../../../lib/campaigns/reply-worker.js';
import { writeHeartbeat } from '../../../../lib/campaigns/worker-state.js';

export const maxDuration = 60;

async function handle(req) {
  const disabled = denyHttpWorker();
  if (disabled) return disabled;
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

export function GET() { return NextResponse.json({ ok: false, error: { code: 'method_not_allowed', message: 'Use POST' } }, { status: 405, headers: { Allow: 'POST' } }); }
export const POST = handle;
