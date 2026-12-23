export function originAllowed(req) {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  const host = (process.env.TRUST_PROXY_HEADERS === '1' ? req.headers.get('x-forwarded-host') : '') || req.headers.get('host');
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
