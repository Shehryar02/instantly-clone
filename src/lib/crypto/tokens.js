import crypto from 'node:crypto';
import { getEnv } from '../env.js';

function getSecret() {
  return getEnv().UNSUBSCRIBE_SECRET;
}

export function signUnsubscribeToken(payload) {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSecret()).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyUnsubscribeToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const dot = token.indexOf('.');
  const data = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!data || !sig) return null;

  let secrets;
  try { secrets = [getSecret(), process.env.UNSUBSCRIBE_PREVIOUS_SECRET].filter(Boolean); } catch { return null; }
  const sigBuf = Buffer.from(sig);
  if (!secrets.some((secret) => {
    const expected = Buffer.from(crypto.createHmac('sha256', secret).update(data).digest('base64url'));
    return sigBuf.length === expected.length && crypto.timingSafeEqual(sigBuf, expected);
  })) return null;

  try {
    return JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}
