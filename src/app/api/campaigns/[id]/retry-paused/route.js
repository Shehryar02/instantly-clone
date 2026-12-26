import { NextResponse } from 'next/server.js';
import { apiFailure, readJson } from '../../../../../lib/api/http.js';
import { retryPausedSchema } from '../../../../../lib/api/schemas.js';
import { retryPausedLeads } from '../../../../../lib/campaigns/service.js';

export async function handleRetryPaused(req, { params }, { retryFn = retryPausedLeads } = {}) {
  try {
    const { id } = await params;
    const body = retryPausedSchema.parse(await readJson(req));
    const result = await retryFn(id, body);

    if (result.retried_count === 0 && result.refused_count > 0) {
      const firstReason =
        result.refused[0]?.reason ||
        'Retry was blocked because one or more paused leads have uncertain, claimed, accepted, or already-committed deliveries. Verify your Sent folder and reconcile via npm run worker:recover before retrying.';
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: 'retry_refused',
            message: firstReason,
          },
          ...result,
        },
        { status: 409 }
      );
    }

    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return apiFailure(error, 'Failed to retry paused leads');
  }
}

export async function POST(req, context) {
  return handleRetryPaused(req, context);
}
