import { NextResponse } from 'next/server.js';
import { originAllowed } from './lib/auth/csrf.js';
import { SESSION_COOKIE, verifySessionToken } from './lib/auth/session.js';

const PUBLIC_API_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/logout',
  '/api/unsubscribe',
  '/api/workers/scheduler',
  '/api/workers/inbox-poll',
  '/api/workers/tick',
]);

function isCronPath(pathname) {
  return (
    pathname === '/api/workers/scheduler' ||
    pathname === '/api/workers/inbox-poll' ||
    pathname === '/api/workers/tick'
  );
}

function isProtectedPath(pathname) {
  if (pathname === '/dashboard' || pathname.startsWith('/dashboard/')) return true;
  if (pathname.startsWith('/api/')) return !PUBLIC_API_PATHS.has(pathname);
  return false;
}

function isLocalHostname(hostname) {
  return !hostname || hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
}

function canonicalRedirectResponse(request) {
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return null;
  if (request.nextUrl.pathname.startsWith('/api/')) return null;

  const rawAppUrl = (process.env.NEXT_PUBLIC_APP_URL || '').trim();
  if (!rawAppUrl) return null;

  let canonical;
  try {
    canonical = new URL(rawAppUrl);
  } catch {
    return null;
  }
  if (isLocalHostname(canonical.hostname)) return null;

  const forwardedHost = request.headers.get('x-forwarded-host') || request.headers.get('host') || request.nextUrl.host;
  const incomingHostname = String(forwardedHost || '').split(',')[0].trim().replace(/:\d+$/, '').toLowerCase();
  if (isLocalHostname(incomingHostname)) return null;

  const forwardedProto = (request.headers.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  const incomingProto = forwardedProto ? `${forwardedProto}:` : request.nextUrl.protocol;

  const hostMismatch = incomingHostname !== canonical.hostname.toLowerCase();
  const protoMismatch = canonical.protocol === 'https:' && incomingProto === 'http:';

  if (!hostMismatch && !protoMismatch) return null;

  const target = new URL(request.nextUrl.pathname + request.nextUrl.search, canonical.origin);
  return NextResponse.redirect(target, 301);
}

export function proxy(request) {
  const { pathname } = request.nextUrl;
  const method = request.method.toUpperCase();
  const cron = isCronPath(pathname);

  if (!cron && pathname !== '/api/unsubscribe' && ['POST', 'PATCH', 'PUT', 'DELETE'].includes(method) && !originAllowed(request)) {
    return NextResponse.json(
      { ok: false, error: { code: 'csrf', message: 'Cross-origin request blocked' } },
      { status: 403 }
    );
  }

  const canonicalRedirect = canonicalRedirectResponse(request);
  if (canonicalRedirect) return canonicalRedirect;

  if (!isProtectedPath(pathname)) return NextResponse.next();

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!verifySessionToken(token)) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { ok: false, error: { code: 'unauthorized', message: 'Sign in required' } },
        { status: 401 }
      );
    }
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|artwork/|icons/|images/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)'],
};
