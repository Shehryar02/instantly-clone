import { NextResponse } from 'next/server.js';
import { ZodError } from 'zod';

export function apiError(code, message, status = 400, fields) {
  const error = { code, message };
  if (fields) error.fields = fields;
  return NextResponse.json({ ok: false, error }, { status });
}

export function apiFailure(error, fallback = 'Request failed') {
  if (error instanceof ZodError) {
    return apiError(
      'validation',
      'Invalid input',
      400,
      error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }))
    );
  }
  if (error?.code === 'preflight') {
    return apiError('preflight', error.message, 422, error.fields || []);
  }
  const message = error instanceof Error ? error.message : fallback;
  const lower = message.toLowerCase();
  if (lower.includes('not found')) return apiError('not_found', message, 404);
  if (lower.includes('unauthorized') || lower.includes('sign in')) return apiError('unauthorized', message, 401);
  if (lower.includes('in progress') || lower.includes('worker')) return apiError('conflict', message, 409);
  return apiError('bad_request', message, 400);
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
