import { withWorkerLock } from './worker-state.js';
import crypto from 'node:crypto';
import { verifyUnsubscribeToken } from '../crypto/tokens.js';

export async function processUnsubscribe(token, repo) {
  const payload = verifyUnsubscribeToken(token);
  if (!payload || !payload.email) {
    return { ok: false, status: 400, message: 'Invalid or expired unsubscribe token.' };
  }

  const email = String(payload.email).trim().toLowerCase();
  const nowIso = new Date().toISOString();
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

    if (matchesTarget && cl.status !== 'unsubscribed') {
      cl.status = 'unsubscribed';
      cl.next_send_at = '';
      cl.updated_at = nowIso;
      dirtyLeads.push(cl);
      newLogs.push({
        id: `unsubscribe:${cl.id}`,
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

  const alreadySuppressed = suppression_list.some(
    (s) => String(s.email || '').trim().toLowerCase() === email
  );
  // Use a fresh UUID (rather than a static hash of email) so re-unsubscribing an address
  // that was previously removed from suppression_list never collides with a stale append_journal.
  const newSuppressions = alreadySuppressed
    ? []
    : [
        {
          id: crypto.randomUUID(),
          email,
          reason: 'unsubscribed',
          source_campaign_id: payload.cid || '',
          details: 'One-click unsubscribe link',
          created_at: nowIso,
        },
      ];

  await repo.flushBatch({
    upserts: { campaign_leads: dirtyLeads },
    appends: {
      suppression_list: newSuppressions,
      send_log: newLogs,
    },
  });

  return { ok: true, email };
}

export async function unsubscribeRequest(req, repo, options = {}) {
  const urlToken = new URL(req.url).searchParams.get('token');
  const contentType = req.headers.get('content-type') || '';
  const body = contentType.includes('application/x-www-form-urlencoded')
    ? Object.fromEntries(new URLSearchParams(await req.text()))
    : await req.json().catch(() => ({}));
  const token = urlToken || body.token;
  if (!verifyUnsubscribeToken(token)?.email) {
    return { ok: false, status: 400, message: 'Invalid or expired unsubscribe token.' };
  }
  const waitMs = options.waitMs !== undefined ? options.waitMs : 5_000;
  return withWorkerLock(repo, () => processUnsubscribe(token, repo), { waitMs });
}
