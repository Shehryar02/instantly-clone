import { unsubscribeRequest } from '../../../lib/campaigns/unsubscribe.js';
import { NextResponse } from 'next/server.js';
import { apiError, apiFailure, busyResponse } from '../../../lib/api/http.js';
import { verifyUnsubscribeToken } from '../../../lib/crypto/tokens.js';
import { getSharedRepository } from '../../../lib/db/repository.js';


function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function GET(req) {
  const token = new URL(req.url).searchParams.get('token');
  const payload = verifyUnsubscribeToken(token);
  const valid = payload?.email;
  const html = valid
    ? `<h2>Confirm unsubscribe</h2><p>Stop future outreach to ${escapeHtml(payload.email)}?</p><form method="POST"><input type="hidden" name="token" value="${escapeHtml(token)}"><button type="submit">Unsubscribe</button></form>`
    : '<h2>Invalid unsubscribe link</h2>';
  return new NextResponse(`<html><body style="font-family:Arial;padding:40px">${html}</body></html>`, { status: valid ? 200 : 400, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'" } });
}

export async function POST(req) {
  try {
    const result = await unsubscribeRequest(req, getSharedRepository());
    if (result?.busy) return busyResponse();
    if (!result.ok) return apiError('bad_request', result.message, result.status);
    return NextResponse.json({ unsubscribed: true, email: result.email });
  } catch (err) { return apiFailure(err, 'Unsubscribe failed'); }
}
