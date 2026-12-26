import crypto from 'node:crypto';
import { NextResponse } from 'next/server.js';
import { ZodError } from 'zod';
import {
  formatEngineError,
  isDatabaseConnectivityError,
  isWorkspaceBusyError,
  redactSecrets,
} from '../engine-errors.js';

export function makeRequestId() {
  return crypto.randomUUID().slice(0, 8);
}

function sanitizeLogMessage(err) {
  return redactSecrets(err) || 'Unknown error';
}

export function apiError(code, message, status = 400, fields, requestId = makeRequestId()) {
  const error = { code, message: redactSecrets(message) || 'Request failed', requestId };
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
  if (error?.code === 'INVALID_PUBLIC_APP_URL') {
    return apiError('INVALID_PUBLIC_APP_URL', error.message, 400, undefined, requestId);
  }
  if (error?.code === 'SENDING_DISABLED') {
    return apiError('SENDING_DISABLED', error.message, 400, undefined, requestId);
  }
  if (error?.code === 'RECIPIENT_NOT_ALLOWED') {
    return apiError('RECIPIENT_NOT_ALLOWED', error.message, 400, undefined, requestId);
  }
  if (error?.code === 'RECONCILIATION_BLOCKED') {
    const formatted = formatEngineError(error);
    return apiError('RECONCILIATION_BLOCKED', formatted.message, 409, undefined, requestId);
  }
  if (isWorkspaceBusyError(error)) {
    const formatted = formatEngineError(error);
    return apiError('conflict', formatted.message, 409, undefined, requestId);
  }
  if (isDatabaseConnectivityError(error)) {
    const formatted = formatEngineError(error);
    if (process.env.NODE_ENV !== 'test') {
      console.error(`[api:${requestId}]`, sanitizeLogMessage(error));
    }
    return apiError('database', formatted.message, 503, undefined, requestId);
  }
  const message = error instanceof Error ? redactSecrets(error.message) : redactSecrets(fallback);
  const lower = message.toLowerCase();
  if (lower.includes('not found')) return apiError('not_found', message, 404, undefined, requestId);
  if (lower.includes('unauthorized') || lower.includes('sign in')) {
    return apiError('unauthorized', message, 401, undefined, requestId);
  }
  if (lower.includes('in progress') || lower.includes('already owns this database')) {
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
  return apiError(
    'conflict',
    'This action could not run right now because the background worker or another change is in progress. Wait a few seconds and retry.',
    409
  );
}

export async function readJson(req) {
  try {
    return await req.json();
  } catch {
    return {};
  }
}
