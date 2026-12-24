import crypto from 'node:crypto';
import { NextResponse } from 'next/server.js';
import { ZodError } from 'zod';

export function makeRequestId() {
  return crypto.randomUUID().slice(0, 8);
}

function sanitizeLogMessage(err) {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown error');
  return raw.replace(/(password|token|secret|key|authorization)\s*[:=]\s*\S+/gi, '$1=[REDACTED]');
}

export function apiError(code, message, status = 400, fields, requestId = makeRequestId()) {
  const error = { code, message, requestId };
  if (fields) error.fields = fields;
  return NextResponse.json(
    { ok: false, error },
    { status, headers: { 'x-request-id': requestId } }
  );
}

export function apiFailure(error, fallback = 'Request failed', requestId = makeRequestId()) {
  if (error instanceof ZodError) {
    return apiError(
      'validation',
      'Invalid input',
      400,
      error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
      requestId
    );
  }
  if (error?.code === 'preflight') {
    return apiError('preflight', error.message, 422, error.fields || [], requestId);
  }
  const message = error instanceof Error ? error.message : fallback;
  const lower = message.toLowerCase();
  if (lower.includes('not found')) return apiError('not_found', message, 404, undefined, requestId);
  if (lower.includes('unauthorized') || lower.includes('sign in')) {
    return apiError('unauthorized', message, 401, undefined, requestId);
  }
  if (lower.includes('in progress') || lower.includes('worker')) {
    return apiError('conflict', message, 409, undefined, requestId);
  }

  // Server-side log with requestId, never leaking internals or secrets to clients
  if (process.env.NODE_ENV !== 'test') {
    console.error(`[api:${requestId}]`, sanitizeLogMessage(error));
  }
  return apiError('bad_request', message, 400, undefined, requestId);
}

export function withApiHandler(handler, { schema, fallback = 'Request failed' } = {}) {
  return async (req, context) => {
    const requestId = makeRequestId();
    try {
      const body = schema ? schema.parse(await readJson(req)) : undefined;
      return await handler(req, { ...(context || {}), body, requestId });
    } catch (error) {
      return apiFailure(error, fallback, requestId);
    }
  };
}

export function busyResponse() {
  return apiError('conflict', 'A worker or another change is in progress. Please retry.', 409);
}

export async function readJson(req) {
  try {
    return await req.json();
  } catch {
    return {};
  }
}
