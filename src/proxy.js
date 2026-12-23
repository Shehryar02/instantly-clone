import { NextResponse } from 'next/server';
import { originAllowed } from './lib/auth/csrf.js';
import { SESSION_COOKIE, verifySessionToken } from './lib/auth/session.js';

const PUBLIC_PATHS = new Set([
  '/login',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/unsubscribe',
  '/api/workers/scheduler',
  '/api/workers/inbox-poll',
  '/api/workers/tick',
]);

function isCronPath(pathname) {
  return pathname === '/api/workers/scheduler' || pathname === '/api/workers/inbox-poll' || pathname === '/api/workers/tick';
}

export function proxy(request) {
  const { pathname } = request.nextUrl;
  const method = request.method.toUpperCase();
  const isPublic = PUBLIC_PATHS.has(pathname);
  const cron = isCronPath(pathname);

  if (!cron && pathname !== '/api/unsubscribe' && ['POST', 'PATCH', 'PUT', 'DELETE'].includes(method) && !originAllowed(request)) {
    return NextResponse.json(
      { ok: false, error: { code: 'csrf', message: 'Cross-origin request blocked' } },
      { status: 403 }
    );
  }

  if (isPublic) return NextResponse.next();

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
  matcher: ['/((?!_next/static|_next/image|favicon.ico|artwork/|icons/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)'],
};
