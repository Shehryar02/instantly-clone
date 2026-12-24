import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server.js';
import { proxy } from '../proxy.js';
import { SESSION_COOKIE, signSession } from '../lib/auth/session.js';
import robots from '../app/robots.js';
import sitemap from '../app/sitemap.js';

function makeNextRequest(path, { method = 'GET', cookie = '', headers = {}, origin = 'https://outreachflow.example.com' } = {}) {
  const reqHeaders = new Headers(headers);
  if (cookie) reqHeaders.set('cookie', cookie);
  return new NextRequest(`${origin}${path}`, {
    method,
    headers: reqHeaders,
  });
}

test('proxy allows public pages, feature pages, guides, metadata, and unknown 404 routes without a session', () => {
  const prev = process.env.NEXT_PUBLIC_APP_URL;
  process.env.NEXT_PUBLIC_APP_URL = 'https://outreachflow.example.com';
  try {
    const publicRoutes = [
      '/',
      '/login',
      '/features',
      '/features/email-follow-ups',
      '/features/multiple-inboxes',
      '/features/reply-detection',
      '/deliverability',
      '/how-it-works',
      '/guides',
      '/guides/spf-dkim-dmarc-setup',
      '/robots.txt',
      '/sitemap.xml',
      '/opengraph-image',
      '/does-not-exist-404',
    ];
    for (const path of publicRoutes) {
      const res = proxy(makeNextRequest(path, { headers: { host: 'outreachflow.example.com' } }));
      assert.equal(res.status, 200, `Expected ${path} to pass through proxy without redirect`);
      assert.equal(res.headers.get('location'), null, `Expected ${path} not to redirect`);
    }
  } finally {
    if (prev === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = prev;
  }
});

test('proxy enforces single canonical host and HTTPS with 301 redirects for non-localhost domains', () => {
  const prev = process.env.NEXT_PUBLIC_APP_URL;
  process.env.NEXT_PUBLIC_APP_URL = 'https://outreachflow.example.com';
  try {
    const wwwReq = makeNextRequest('/features?ref=1', {
      origin: 'https://www.outreachflow.example.com',
      headers: { host: 'www.outreachflow.example.com', 'x-forwarded-proto': 'https' },
    });
    const wwwRes = proxy(wwwReq);
    assert.equal(wwwRes.status, 301);
    assert.equal(wwwRes.headers.get('location'), 'https://outreachflow.example.com/features?ref=1');

    const httpReq = makeNextRequest('/deliverability', {
      origin: 'http://outreachflow.example.com',
      headers: { host: 'outreachflow.example.com', 'x-forwarded-proto': 'http' },
    });
    const httpRes = proxy(httpReq);
    assert.equal(httpRes.status, 301);
    assert.equal(httpRes.headers.get('location'), 'https://outreachflow.example.com/deliverability');

    const localReq = makeNextRequest('/', {
      origin: 'http://127.0.0.1:3000',
      headers: { host: '127.0.0.1:3000' },
    });
    const localRes = proxy(localReq);
    assert.equal(localRes.status, 200);
  } finally {
    if (prev === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = prev;
  }
});

test('proxy redirects unauthenticated dashboard requests to /login with next param', () => {
  const prev = process.env.NEXT_PUBLIC_APP_URL;
  process.env.NEXT_PUBLIC_APP_URL = 'https://outreachflow.example.com';
  try {
    const res = proxy(makeNextRequest('/dashboard', { headers: { host: 'outreachflow.example.com' } }));
    assert.equal(res.status, 307);
    const location = new URL(res.headers.get('location'));
    assert.equal(location.pathname, '/login');
    assert.equal(location.searchParams.get('next'), '/dashboard');

    const nested = proxy(makeNextRequest('/dashboard/campaigns', { headers: { host: 'outreachflow.example.com' } }));
    assert.equal(nested.status, 307);
    const nestedLoc = new URL(nested.headers.get('location'));
    assert.equal(nestedLoc.pathname, '/login');
    assert.equal(nestedLoc.searchParams.get('next'), '/dashboard/campaigns');
  } finally {
    if (prev === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = prev;
  }
});

test('proxy allows authenticated requests to /dashboard', () => {
  const prev = process.env.NEXT_PUBLIC_APP_URL;
  process.env.NEXT_PUBLIC_APP_URL = 'https://outreachflow.example.com';
  try {
    const token = signSession({ id: 'u1', email: 'admin@example.com', role: 'admin' });
    const res = proxy(
      makeNextRequest('/dashboard', {
        cookie: `${SESSION_COOKIE}=${token}`,
        headers: { host: 'outreachflow.example.com' },
      })
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('location'), null);
  } finally {
    if (prev === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = prev;
  }
});

test('proxy blocks unauthenticated protected API routes with 401 and allows authenticated ones', async () => {
  const protectedApis = [
    '/api/campaigns',
    '/api/leads',
    '/api/inboxes',
    '/api/suppression',
    '/api/health',
    '/api/workers/status',
  ];

  for (const path of protectedApis) {
    const unauth = proxy(makeNextRequest(path));
    assert.equal(unauth.status, 401, `Expected 401 for unauthenticated ${path}`);
    const body = await unauth.json();
    assert.equal(body.ok, false);
    assert.equal(body.error?.code, 'unauthorized');
  }

  const token = signSession({ id: 'u1', email: 'admin@example.com', role: 'admin' });
  for (const path of protectedApis) {
    const auth = proxy(makeNextRequest(path, { cookie: `${SESSION_COOKIE}=${token}` }));
    assert.equal(auth.status, 200, `Expected 200 for authenticated ${path}`);
  }
});

test('proxy preserves CSRF protection on mutating requests and keeps public auth/unsubscribe routes accessible', () => {
  const crossOrigin = proxy(
    makeNextRequest('/api/auth/login', {
      method: 'POST',
      headers: { origin: 'https://evil.example.net', host: 'outreachflow.example.com' },
    })
  );
  assert.equal(crossOrigin.status, 403);

  const sameOriginLogin = proxy(
    makeNextRequest('/api/auth/login', {
      method: 'POST',
      headers: { origin: 'https://outreachflow.example.com', host: 'outreachflow.example.com' },
    })
  );
  assert.equal(sameOriginLogin.status, 200);

  const unsubscribe = proxy(
    makeNextRequest('/api/unsubscribe?token=abc', {
      method: 'POST',
      headers: { origin: 'https://mail.example.org', host: 'outreachflow.example.com' },
    })
  );
  assert.equal(unsubscribe.status, 200);
});

test('robots and sitemap index all public pages only and use NEXT_PUBLIC_APP_URL', () => {
  const prev = process.env.NEXT_PUBLIC_APP_URL;
  process.env.NEXT_PUBLIC_APP_URL = 'https://outreachflow.app/';
  try {
    const r = robots();
    assert.equal(r.sitemap, 'https://outreachflow.app/sitemap.xml');
    assert.equal(r.host, 'https://outreachflow.app');
    assert.equal(r.rules[0].allow, '/');
    assert.deepEqual(r.rules[0].disallow, ['/api/', '/dashboard', '/login']);

    const s = sitemap();
    assert.equal(s.length, 13);
    const urls = s.map((entry) => entry.url);
    assert.ok(urls.includes('https://outreachflow.app/'));
    assert.ok(urls.includes('https://outreachflow.app/features'));
    assert.ok(urls.includes('https://outreachflow.app/features/email-follow-ups'));
    assert.ok(urls.includes('https://outreachflow.app/features/multiple-inboxes'));
    assert.ok(urls.includes('https://outreachflow.app/features/reply-detection'));
    assert.ok(urls.includes('https://outreachflow.app/deliverability'));
    assert.ok(urls.includes('https://outreachflow.app/how-it-works'));
    assert.ok(urls.includes('https://outreachflow.app/guides'));
    assert.ok(urls.includes('https://outreachflow.app/guides/spf-dkim-dmarc-setup'));
    assert.ok(!urls.some((u) => u.includes('/login') || u.includes('/dashboard') || u.includes('/api/')));
  } finally {
    if (prev === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = prev;
  }
});
