import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiFailure, readJson } from '@/lib/api/http';
import { runSchedulerTick } from '@/lib/campaigns/scheduler';
import { runReplyBounceWorker } from '@/lib/campaigns/reply-worker';
import { writeHeartbeat } from '@/lib/campaigns/worker-state';

const bodySchema = z.object({
  worker: z.enum(['scheduler', 'inbox-poll', 'poll']),
});

export async function POST(req) {
  try {
    const body = bodySchema.parse(await readJson(req));
    if (body.worker === 'scheduler') {
      const stats = await runSchedulerTick({ baseUrl: new URL(req.url).origin });
      await writeHeartbeat('scheduler', stats || {});
      return NextResponse.json({ ok: true, stats });
    }
    const stats = await runReplyBounceWorker();
    await writeHeartbeat('inbox_poll', stats || {});
    return NextResponse.json({ ok: true, stats });
  } catch (error) {
    if (error?.name === 'ZodError') return apiFailure(error);
    const message = error instanceof Error ? error.message : 'Worker failed';
    await writeHeartbeat('manual', {}, message);
    return apiError('worker_failed', message, 500);
  }
}
