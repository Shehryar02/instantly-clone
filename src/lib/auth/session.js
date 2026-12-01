import crypto from 'node:crypto';

export const SESSION_COOKIE = 'of_session';
const MAX_AGE_SEC = 7 * 24 * 60 * 60;
const PASSWORD_SALT = crypto.createHash('sha256').update('outreachflow-admin-v1').digest();

function sessionSecret() {
  const secret = process.env.SESSION_SECRET;
  if (!secret) return '';
  return secret;
}

export function signSession(now = Date.now()) {
  const secret = sessionSecret();
  if (!secret) throw new Error('Set SESSION_SECRET');
  const exp = now + MAX_AGE_SEC * 1000;
  const data = Buffer.from(JSON.stringify({ role: 'admin', exp }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifySessionToken(token, now = Date.now()) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const secret = sessionSecret();
  if (!secret) return null;
  const dot = token.indexOf('.');
  const data = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!data || !sig) return null;
  const expected = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (payload.role !== 'admin' || !payload.exp || payload.exp < now) return null;
    return payload;
  } catch {
    return null;
  }
}

let passwordCache = null;

function storedPasswordHash() {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) throw new Error('Set ADMIN_PASSWORD');
  if (!passwordCache || passwordCache.password !== password) {
    passwordCache = {
      password,
      hash: crypto.scryptSync(password, PASSWORD_SALT, 32),
    };
  }
  return passwordCache.hash;
}

export function verifyAdminPassword(password) {
  const stored = storedPasswordHash();
  const attempt = crypto.scryptSync(String(password || ''), PASSWORD_SALT, 32);
  return crypto.timingSafeEqual(stored, attempt);
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: MAX_AGE_SEC,
  };
}
