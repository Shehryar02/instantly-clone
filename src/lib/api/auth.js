import { NextResponse } from 'next/server';

export function verifyCronAuth(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return null; // Open in local dev if CRON_SECRET is unset
  const authHeader = req.headers.get('authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const headerKey = req.headers.get('x-cron-secret') || '';
  if (bearer === secret || headerKey === secret) {
    return null;
  }
  return NextResponse.json({ error: 'Unauthorized worker trigger' }, { status: 401 });
}
