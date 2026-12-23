import { NextResponse } from 'next/server.js';
import { z } from 'zod';
import { clientIp, clearLoginFailures, loginRateLimited, recordLoginFailure } from '../../../../lib/auth/login-limit.js';
import { sessionCookieOptions, signSession, verifyDummyPassword, verifyPassword } from '../../../../lib/auth/session.js';
import { apiError, apiFailure, readJson } from '../../../../lib/api/http.js';
import { getEnv } from '../../../../lib/env.js';
import { getPrismaClient } from '../../../../lib/db/client.js';

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export async function handleLogin(req, { findUser } = {}) {
  try {
    getEnv();
    const ip = clientIp(req);
    if (loginRateLimited(ip)) {
      return apiError('rate_limited', 'Too many sign-in attempts. Try again in 15 minutes.', 429);
    }
    const body = loginSchema.parse(await readJson(req));
    const email = body.email.trim().toLowerCase();
    const lookup = findUser || ((e) => getPrismaClient().user.findUnique({ where: { email: e } }));
    const user = await lookup(email);
    const valid = user ? verifyPassword(body.password, user.password_hash) : (verifyDummyPassword(body.password), false);
    if (!valid || !user) {
      recordLoginFailure(ip);
      return apiError('unauthorized', 'Invalid email or password', 401);
    }
    clearLoginFailures(ip);
    const response = NextResponse.json({ ok: true });
    response.cookies.set('of_session', signSession({ id: user.id, email: user.email, role: user.role }), sessionCookieOptions());
    return response;
  } catch (error) {
    return apiFailure(error, 'Sign-in failed');
  }
}

export async function POST(req) {
  return handleLogin(req);
}
