const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const attempts = new Map();

function recent(ip, now) {
  const stamps = (attempts.get(ip) || []).filter((stamp) => now - stamp < WINDOW_MS);
  attempts.set(ip, stamps);
  return stamps;
}

export function loginRateLimited(ip, now = Date.now()) {
  return recent(ip, now).length >= MAX_ATTEMPTS;
}

export function recordLoginFailure(ip, now = Date.now()) {
  const stamps = recent(ip, now);
  stamps.push(now);
  attempts.set(ip, stamps);
}

export function clearLoginFailures(ip) {
  attempts.delete(ip);
}

export function resetLoginLimits() {
  attempts.clear();
}
