import crypto from 'node:crypto';
import { workerMode } from '../campaigns/worker-state.js';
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
  const matches = (value) => { const a = Buffer.from(value); const b = Buffer.from(secret); return a.length === b.length && crypto.timingSafeEqual(a, b); };
  if (matches(bearer) || matches(headerKey)) return null;
  return NextResponse.json(
    { ok: false, error: { code: 'unauthorized', message: 'Unauthorized worker trigger' } },
    { status: 401 }
  );
}

export function denyHttpWorker() {
  if (workerMode() === "standalone") return NextResponse.json({ ok: false, error: { code: "standalone_worker", message: "HTTP worker execution is disabled; the standalone process owns execution." } }, { status: 409 });
  return null;
}
