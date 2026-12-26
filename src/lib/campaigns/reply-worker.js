import { withWorkerLock, assertWorkerExecutionAllowed } from './worker-state.js';
import crypto from 'node:crypto';
import { getSharedRepository } from '../db/repository.js';
import { pollInboxMessages, isAuthError } from '../email/transport.js';
import { normalizeMessageId } from '../email/headers.js';
import { formatEngineError, redactSecrets } from '../engine-errors.js';
import { DEFAULT_MIN_BOUNCE_SAMPLE, evaluateBounceThreshold, formatBounceAutoPauseReason } from './scheduler.js';
import { classifyIncomingMessage, extractReplyText } from './inbound-classifier.js';

export { classifyIncomingMessage, extractReplyText };

/**
 * Polls connected inboxes (active and paused — skipping only auth_error) and
 * processes replies, OOO, hard/soft/policy bounces, and unsubscribes.
 */
async function replyBounceWorker({
  repo = getSharedRepository(),
  now = new Date(),
  poller = pollInboxMessages,
  oooDelayDays = 3,
  minBounceSample = DEFAULT_MIN_BOUNCE_SAMPLE,
} = {}) {
  const tables = await repo.loadTables([
    'campaigns',
    'campaign_leads',
    'leads',
    'inboxes',
    'suppression_list',
    'send_log',
  ]);

  const { campaigns, campaign_leads, leads, inboxes, suppression_list, send_log } = tables;
  const nowIso = now.toISOString();

  const campaignMap = new Map(campaigns.map((c) => [c.id, c]));
  const leadMap = new Map(leads.map((l) => [l.id, l]));
  const suppressedEmails = new Set(
    suppression_list.map((s) => String(s.email || '').trim().toLowerCase()).filter(Boolean)
  );

  // Case-insensitive normalized lookup helpers for matching incoming messages to campaign_leads
  const clByMessageId = new Map();
  const clByThreadId = new Map();
  const add = (map, rawKey, cl) => {
    const key = normalizeMessageId(rawKey);
    if (!key) return;
    if (!map.has(key)) map.set(key, new Map());
    map.get(key).set(cl.id, cl);
  };
  for (const cl of campaign_leads) {
    add(clByMessageId, cl.message_id, cl);
    add(clByThreadId, cl.thread_id, cl);
  }
  const clById = new Map(campaign_leads.map((cl) => [cl.id, cl]));
  for (const log of send_log) {
    if (log.event_type === 'sent' && clById.has(log.campaign_lead_id)) {
      add(clByMessageId, log.message_id, clById.get(log.campaign_lead_id));
    }
  }

  const seenInboundIds = new Set(
    send_log.map((l) => normalizeMessageId(l.message_id)).filter(Boolean)
  );

  const dirtyCampaigns = new Map();
  const dirtyCampaignLeads = new Map();
  const dirtyInboxes = new Map();
  const dirtyLeads = new Map();
  const newSuppressions = [];
  const newLogs = [];

  const addSuppression = (email, reason, sourceCampaignId, details) => {
    const norm = String(email || '').trim().toLowerCase();
    if (!norm || suppressedEmails.has(norm)) return;
    suppressedEmails.add(norm);
    newSuppressions.push({
      id: crypto.randomUUID(),
      email: norm,
      reason,
      source_campaign_id: sourceCampaignId || '',
      details: redactSecrets(details || '').slice(0, 300),
      created_at: nowIso,
    });
  };

  const stats = {
    inboxesPolled: 0,
    replies: 0,
    oooDelayed: 0,
    bounces: 0,
    policyRejections: 0,
    unsubscribes: 0,
    autoPausedCampaigns: 0,
    authErrors: 0,
    pollErrors: 0,
    pollErrorDetails: [],
    ambiguousMatches: 0,
  };

  for (const inbox of inboxes) {
    // Keep polling paused inboxes so replies/bounces on already-sent mail are never missed;
    // skip only inboxes in auth_error until credentials are repaired.
    if (inbox.status === 'auth_error') continue;

    let messages = [];
    try {
      messages = await poller({
        inbox,
        sinceDate: inbox.last_polled_at || new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString(),
      });
      stats.inboxesPolled += 1;
      inbox.last_polled_at = nowIso;
      dirtyInboxes.set(inbox.id, inbox);
    } catch (err) {
      if (isAuthError(err)) {
        const formatted = formatEngineError(err, { section: 'inbox_poll' });
        inbox.status = 'auth_error';
        inbox.pause_reason = `IMAP/Gmail poll authentication failed (${redactSecrets(err.message)}). ${formatted.why} ${formatted.action}`;
        dirtyInboxes.set(inbox.id, inbox);
        stats.authErrors += 1;
      } else {
        const formatted = formatEngineError(err, { section: 'inbox_poll' });
        stats.pollErrors += 1;
        stats.pollErrorDetails.push({
          inboxId: inbox.id,
          email: inbox.email,
          code: formatted.code,
          message: formatted.message,
        });
        if (process.env.NODE_ENV !== 'test') {
          console.error(`[inbox_poll] (${inbox.email}) (${formatted.code}) ${formatted.message}`);
        }
      }
      continue;
    }

    for (const msg of messages) {
      const normMsgId = normalizeMessageId(msg.messageId);
      if (normMsgId && seenInboundIds.has(normMsgId)) continue;
      if (normMsgId) seenInboundIds.add(normMsgId);

      const classification = classifyIncomingMessage(msg, { inboxEmail: inbox.email });

      // Match campaign_lead via In-Reply-To / References / threadId / email
      const candidates = new Map();
      const refs = [msg.inReplyTo, ...(Array.isArray(msg.references) ? msg.references : []), msg.threadId].filter(Boolean);
      for (const ref of refs) {
        const normRef = normalizeMessageId(ref);
        if (!normRef) continue;
        for (const map of [clByMessageId, clByThreadId]) {
          for (const cl of map.get(normRef)?.values() || []) {
            if (cl.assigned_inbox_id === inbox.id) candidates.set(cl.id, cl);
          }
        }
      }
      if (!candidates.size) {
        const email = String(
          classification.kind === 'bounce' && classification.bouncedEmail
            ? classification.bouncedEmail
            : msg.fromEmail || ''
        )
          .trim()
          .toLowerCase();
        if (email) {
          for (const cl of campaign_leads) {
            if (
              String(leadMap.get(cl.lead_id)?.email || '').trim().toLowerCase() === email &&
              cl.assigned_inbox_id === inbox.id &&
              ['pending', 'in_progress', 'completed'].includes(cl.status)
            ) {
              candidates.set(cl.id, cl);
            }
          }
        }
      }

      if (!candidates.size) continue;

      let matchedCl = null;
      if (candidates.size === 1) {
        matchedCl = candidates.values().next().value;
      } else {
        // If exactly one candidate is active (pending/in_progress) and the rest are older completed runs,
        // resolve unambiguously to the active enrollment.
        const activeCandidates = Array.from(candidates.values()).filter((cl) =>
          ['pending', 'in_progress'].includes(cl.status)
        );
        if (activeCandidates.length === 1) {
          matchedCl = activeCandidates[0];
        } else {
          // True ambiguity (2+ active enrollments or 2+ completed):
          // Record ambiguity without guessing campaign attribution, AND stop/suppress so follow-ups NEVER continue.
          stats.ambiguousMatches += 1;
          const allCandidates = Array.from(candidates.values());

          for (const cl of allCandidates) {
            const camp = campaignMap.get(cl.campaign_id);
            const candLead = leadMap.get(cl.lead_id);
            const candEmail = String(candLead?.email || '').trim().toLowerCase();
            if (!camp || !candLead) continue;

            if (classification.kind === 'reply') {
              const reason = classification.isNegative ? 'negative_reply' : 'warm_lead';
              if (camp.stop_on_reply !== false && ['pending', 'in_progress'].includes(cl.status)) {
                cl.status = 'replied';
                cl.next_send_at = '';
                cl.updated_at = nowIso;
                dirtyCampaignLeads.set(cl.id, cl);
              }
              if (camp.stop_on_reply !== false || classification.isNegative) {
                addSuppression(candEmail, reason, '', extractReplyText(msg.text) || msg.subject);
              }
            } else if (classification.kind === 'unsubscribe') {
              if (camp.stop_on_unsubscribe !== false && ['pending', 'in_progress'].includes(cl.status)) {
                cl.status = 'unsubscribed';
                cl.next_send_at = '';
                cl.updated_at = nowIso;
                dirtyCampaignLeads.set(cl.id, cl);
              }
              addSuppression(candEmail, 'unsubscribed', '', msg.text || msg.subject);
            } else if (classification.kind === 'bounce' && classification.bounceClass === 'hard') {
              if (camp.stop_on_bounce !== false && ['pending', 'in_progress'].includes(cl.status)) {
                cl.status = 'bounced';
                cl.next_send_at = '';
                cl.updated_at = nowIso;
                dirtyCampaignLeads.set(cl.id, cl);
              }
              candLead.verification = 'Invalid';
              dirtyLeads.set(candLead.id, candLead);
              addSuppression(candEmail, 'bounced', '', msg.subject || msg.text);
            } else if (classification.kind === 'bounce' && classification.bounceClass === 'policy') {
              if (['pending', 'in_progress'].includes(cl.status)) {
                const reason = redactSecrets(msg.subject || msg.text || 'Policy or spam rejection').slice(0, 220);
                cl.status = 'paused';
                cl.next_send_at = '';
                cl.last_error = `Follow-ups paused after a policy/spam rejection (${reason}). This lead was NOT suppressed because the address may still be valid. Review SPF/DKIM/DMARC and email content before retrying.`;
                cl.updated_at = nowIso;
                dirtyCampaignLeads.set(cl.id, cl);
              }
            } else if (classification.kind === 'ooo' || (classification.kind === 'bounce' && classification.bounceClass === 'soft')) {
              if (['pending', 'in_progress'].includes(cl.status)) {
                const delayMs = classification.kind === 'ooo' ? oooDelayDays * 86_400_000 : 2 * 3_600_000;
                const base = cl.next_send_at ? new Date(cl.next_send_at).getTime() : now.getTime();
                cl.next_send_at = new Date(Math.max(now.getTime(), base) + delayMs).toISOString();
                cl.updated_at = nowIso;
                dirtyCampaignLeads.set(cl.id, cl);
              }
            }
          }
          continue;
        }
      }

      if (!matchedCl) continue;
      const campaign = campaignMap.get(matchedCl.campaign_id);
      const lead = leadMap.get(matchedCl.lead_id);
      if (!campaign || !lead) continue;

      const leadEmail = String(lead.email || '').trim().toLowerCase();

      if (classification.kind === 'bounce' && classification.bounceClass === 'soft') {
        const count = Number(matchedCl.soft_bounce_count || 0) + 1;
        matchedCl.soft_bounce_count = count;
        matchedCl.updated_at = nowIso;
        if (count >= 3) {
          matchedCl.status = 'paused';
          matchedCl.next_send_at = '';
          matchedCl.last_error = 'Soft bounce limit reached after 3 attempts';
        } else {
          const delayMs = Math.pow(2, count) * 3_600_000;
          const base = matchedCl.next_send_at ? new Date(matchedCl.next_send_at).getTime() : now.getTime();
          matchedCl.next_send_at = new Date(Math.max(now.getTime(), base) + delayMs).toISOString();
          matchedCl.last_error = `Soft bounce ${count} of 3`;
        }
        dirtyCampaignLeads.set(matchedCl.id, matchedCl);
        newLogs.push({
          id: crypto.randomUUID(),
          campaign_id: campaign.id,
          campaign_lead_id: matchedCl.id,
          lead_id: lead.id,
          inbox_id: inbox.id,
          step_number: matchedCl.current_step || 1,
          variant_id: matchedCl.variant_id || '',
          event_type: 'soft_bounced',
          message_id: msg.messageId || '',
          thread_id: matchedCl.thread_id || '',
          error_message: matchedCl.last_error,
          created_at: nowIso,
        });
      } else if (classification.kind === 'bounce' && classification.bounceClass === 'policy') {
        // ENG-10: Policy, spam, DMARC/SPF/DKIM, or ambiguous 5xx bounce must NOT suppress the lead
        stats.policyRejections += 1;
        const reason = redactSecrets(msg.subject || msg.text || 'Policy or spam rejection').slice(0, 220);
        matchedCl.status = 'paused';
        matchedCl.next_send_at = '';
        matchedCl.last_error = `Delivery was rejected by recipient policy or spam filters (${reason}). This lead was NOT suppressed because the address may still be valid. Check SPF/DKIM/DMARC, sending reputation, and copy before retrying.`;
        matchedCl.updated_at = nowIso;
        dirtyCampaignLeads.set(matchedCl.id, matchedCl);

        newLogs.push({
          id: crypto.randomUUID(),
          campaign_id: campaign.id,
          campaign_lead_id: matchedCl.id,
          lead_id: lead.id,
          inbox_id: inbox.id,
          step_number: matchedCl.current_step || 1,
          variant_id: matchedCl.variant_id || '',
          event_type: 'failed',
          message_id: msg.messageId || '',
          thread_id: matchedCl.thread_id || '',
          error_message: matchedCl.last_error,
          created_at: nowIso,
        });
      } else if (classification.kind === 'bounce') {
        stats.bounces += 1;
        if (campaign.stop_on_bounce !== false) {
          matchedCl.status = 'bounced';
          matchedCl.next_send_at = '';
        }
        matchedCl.updated_at = nowIso;
        dirtyCampaignLeads.set(matchedCl.id, matchedCl);
        lead.verification = 'Invalid';
        dirtyLeads.set(lead.id, lead);
        addSuppression(leadEmail, 'bounced', campaign.id, msg.subject || msg.text);

        const logRow = {
          id: crypto.randomUUID(),
          campaign_id: campaign.id,
          campaign_lead_id: matchedCl.id,
          lead_id: lead.id,
          inbox_id: inbox.id,
          step_number: matchedCl.current_step || 1,
          variant_id: matchedCl.variant_id || '',
          event_type: 'bounced',
          message_id: msg.messageId || '',
          thread_id: matchedCl.thread_id || '',
          error_message: redactSecrets(msg.subject || 'Delivery bounce'),
          created_at: nowIso,
        };
        newLogs.push(logRow);
        send_log.push(logRow);

        // Evaluate bounce threshold immediately
        const bounceCheck = evaluateBounceThreshold(campaign, send_log, minBounceSample);
        if (bounceCheck.exceeded && campaign.status === 'running') {
          campaign.status = 'paused';
          campaign.pause_reason = formatBounceAutoPauseReason(bounceCheck);
          campaign.updated_at = nowIso;
          dirtyCampaigns.set(campaign.id, campaign);
          stats.autoPausedCampaigns += 1;
        }
      } else if (classification.kind === 'ooo') {
        stats.oooDelayed += 1;
        if (['pending', 'in_progress'].includes(matchedCl.status)) {
          const currentNext = matchedCl.next_send_at
            ? new Date(matchedCl.next_send_at).getTime()
            : now.getTime();
          const delayedMs = Math.max(now.getTime(), currentNext) + oooDelayDays * 86_400_000;
          matchedCl.next_send_at = new Date(delayedMs).toISOString();
          matchedCl.updated_at = nowIso;
          dirtyCampaignLeads.set(matchedCl.id, matchedCl);
        }
        newLogs.push({
          id: crypto.randomUUID(),
          campaign_id: campaign.id,
          campaign_lead_id: matchedCl.id,
          lead_id: lead.id,
          inbox_id: inbox.id,
          step_number: matchedCl.current_step || 1,
          variant_id: matchedCl.variant_id || '',
          event_type: 'ooo_replied',
          message_id: msg.messageId || '',
          thread_id: matchedCl.thread_id || '',
          error_message: `Delayed ${oooDelayDays}d on OOO`,
          created_at: nowIso,
        });
      } else if (classification.kind === 'unsubscribe') {
        stats.unsubscribes += 1;
        if (campaign.stop_on_unsubscribe !== false) {
          matchedCl.status = 'unsubscribed';
          matchedCl.next_send_at = '';
        }
        matchedCl.updated_at = nowIso;
        dirtyCampaignLeads.set(matchedCl.id, matchedCl);
        addSuppression(leadEmail, 'unsubscribed', campaign.id, msg.text || msg.subject);

        newLogs.push({
          id: crypto.randomUUID(),
          campaign_id: campaign.id,
          campaign_lead_id: matchedCl.id,
          lead_id: lead.id,
          inbox_id: inbox.id,
          step_number: matchedCl.current_step || 1,
          variant_id: matchedCl.variant_id || '',
          event_type: 'unsubscribed',
          message_id: msg.messageId || '',
          thread_id: matchedCl.thread_id || '',
          error_message: '',
          created_at: nowIso,
        });
      } else {
        // Human reply: cut off remaining follow-ups and move to suppression as warm_lead (or negative_reply)
        stats.replies += 1;
        if (campaign.stop_on_reply !== false) {
          matchedCl.status = 'replied';
          matchedCl.next_send_at = '';
          matchedCl.updated_at = nowIso;
          dirtyCampaignLeads.set(matchedCl.id, matchedCl);

          // Cut off any other active follow-ups for the same lead across campaigns
          for (const otherCl of campaign_leads) {
            if (
              otherCl.id !== matchedCl.id &&
              otherCl.lead_id === lead.id &&
              ['pending', 'in_progress'].includes(otherCl.status)
            ) {
              otherCl.status = 'replied';
              otherCl.next_send_at = '';
              otherCl.updated_at = nowIso;
              dirtyCampaignLeads.set(otherCl.id, otherCl);
            }
          }
        } else {
          matchedCl.updated_at = nowIso;
          dirtyCampaignLeads.set(matchedCl.id, matchedCl);
        }

        const suppressionReason = classification.isNegative ? 'negative_reply' : 'warm_lead';
        if (campaign.stop_on_reply !== false || classification.isNegative) {
          addSuppression(leadEmail, suppressionReason, campaign.id, extractReplyText(msg.text) || msg.subject);
        }

        newLogs.push({
          id: crypto.randomUUID(),
          campaign_id: campaign.id,
          campaign_lead_id: matchedCl.id,
          lead_id: lead.id,
          inbox_id: inbox.id,
          step_number: matchedCl.current_step || 1,
          variant_id: matchedCl.variant_id || '',
          event_type: 'replied',
          message_id: msg.messageId || '',
          thread_id: matchedCl.thread_id || '',
          error_message: suppressionReason,
          created_at: nowIso,
        });
      }
    }
  }

  await repo.flushBatch({
    upserts: {
      campaigns: Array.from(dirtyCampaigns.values()),
      campaign_leads: Array.from(dirtyCampaignLeads.values()),
      inboxes: Array.from(dirtyInboxes.values()),
      leads: Array.from(dirtyLeads.values()),
    },
    appends: {
      suppression_list: newSuppressions,
      send_log: newLogs,
    },
  });

  return stats;
}

export async function runReplyBounceWorker(options = {}) {
  assertWorkerExecutionAllowed();
  const repo = options.repo || getSharedRepository();
  return withWorkerLock(repo, () => replyBounceWorker({ ...options, repo }));
}
