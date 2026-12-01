import { NextResponse } from 'next/server';
import { z } from 'zod';
import { clearLoginFailures, loginRateLimited, recordLoginFailure } from '@/lib/auth/login-limit';
import { sessionCookieOptions, signSession, verifyAdminPassword } from '@/lib/auth/session';
import { apiError, apiFailure, readJson } from '@/lib/api/http';
import { getEnv } from '@/lib/env';

const loginSchema = z.object({
  password: z.string().min(1),
});

function clientIp(req) {
  const forwarded = req.headers.get('x-forwarded-for') || '';
  return forwarded.split(',')[0].trim() || req.headers.get('x-real-ip') || 'local';
}

export async function POST(req) {
  try {
    getEnv();
    const ip = clientIp(req);
    if (loginRateLimited(ip)) {
      return apiError('rate_limited', 'Too many sign-in attempts. Try again in 15 minutes.', 429);
    }
    const body = loginSchema.parse(await readJson(req));
    if (!verifyAdminPassword(body.password)) {
      recordLoginFailure(ip);
      return apiError('unauthorized', 'Incorrect password', 401);
    }
    clearLoginFailures(ip);
    const response = NextResponse.json({ ok: true });
    response.cookies.set('of_session', signSession(), sessionCookieOptions());
    return response;
  } catch (error) {
    return apiFailure(error, 'Sign-in failed');
  }
}
