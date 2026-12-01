import { withWorkerLock } from '@/lib/campaigns/worker-state';
import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { apiError, apiFailure, busyResponse } from '@/lib/api/http';
import { verifyUnsubscribeToken } from '@/lib/crypto/tokens';
import { getSharedRepository } from '@/lib/sheets/repository';

async function processUnsubscribe(token) {
  const payload = verifyUnsubscribeToken(token);
  if (!payload || !payload.email) {
    return { ok: false, status: 400, message: 'Invalid or expired unsubscribe token.' };
  }

  const email = String(payload.email).trim().toLowerCase();
  const nowIso = new Date().toISOString();
  const repo = getSharedRepository();
  const { campaign_leads, suppression_list } = await repo.loadTables([
    'campaign_leads',
    'suppression_list',
  ]);

  const dirtyLeads = [];
  const newLogs = [];

  for (const cl of campaign_leads) {
    const matchesTarget =
      (payload.clid && cl.id === payload.clid) ||
      (payload.lid && cl.lead_id === payload.lid && ['pending', 'in_progress'].includes(cl.status));

    if (matchesTarget) {
      cl.status = 'unsubscribed';
      cl.next_send_at = '';
      cl.updated_at = nowIso;
      dirtyLeads.push(cl);
      newLogs.push({
        id: crypto.randomUUID(),
        campaign_id: cl.campaign_id,
        campaign_lead_id: cl.id,
        lead_id: cl.lead_id,
        inbox_id: cl.assigned_inbox_id || '',
        step_number: cl.current_step || 1,
        variant_id: cl.variant_id || '',
        event_type: 'unsubscribed',
        message_id: '',
        thread_id: cl.thread_id || '',
        error_message: 'Unsubscribed via link',
        created_at: nowIso,
      });
    }
  }

  const newSuppressions = [];
  if (!suppression_list.some((s) => String(s.email).toLowerCase() === email)) {
    newSuppressions.push({
      id: crypto.randomUUID(),
      email,
      reason: 'unsubscribed',
      source_campaign_id: payload.cid || '',
      details: 'One-click unsubscribe link',
      created_at: nowIso,
    });
  }

  await repo.flushBatch({
    upserts: { campaign_leads: dirtyLeads },
    appends: {
      suppression_list: newSuppressions,
      send_log: newLogs,
    },
  });

  return { ok: true, email };
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function GETUnlocked(req) {
  const token = new URL(req.url).searchParams.get('token');
  const result = await processUnsubscribe(token);

  if (!result.ok) {
    return new NextResponse(`<html><body><h2>${escapeHtml(result.message)}</h2></body></html>`, {
      status: result.status,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }

  return new NextResponse(
    `<html><body style="font-family:Arial,sans-serif;padding:40px;text-align:center;">
      <h2>You have been unsubscribed</h2>
      <p>${escapeHtml(result.email)} has been removed from all future outreach campaigns.</p>
    </body></html>`,
    { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

async function POSTUnlocked(req) {
  const urlToken = new URL(req.url).searchParams.get('token');
  const body = await req.json().catch(() => ({}));
  const result = await processUnsubscribe(urlToken || body.token);
  if (!result.ok) return apiError('bad_request', result.message, result.status);
  return NextResponse.json({ unsubscribed: true, email: result.email });
}

export async function GET(...args) {
  try {
    const result = await withWorkerLock(getSharedRepository(), () => GETUnlocked(...args));
    if (result?.busy) return busyResponse();
    return result;
  } catch (err) { return apiFailure(err, 'Unsubscribe failed'); }
}

export async function POST(...args) {
  try {
    const result = await withWorkerLock(getSharedRepository(), () => POSTUnlocked(...args));
    if (result?.busy) return busyResponse();
    return result;
  } catch (err) { return apiFailure(err, 'Unsubscribe failed'); }
}
