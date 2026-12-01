import { NextResponse } from 'next/server.js';
import { getEnv } from '../env.js';

export function verifyCronAuth(req) {
  let secret = '';
  try {
    secret = getEnv().CRON_SECRET;
  } catch {
    secret = '';
  }
  if (!secret) {
    return NextResponse.json(
      { ok: false, error: { code: 'unauthorized', message: 'CRON_SECRET is not configured' } },
      { status: 401 }
    );
  }
  const authHeader = req.headers.get('authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const headerKey = req.headers.get('x-cron-secret') || '';
  if (bearer === secret || headerKey === secret) return null;
  return NextResponse.json(
    { ok: false, error: { code: 'unauthorized', message: 'Unauthorized worker trigger' } },
    { status: 401 }
  );
}
