import { denyHttpWorker } from '../../../../lib/api/auth.js';
import { NextResponse } from 'next/server.js';
import { apiFailure } from '../../../../lib/api/http.js';
import { verifyCronAuth } from '../../../../lib/api/auth.js';
import { runReplyBounceWorker } from '../../../../lib/campaigns/reply-worker.js';
import { writeHeartbeat } from '../../../../lib/campaigns/worker-state.js';

async function handle(req) {
  const disabled = denyHttpWorker();
  if (disabled) return disabled;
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

export function GET() { return NextResponse.json({ ok: false, error: { code: 'method_not_allowed', message: 'Use POST' } }, { status: 405, headers: { Allow: 'POST' } }); }
export const POST = handle;
