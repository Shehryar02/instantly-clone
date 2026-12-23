const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const attempts = new Map();

function recent(ip, now) {
  for (const [key, values] of attempts) { if (!values.some((stamp) => now - stamp < WINDOW_MS)) attempts.delete(key); }
  if (!attempts.has(ip) && attempts.size >= 10_000) return Array(MAX_ATTEMPTS).fill(now);
  const stamps = (attempts.get(ip) || []).filter((stamp) => now - stamp < WINDOW_MS);
  attempts.set(ip, stamps);
  return stamps;
}

export function loginRateLimited(ip, now = Date.now()) {
  return recent(ip, now).length >= MAX_ATTEMPTS;
}

export function recordLoginFailure(ip, now = Date.now()) {
  if (!attempts.has(ip) && attempts.size >= 10_000) return;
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

export function clientIp(req) {
  // Enable only behind a single trusted proxy which strips client headers.
  if (process.env.TRUST_PROXY_HEADERS !== "1") return "shared-client";
  const value = req.headers.get("x-real-ip") || "shared-client";
  return /^[a-fA-F0-9:.]{1,64}$/.test(value) ? value : "shared-client";
}
