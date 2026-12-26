import { unsubscribeRequest } from '../../../lib/campaigns/unsubscribe.js';
import { NextResponse } from 'next/server.js';
import { apiError, apiFailure, busyResponse } from '../../../lib/api/http.js';
import { verifyUnsubscribeToken } from '../../../lib/crypto/tokens.js';
import { getSharedRepository } from '../../../lib/db/repository.js';

const HTML_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
};

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function htmlPage(body, status = 200) {
  return new NextResponse(
    `<!doctype html><html><body style="font-family:Arial,sans-serif;max-width:520px;margin:48px auto;padding:0 20px;color:#0f172a;line-height:1.5">${body}</body></html>`,
    { status, headers: HTML_HEADERS }
  );
}

function wantsHtmlResponse(req) {
  const accept = String(req.headers.get('accept') || '').toLowerCase();
  return accept.includes('text/html');
}

export function GET(req) {
  const token = new URL(req.url).searchParams.get('token');
  const payload = verifyUnsubscribeToken(token);
  const valid = payload?.email;
  const html = valid
    ? `<h2>Confirm unsubscribe</h2><p>Stop future outreach to <strong>${escapeHtml(payload.email)}</strong>?</p><form method="POST"><input type="hidden" name="token" value="${escapeHtml(token)}"><button type="submit" style="padding:10px 18px;font-size:15px;cursor:pointer">Unsubscribe</button></form>`
    : '<h2>Invalid unsubscribe link</h2><p>This unsubscribe link is invalid or has expired.</p>';
  return htmlPage(html, valid ? 200 : 400);
}

export async function handleUnsubscribePost(req, { repo = getSharedRepository(), waitMs } = {}) {
  const html = wantsHtmlResponse(req);
  try {
    const result = await unsubscribeRequest(req, repo, waitMs !== undefined ? { waitMs } : {});
    if (result?.busy) {
      return html
        ? htmlPage('<h2>Please try again</h2><p>The server is busy processing another update. Please refresh or click Unsubscribe again in a few seconds.</p>', 409)
        : busyResponse();
    }
    if (!result.ok) {
      return html
        ? htmlPage(`<h2>Unsubscribe failed</h2><p>${escapeHtml(result.message)}</p>`, result.status || 400)
        : apiError('bad_request', result.message, result.status);
    }
    if (html) {
      return htmlPage(
        `<h2>You have been unsubscribed</h2><p><strong>${escapeHtml(result.email)}</strong> has been removed from all future outreach.</p>`,
        200
      );
    }
    return NextResponse.json({ unsubscribed: true, email: result.email });
  } catch (err) {
    if (html) {
      return htmlPage('<h2>Unsubscribe failed</h2><p>We could not complete your request right now. Please try again in a moment.</p>', 500);
    }
    return apiFailure(err, 'Unsubscribe failed');
  }
}

export async function POST(req) {
  return handleUnsubscribePost(req);
}
