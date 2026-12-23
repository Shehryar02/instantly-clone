import crypto from 'node:crypto';

export const SESSION_COOKIE = 'of_session';
const MAX_AGE_SEC = 7 * 24 * 60 * 60;
const DUMMY_HASH = `scrypt:${'00'.repeat(16)}:${'00'.repeat(64)}`;

function sessionSecret() {
  const secret = process.env.SESSION_SECRET;
  if (!secret) return '';
  return secret;
}

export function hashPassword(password) {
  const raw = String(password || '');
  if (!raw) throw new Error('Password is required');
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(raw, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  const raw = String(password || '');
  const parts = String(storedHash || '').split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt' || !parts[1] || !parts[2]) {
    crypto.scryptSync(raw, '00'.repeat(16), 64);
    return false;
  }
  const [, salt, expectedHex] = parts;
  const expected = Buffer.from(expectedHex, 'hex');
  const actual = crypto.scryptSync(raw, salt, expected.length || 64);
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function verifyDummyPassword(password) {
  return verifyPassword(password, DUMMY_HASH);
}

export function signSession(user = { id: 'admin', email: '', role: 'admin' }, now = Date.now()) {
  const secret = sessionSecret();
  if (!secret) throw new Error('Set SESSION_SECRET');
  const exp = now + MAX_AGE_SEC * 1000;
  const payload = {
    sub: user.id || 'admin',
    email: user.email || '',
    role: user.role || 'admin',
    exp,
  };
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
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

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: MAX_AGE_SEC,
  };
}
