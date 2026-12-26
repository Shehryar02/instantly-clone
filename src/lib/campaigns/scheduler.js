import { withWorkerLock, assertWorkerExecutionAllowed, workerIsStopping } from './worker-state.js';
import { beginDelivery, transitionDelivery, reconcileDeliveries, commitAcceptedDelivery } from './delivery-state.js';
import crypto from 'node:crypto';
import { getSharedRepository } from '../db/repository.js';
import { renderEmailTemplate } from '../template/renderer.js';
import { findThreadReply, sendWithRetry } from '../email/transport.js';
import { outboundSendingEnabled, isRecipientAllowed } from './sending-policy.js';
import { resolvePublicAppUrl } from '../app-url.js';
import { redactSecrets } from '../engine-errors.js';
import { buildCleanReferences, isValidRfcMessageId, normalizeMessageId } from '../email/headers.js';
import { classifyIncomingMessage, extractReplyText } from './inbound-classifier.js';
import {
  computeStableInboxDelaySec,
  getZonedClock,
  isWithinSendingWindow,
  getEffectiveInboxCap,
  getNormalizedInboxSentToday,
  inboxDayKey,
  inboxHourKey,
  sentThisHour,
  inboxHasCapacity,
} from './schedule-math.js';

export {
  computeStableInboxDelaySec,
  getZonedClock,
  isWithinSendingWindow,
  getEffectiveInboxCap,
  inboxDayKey,
  inboxHourKey,
  sentThisHour,
  inboxHasCapacity,
};

export const DEFAULT_MIN_BOUNCE_SAMPLE = 20;
export const DEFAULT_EARLY_STOP_BOUNCES = 3;
export const DEFAULT_EARLY_STOP_RATE_PCT = 15;

/**
 * Exponential backoff for transient send failures before a lead is paused.
 * Attempt 1 -> 15 min, Attempt 2 -> 60 min, Attempt 3+ -> 4 hours (capped).
 */
export function computeTransientRetryBackoffMs(errorCount) {
  const attempt = Math.max(1, Number(errorCount || 1));
  return Math.min(4 * 3_600_000, Math.pow(4, attempt - 1) * 15 * 60_000);
}

const ACTIVE_LEAD_STATUSES = new Set(['pending', 'in_progress']);
const TERMINAL_LEAD_STATUSES = new Set([
  'replied',
  'bounced',
  'unsubscribed',
  'completed',
  'skipped',
]);

function pickStepVariant(step, existingVariantId, rng = Math.random) {
  const variants = Array.isArray(step.variants_json) ? step.variants_json : [];
  if (variants.length === 0) {
    return {
      variantId: existingVariantId || 'default',
      subject: step.subject || '',
      body: step.body || '',
    };
  }

  if (existingVariantId) {
    const matched = variants.find((v) => v.variant_id === existingVariantId);
    if (matched) {
      return {
        variantId: matched.variant_id,
        subject: matched.subject ?? step.subject ?? '',
        body: matched.body ?? step.body ?? '',
      };
    }
  }

  const totalWeight = variants.reduce((sum, v) => sum + Number(v.weight ?? 1), 0);
  let cursor = rng() * totalWeight;
  for (const v of variants) {
    cursor -= Number(v.weight ?? 1);
    if (cursor <= 0) {
      return {
        variantId: v.variant_id || 'A',
        subject: v.subject ?? step.subject ?? '',
        body: v.body ?? step.body ?? '',
      };
    }
  }

  const first = variants[0];
  return {
    variantId: first.variant_id || 'A',
    subject: first.subject ?? step.subject ?? '',
    body: first.body ?? step.body ?? '',
  };
}

function selectInboxForStep1(campaign, eligibleInboxes, now) {
  if (eligibleInboxes.length === 0) return null;

  if (campaign.rotation_rule === 'least_used') {
    const sorted = [...eligibleInboxes].sort(
      (a, b) =>
        getNormalizedInboxSentToday(a, inboxDayKey(a, now)) -
        getNormalizedInboxSentToday(b, inboxDayKey(b, now))
    );
    return sorted[0];
  }

  const cursor = Number(campaign.rr_cursor || 0) % eligibleInboxes.length;
  campaign.rr_cursor = (cursor + 1) % eligibleInboxes.length;
  return eligibleInboxes[cursor];
}

function randomBetween(min, max, rng = Math.random) {
  const lo = Number(min || 0);
  const hi = Math.max(lo, Number(max ?? lo));
  return lo + rng() * (hi - lo);
}

/**
 * Evaluates campaign bounce rate over unique contacted leads and unique bounced leads.
 * - After a campaign is resumed (`campaign_resumed` event), only events in the fresh
 *   post-resume window are evaluated so resuming after list cleanup works cleanly.
 * - Includes an early-stop rail for small lists: even before `minSample` unique contacts
 *   are reached, >= 3 unique bounces at a high bounce rate (>= max(15%, 3x threshold))
 *   auto-pauses immediately so a dead small list cannot keep burning reputation.
 */
export function evaluateBounceThreshold(campaign, sendLogs, minSample = DEFAULT_MIN_BOUNCE_SAMPLE) {
  const logs = sendLogs.filter((l) => l.campaign_id === campaign.id);

  let latestResume = null;
  for (let i = 0; i < logs.length; i += 1) {
    const log = logs[i];
    if (log.event_type !== 'campaign_resumed') continue;
    const ts = Date.parse(log.created_at || '');
    const safeTs = Number.isFinite(ts) ? ts : 0;
    if (!latestResume || safeTs > latestResume.ts || (safeTs === latestResume.ts && i > latestResume.idx)) {
      latestResume = { ts: safeTs, idx: i, iso: log.created_at || '' };
    }
  }

  const contactedLeads = new Set();
  const bouncedLeads = new Set();

  for (let i = 0; i < logs.length; i += 1) {
    const log = logs[i];
    if (log.event_type !== 'sent' && log.event_type !== 'bounced') continue;
    if (latestResume) {
      const ts = Date.parse(log.created_at || '');
      const safeTs = Number.isFinite(ts) ? ts : 0;
      if (safeTs < latestResume.ts || (safeTs === latestResume.ts && i <= latestResume.idx)) {
        continue;
      }
    }
    const leadKey = log.campaign_lead_id || log.lead_id || log.id || `row:${i}`;
    contactedLeads.add(leadKey);
    if (log.event_type === 'bounced') {
      bouncedLeads.add(leadKey);
    }
  }

  const sent = contactedLeads.size;
  const bounced = bouncedLeads.size;
  const threshold = Number(campaign.bounce_threshold_pct ?? 4);
  const effectiveMinSample = Math.max(1, Number(minSample ?? DEFAULT_MIN_BOUNCE_SAMPLE));
  const minBounces = effectiveMinSample >= 20 ? 2 : 1;
  const rawRatePct = sent > 0 ? (bounced / sent) * 100 : 0;
  const ratePct = Number(rawRatePct.toFixed(2));
  const earlyStopRatePct = Math.max(DEFAULT_EARLY_STOP_RATE_PCT, threshold * 3);

  if (sent < effectiveMinSample) {
    const earlyStop = bounced >= DEFAULT_EARLY_STOP_BOUNCES && rawRatePct >= earlyStopRatePct;
    return {
      exceeded: earlyStop,
      earlyStop,
      sent,
      contacted: sent,
      bounced,
      ratePct: earlyStop ? ratePct : 0,
      threshold,
      windowStartedAt: latestResume?.iso || '',
    };
  }

  return {
    exceeded: bounced >= minBounces && rawRatePct > threshold,
    earlyStop: false,
    sent,
    contacted: sent,
    bounced,
    ratePct,
    threshold,
    windowStartedAt: latestResume?.iso || '',
  };
}

export function formatBounceAutoPauseReason(bounceCheck) {
  const scope = bounceCheck.earlyStop
    ? `early bounce stop triggered at ${bounceCheck.ratePct}% (${bounceCheck.bounced} of ${bounceCheck.sent} unique leads)`
    : `bounce rate reached ${bounceCheck.ratePct}% (${bounceCheck.bounced} of ${bounceCheck.sent} unique leads, limit ${bounceCheck.threshold}%)`;
  return `Auto-paused because ${scope}. Clean unverified addresses from your lead list, then click Resume to monitor a fresh sending window.`;
}

/**
 * Runs one scheduler cycle (intended to run every minute).
 */
async function schedulerTick({
  repo = getSharedRepository(),
  now = new Date(),
  sender,
  rng = Math.random,
  sleep,
  maxRetries = 2,
  maxInboxConsecutiveErrors = 3,
  maxLeadErrors = 3,
  minBounceSample = DEFAULT_MIN_BOUNCE_SAMPLE,
  oooDelayDays = 3,
  baseUrl,
  replyLookup = findThreadReply,
} = {}) {
  // Validate the canonical public app URL before loading or mutating any state.
  const resolvedBaseUrl = resolvePublicAppUrl({ baseUrl });

  const tables = await repo.loadTables([
    'campaigns',
    'campaign_steps',
    'campaign_leads',
    'leads',
    'inboxes',
    'suppression_list',
    'send_log',
  ]);

  const {
    campaigns,
    campaign_steps,
    campaign_leads,
    leads,
    inboxes,
    suppression_list,
    send_log,
  } = tables;

  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  const leadMap = new Map(leads.map((l) => [l.id, l]));
  const inboxMap = new Map(inboxes.map((i) => [i.id, i]));
  const suppressionReasonByEmail = new Map();
  for (const s of suppression_list) {
    const email = String(s.email || '').trim().toLowerCase();
    if (email) suppressionReasonByEmail.set(email, s.reason || 'suppressed');
  }

  // Build steps map: campaignId -> sorted steps[]
  const stepsByCampaign = new Map();
  for (const step of campaign_steps) {
    const arr = stepsByCampaign.get(step.campaign_id) || [];
    arr.push(step);
    stepsByCampaign.set(step.campaign_id, arr);
  }
  for (const arr of stepsByCampaign.values()) {
    arr.sort((a, b) => Number(a.step_number) - Number(b.step_number));
  }

  // Track last sent timestamp per inbox, prior sent RFC Message-IDs per lead, and seen inbound IDs
  const lastInboxSentMs = new Map();
  const sentMessageIdsByCl = new Map();
  const seenInboundIds = new Set();
  for (const log of send_log) {
    if (log.message_id) {
      seenInboundIds.add(normalizeMessageId(log.message_id));
    }
    if (log.event_type === 'sent') {
      if (log.inbox_id && log.created_at) {
        const ts = new Date(log.created_at).getTime();
        const prev = lastInboxSentMs.get(log.inbox_id) || 0;
        if (ts > prev) lastInboxSentMs.set(log.inbox_id, ts);
      }
      if (log.campaign_lead_id && isValidRfcMessageId(log.message_id)) {
        const list = sentMessageIdsByCl.get(log.campaign_lead_id) || [];
        list.push({ step: Number(log.step_number || 0), at: String(log.created_at || ''), id: log.message_id.trim() });
        sentMessageIdsByCl.set(log.campaign_lead_id, list);
      }
    }
  }
  for (const list of sentMessageIdsByCl.values()) {
    list.sort((a, b) => (a.step !== b.step ? a.step - b.step : a.at.localeCompare(b.at)));
  }

  // Track campaign sent counts today in each campaign's timezone
  const campaignSentToday = new Map();
  for (const camp of campaigns) {
    const campTodayKey = getZonedClock(now, camp.timezone || 'UTC').dateKey;
    let count = 0;
    for (const log of send_log) {
      if (log.campaign_id === camp.id && log.event_type === 'sent' && log.created_at) {
        const logDateKey = getZonedClock(new Date(log.created_at), camp.timezone || 'UTC').dateKey;
        if (logDateKey === campTodayKey) count += 1;
      }
    }
    campaignSentToday.set(camp.id, count);
  }

  // Track dirty records to flush in a single batch at the end
  const dirtyCampaigns = new Map();
  const dirtyCampaignLeads = new Map();
  const dirtyInboxes = new Map();
  const dirtyLeads = new Map();
  const newSuppressions = [];
  const newLogs = [];

  const addSuppression = (email, reason, sourceCampaignId, details) => {
    const norm = String(email || '').trim().toLowerCase();
    if (!norm || suppressionReasonByEmail.has(norm)) return;
    suppressionReasonByEmail.set(norm, reason);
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
    processed: 0,
    sent: 0,
    skipped: 0,
    failed: 0,
    bounced: 0,
    deferred: 0,
    allowlistBlocked: 0,
    autoPausedCampaigns: 0,
    autoPausedInboxes: 0,
    completedCampaigns: 0,
  };

  for (const campaign of campaigns) {
    if (campaign.status === 'scheduled' && campaign.scheduled_at && new Date(campaign.scheduled_at).getTime() <= nowMs) {
      campaign.status = 'running';
      campaign.updated_at = nowIso;
      dirtyCampaigns.set(campaign.id, campaign);
    }
    if (campaign.status !== 'running') continue;

    // Safety rail: check bounce rate before sending
    const bounceCheck = evaluateBounceThreshold(campaign, send_log, minBounceSample);
    if (bounceCheck.exceeded) {
      campaign.status = 'paused';
      campaign.pause_reason = formatBounceAutoPauseReason(bounceCheck);
      campaign.updated_at = nowIso;
      dirtyCampaigns.set(campaign.id, campaign);
      stats.autoPausedCampaigns += 1;
      continue;
    }

    const steps = stepsByCampaign.get(campaign.id) || [];
    if (steps.length === 0) continue;
    const maxStepNum = Number(steps[steps.length - 1].step_number);

    const campInboxIds = Array.isArray(campaign.inbox_ids_json) ? campaign.inbox_ids_json : [];

    for (const inboxId of campInboxIds) {
      const inbox = inboxMap.get(inboxId);
      if (!inbox) continue;
      const dayKey = inboxDayKey(inbox, now);
      if (inbox.sent_today_date !== dayKey) {
        inbox.sent_today = 0;
        inbox.sent_today_date = dayKey;
        dirtyInboxes.set(inbox.id, inbox);
      }
      const hourKey = inboxHourKey(inbox, now);
      if (inbox.sent_hour_key !== hourKey) {
        inbox.sent_this_hour = 0;
        inbox.sent_hour_key = hourKey;
        dirtyInboxes.set(inbox.id, inbox);
      }
    }

    // Eligible due leads in this campaign
    const dueLeads = campaign_leads
      .filter((cl) => {
        if (cl.campaign_id !== campaign.id) return false;
        if (!ACTIVE_LEAD_STATUSES.has(cl.status)) return false;
        if (!cl.next_send_at) return true;
        return new Date(cl.next_send_at).getTime() <= nowMs;
      })
      .sort((a, b) => {
        const ta = a.next_send_at ? new Date(a.next_send_at).getTime() : 0;
        const tb = b.next_send_at ? new Date(b.next_send_at).getTime() : 0;
        return ta - tb;
      });

    for (const cl of dueLeads) {
      if (campaign.status !== 'running') break;

      const dailyCount = campaignSentToday.get(campaign.id) || 0;
      if (campaign.daily_limit > 0 && dailyCount >= Number(campaign.daily_limit)) {
        stats.deferred += 1;
        break;
      }

      const lead = leadMap.get(cl.lead_id);
      if (!lead) {
        cl.status = 'skipped';
        cl.skip_reason = 'lead_not_found';
        cl.updated_at = nowIso;
        dirtyCampaignLeads.set(cl.id, cl);
        stats.skipped += 1;
        continue;
      }

      const leadEmail = String(lead.email || '').trim().toLowerCase();

      // Global suppression check
      if (!leadEmail || suppressionReasonByEmail.has(leadEmail)) {
        const reason = suppressionReasonByEmail.get(leadEmail) || 'suppressed';
        cl.status = reason === 'warm_lead' ? 'skipped' : 'unsubscribed';
        cl.skip_reason = `suppressed:${reason}`;
        cl.next_send_at = '';
        cl.updated_at = nowIso;
        dirtyCampaignLeads.set(cl.id, cl);
        newLogs.push({
          id: crypto.randomUUID(),
          campaign_id: campaign.id,
          campaign_lead_id: cl.id,
          lead_id: lead.id,
          inbox_id: cl.assigned_inbox_id || '',
          step_number: Number(cl.current_step || 0) + 1,
          variant_id: cl.variant_id || '',
          event_type: 'skipped',
          message_id: '',
          thread_id: cl.thread_id || '',
          error_message: cl.skip_reason,
          created_at: nowIso,
        });
        stats.skipped += 1;
        continue;
      }

      // Skip invalid or unverified emails
      const allowedVerifications = new Set(
        (Array.isArray(campaign.lead_filter_json?.verification_allowed) &&
        campaign.lead_filter_json.verification_allowed.length > 0
          ? campaign.lead_filter_json.verification_allowed
          : ['Valid']
        ).map((v) => String(v).toLowerCase())
      );

      if (!allowedVerifications.has(String(lead.verification || '').toLowerCase())) {
        cl.status = 'skipped';
        cl.skip_reason = `verification:${lead.verification || 'Unverified'}`;
        cl.next_send_at = '';
        cl.updated_at = nowIso;
        dirtyCampaignLeads.set(cl.id, cl);
        newLogs.push({
          id: crypto.randomUUID(),
          campaign_id: campaign.id,
          campaign_lead_id: cl.id,
          lead_id: lead.id,
          inbox_id: '',
          step_number: Number(cl.current_step || 0) + 1,
          variant_id: '',
          event_type: 'skipped',
          message_id: '',
          thread_id: '',
          error_message: cl.skip_reason,
          created_at: nowIso,
        });
        stats.skipped += 1;
        continue;
      }

      // Check sending window & day in campaign or per-lead timezone
      const windowCheck = isWithinSendingWindow(campaign, lead, now);
      if (!windowCheck.allowed) {
        stats.deferred += 1;
        continue;
      }

      const nextStepNum = Number(cl.current_step || 0) + 1;
      const step = steps.find((s) => Number(s.step_number) === nextStepNum);
      if (!step) {
        cl.status = 'completed';
        cl.next_send_at = '';
        cl.updated_at = nowIso;
        dirtyCampaignLeads.set(cl.id, cl);
        continue;
      }

      // Check SEND_ALLOWLIST before choosing an inbox, polling replies, or claiming a delivery journal.
      // Blocked leads are deferred cleanly without touching inbox error counters or poisoning journals.
      if (!isRecipientAllowed(leadEmail)) {
        stats.deferred += 1;
        stats.allowlistBlocked += 1;
        continue;
      }

      const isFollowUp = nextStepNum > 1;
      const variant = pickStepVariant(step, cl.variant_id, rng);
      const rendered = renderEmailTemplate({
        subjectTemplate: variant.subject,
        bodyTemplate: variant.body,
        lead,
        campaign,
        campaignLeadId: cl.id,
        isFollowUp,
        step1Subject: cl.step1_subject,
        baseUrl: resolvedBaseUrl,
        rng,
      });

      if (!rendered.ok) {
        cl.status = 'skipped';
        cl.skip_reason = `missing_variable:${rendered.missingVariables.join(',')}`;
        cl.next_send_at = '';
        cl.updated_at = nowIso;
        dirtyCampaignLeads.set(cl.id, cl);
        newLogs.push({
          id: crypto.randomUUID(),
          campaign_id: campaign.id,
          campaign_lead_id: cl.id,
          lead_id: lead.id,
          inbox_id: cl.assigned_inbox_id || '',
          step_number: nextStepNum,
          variant_id: variant.variantId,
          event_type: 'skipped',
          message_id: '',
          thread_id: cl.thread_id || '',
          error_message: cl.skip_reason,
          created_at: nowIso,
        });
        stats.skipped += 1;
        continue;
      }

      const isInboxOffCooldown = (inboxId) => {
        const lastSentForInbox = lastInboxSentMs.get(inboxId) || 0;
        if (lastSentForInbox === 0) return true;
        const requiredDelaySec = computeStableInboxDelaySec({
          inboxId,
          lastSentMs: lastSentForInbox,
          minDelaySec: campaign.min_delay_sec,
          maxDelaySec: campaign.max_delay_sec,
        });
        return nowMs - lastSentForInbox >= requiredDelaySec * 1000;
      };

      // Select or lock inbox
      let chosenInbox = null;
      if (nextStepNum > 1 && cl.assigned_inbox_id) {
        const locked = inboxMap.get(cl.assigned_inbox_id);
        if (locked && locked.status === 'active' && inboxHasCapacity(locked, campaign, now) && isInboxOffCooldown(locked.id)) {
          chosenInbox = locked;
        }
      } else {
        const availableInboxes = campInboxIds
          .map((id) => inboxMap.get(id))
          .filter((inbox) => inbox && inbox.status === 'active' && inboxHasCapacity(inbox, campaign, now) && isInboxOffCooldown(inbox.id));

        chosenInbox = selectInboxForStep1(campaign, availableInboxes, now);
        if (chosenInbox) dirtyCampaigns.set(campaign.id, campaign);
      }

      if (!chosenInbox) {
        stats.deferred += 1;
        continue;
      }

      const priorMessageIds = isFollowUp
        ? buildCleanReferences(
            [cl.thread_id, ...(sentMessageIdsByCl.get(cl.id) || []).map((item) => item.id)],
            cl.message_id
          )
        : [];

      if (nextStepNum > 1) {
        try {
          const reply = await replyLookup({
            inbox: chosenInbox,
            messageId: cl.message_id,
            messageIds: priorMessageIds,
            threadId: cl.thread_id,
          });
          if (reply) {
            const inboundMsgId = String(reply.messageId || '').trim();
            const normInboundId = inboundMsgId ? normalizeMessageId(inboundMsgId) : '';
            const alreadyLogged = Boolean(normInboundId && seenInboundIds.has(normInboundId));
            if (normInboundId) seenInboundIds.add(normInboundId);

            const classification = classifyIncomingMessage(reply, { inboxEmail: chosenInbox.email });

            if (classification.kind === 'ooo') {
              if (!alreadyLogged) {
                const currentNext = cl.next_send_at ? new Date(cl.next_send_at).getTime() : nowMs;
                cl.next_send_at = new Date(Math.max(nowMs, currentNext) + oooDelayDays * 86_400_000).toISOString();
                cl.updated_at = nowIso;
                dirtyCampaignLeads.set(cl.id, cl);
                newLogs.push({
                  id: crypto.randomUUID(),
                  campaign_id: campaign.id,
                  campaign_lead_id: cl.id,
                  lead_id: lead.id,
                  inbox_id: chosenInbox.id,
                  step_number: cl.current_step || nextStepNum,
                  variant_id: cl.variant_id || variant.variantId,
                  event_type: 'ooo_replied',
                  message_id: inboundMsgId,
                  thread_id: cl.thread_id || '',
                  error_message: `Delayed ${oooDelayDays}d on OOO (detected before follow-up)`,
                  created_at: nowIso,
                });
              }
              stats.deferred += 1;
              continue;
            }

            if (classification.kind === 'bounce' && classification.bounceClass === 'soft') {
              if (!alreadyLogged) {
                const count = Number(cl.soft_bounce_count || 0) + 1;
                cl.soft_bounce_count = count;
                cl.updated_at = nowIso;
                if (count >= 3) {
                  cl.status = 'paused';
                  cl.next_send_at = '';
                  cl.last_error = 'Soft bounce limit reached after 3 attempts (detected before follow-up).';
                } else {
                  const delayMs = Math.pow(2, count) * 3_600_000;
                  const base = cl.next_send_at ? new Date(cl.next_send_at).getTime() : nowMs;
                  cl.next_send_at = new Date(Math.max(nowMs, base) + delayMs).toISOString();
                  cl.last_error = `Soft bounce ${count} of 3 (detected before follow-up)`;
                }
                dirtyCampaignLeads.set(cl.id, cl);
                newLogs.push({
                  id: crypto.randomUUID(),
                  campaign_id: campaign.id,
                  campaign_lead_id: cl.id,
                  lead_id: lead.id,
                  inbox_id: chosenInbox.id,
                  step_number: cl.current_step || nextStepNum,
                  variant_id: cl.variant_id || variant.variantId,
                  event_type: 'soft_bounced',
                  message_id: inboundMsgId,
                  thread_id: cl.thread_id || '',
                  error_message: cl.last_error,
                  created_at: nowIso,
                });
              }
              stats.deferred += 1;
              continue;
            }

            if (classification.kind === 'bounce' && classification.bounceClass === 'policy') {
              const reason = redactSecrets(reply.subject || reply.text || 'Policy or spam rejection').slice(0, 220);
              cl.status = 'paused';
              cl.next_send_at = '';
              cl.last_error = `Follow-up paused because a prior email received a policy/spam rejection (${reason}). This lead was not suppressed because the address may still be valid. Review SPF/DKIM/DMARC and email content before retrying.`;
              cl.updated_at = nowIso;
              dirtyCampaignLeads.set(cl.id, cl);
              if (!alreadyLogged) {
                newLogs.push({
                  id: crypto.randomUUID(),
                  campaign_id: campaign.id,
                  campaign_lead_id: cl.id,
                  lead_id: lead.id,
                  inbox_id: chosenInbox.id,
                  step_number: cl.current_step || nextStepNum,
                  variant_id: cl.variant_id || variant.variantId,
                  event_type: 'failed',
                  message_id: inboundMsgId,
                  thread_id: cl.thread_id || '',
                  error_message: cl.last_error,
                  created_at: nowIso,
                });
              }
              stats.skipped += 1;
              continue;
            }

            if (classification.kind === 'bounce') {
              if (campaign.stop_on_bounce !== false) {
                cl.status = 'bounced';
                cl.next_send_at = '';
              }
              cl.updated_at = nowIso;
              dirtyCampaignLeads.set(cl.id, cl);
              lead.verification = 'Invalid';
              dirtyLeads.set(lead.id, lead);
              addSuppression(leadEmail, 'bounced', campaign.id, reply.subject || reply.text || 'Hard bounce');
              stats.bounced += 1;
              if (!alreadyLogged) {
                const bounceLog = {
                  id: crypto.randomUUID(),
                  campaign_id: campaign.id,
                  campaign_lead_id: cl.id,
                  lead_id: lead.id,
                  inbox_id: chosenInbox.id,
                  step_number: cl.current_step || nextStepNum,
                  variant_id: cl.variant_id || variant.variantId,
                  event_type: 'bounced',
                  message_id: inboundMsgId,
                  thread_id: cl.thread_id || '',
                  error_message: redactSecrets(reply.subject || 'Delivery bounce found before follow-up'),
                  created_at: nowIso,
                };
                newLogs.push(bounceLog);
                send_log.push(bounceLog);
                const bounceCheckNow = evaluateBounceThreshold(campaign, send_log, minBounceSample);
                if (bounceCheckNow.exceeded && campaign.status === 'running') {
                  campaign.status = 'paused';
                  campaign.pause_reason = formatBounceAutoPauseReason(bounceCheckNow);
                  campaign.updated_at = nowIso;
                  dirtyCampaigns.set(campaign.id, campaign);
                  stats.autoPausedCampaigns += 1;
                }
              }
              stats.skipped += 1;
              continue;
            }

            if (classification.kind === 'unsubscribe') {
              if (campaign.stop_on_unsubscribe !== false) {
                cl.status = 'unsubscribed';
                cl.next_send_at = '';
              }
              cl.updated_at = nowIso;
              dirtyCampaignLeads.set(cl.id, cl);
              addSuppression(leadEmail, 'unsubscribed', campaign.id, reply.text || reply.subject || 'Unsubscribed by reply');
              if (!alreadyLogged) {
                newLogs.push({
                  id: crypto.randomUUID(),
                  campaign_id: campaign.id,
                  campaign_lead_id: cl.id,
                  lead_id: lead.id,
                  inbox_id: chosenInbox.id,
                  step_number: cl.current_step || nextStepNum,
                  variant_id: cl.variant_id || variant.variantId,
                  event_type: 'unsubscribed',
                  message_id: inboundMsgId,
                  thread_id: cl.thread_id || '',
                  error_message: 'Unsubscribe reply found before follow-up',
                  created_at: nowIso,
                });
              }
              stats.skipped += 1;
              continue;
            }

            // Human reply
            const suppressionReason = classification.isNegative ? 'negative_reply' : 'warm_lead';
            if (!alreadyLogged) {
              newLogs.push({
                id: crypto.randomUUID(),
                campaign_id: campaign.id,
                campaign_lead_id: cl.id,
                lead_id: lead.id,
                inbox_id: chosenInbox.id,
                step_number: cl.current_step || nextStepNum,
                variant_id: cl.variant_id || variant.variantId,
                event_type: 'replied',
                message_id: inboundMsgId,
                thread_id: cl.thread_id || '',
                error_message: suppressionReason,
                created_at: nowIso,
              });
            }

            if (campaign.stop_on_reply !== false) {
              cl.status = 'replied';
              cl.next_send_at = '';
              cl.updated_at = nowIso;
              dirtyCampaignLeads.set(cl.id, cl);
              for (const otherCl of campaign_leads) {
                if (
                  otherCl.id !== cl.id &&
                  otherCl.lead_id === lead.id &&
                  ['pending', 'in_progress'].includes(otherCl.status)
                ) {
                  otherCl.status = 'replied';
                  otherCl.next_send_at = '';
                  otherCl.updated_at = nowIso;
                  dirtyCampaignLeads.set(otherCl.id, otherCl);
                }
              }
              addSuppression(leadEmail, suppressionReason, campaign.id, extractReplyText(reply.text) || reply.subject || 'Reply found before follow-up');
              stats.skipped += 1;
              continue;
            }

            // stop_on_reply === false: only stop/suppress if explicitly negative; otherwise continue sending follow-up
            if (classification.isNegative) {
              addSuppression(leadEmail, 'negative_reply', campaign.id, extractReplyText(reply.text) || reply.subject);
              cl.status = 'skipped';
              cl.skip_reason = 'suppressed:negative_reply';
              cl.next_send_at = '';
              cl.updated_at = nowIso;
              dirtyCampaignLeads.set(cl.id, cl);
              stats.skipped += 1;
              continue;
            }
          }
        } catch {
          stats.deferred += 1;
          continue;
        }
      }

      if (workerIsStopping()) break;
      if (!outboundSendingEnabled()) {
        stats.sendingDisabled = true;
        stats.deferred += 1;
        break;
      }
      const { record: delivery, created } = await beginDelivery(
        repo,
        `${campaign.id}:${cl.id}:${step.id || nextStepNum}:${nextStepNum}`,
        {
          campaign_lead_id: cl.id,
          step_number: nextStepNum,
          inbox_id: chosenInbox.id,
          senderEmail: chosenInbox.email,
          legacyKey: `${campaign.id}:${cl.id}:${nextStepNum}`,
        }
      );
      if (!created) {
        cl.status = 'paused';
        cl.last_error =
          delivery.state === 'definitively_failed'
            ? `Previous send attempt failed permanently (${redactSecrets(delivery.reason || 'provider rejected delivery')}). The email was not sent. Review the rejection reason before retrying.`
            : 'An earlier delivery may have succeeded. Verify the Sent folder before retrying this lead.';
        dirtyCampaignLeads.set(cl.id, cl);
        stats.deferred += 1;
        continue;
      }
      stats.processed += 1;

      const sendResult = await sendWithRetry(
        {
          inbox: chosenInbox,
          messageId: delivery.messageId,
          to: leadEmail,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
          inReplyTo: isFollowUp && isValidRfcMessageId(cl.message_id) ? cl.message_id : '',
          references: isFollowUp ? priorMessageIds : [],
          threadId: isFollowUp ? cl.thread_id : '',
          unsubscribeUrl: rendered.unsubscribeUrl,
        },
        {
          ...(sender ? { sender } : {}),
          maxRetries,
          ...(sleep ? { sleep } : {}),
        }
      );

      if (!sendResult.ok) {
        if (sendResult.code === 'RECIPIENT_NOT_ALLOWED') {
          await transitionDelivery(repo, delivery, 'definitively_failed', {
            retryable: true,
            reason: sendResult.error,
          });
          stats.deferred += 1;
          stats.allowlistBlocked += 1;
          continue;
        }
        const safeError = redactSecrets(sendResult.error) || 'Mail provider rejected the send.';
        await transitionDelivery(repo, delivery, sendResult.uncertain ? 'uncertain' : 'definitively_failed', {
          retryable: !sendResult.uncertain && (sendResult.isTransient || sendResult.isAuth),
          reason: safeError,
        });

        // ENG-10: Only suppress/bounce a lead when the provider unambiguously proves the recipient does not exist.
        // Never increment inbox consecutive_errors for an invalid recipient address.
        if (sendResult.isRecipientBounce) {
          stats.bounced += 1;
          if (campaign.stop_on_bounce !== false) {
            cl.status = 'bounced';
            cl.next_send_at = '';
          }
          cl.last_error = `Delivery bounced because the recipient address does not exist (${safeError}). The lead was marked Invalid and added to Suppression so no more emails are sent.`;
          cl.updated_at = nowIso;
          dirtyCampaignLeads.set(cl.id, cl);

          lead.verification = 'Invalid';
          dirtyLeads.set(lead.id, lead);
          addSuppression(leadEmail, 'bounced', campaign.id, safeError);

          const bounceLog = {
            id: crypto.randomUUID(),
            campaign_id: campaign.id,
            campaign_lead_id: cl.id,
            lead_id: lead.id,
            inbox_id: chosenInbox.id,
            step_number: nextStepNum,
            variant_id: variant.variantId,
            event_type: 'bounced',
            message_id: '',
            thread_id: cl.thread_id || '',
            error_message: safeError,
            created_at: nowIso,
          };
          newLogs.push(bounceLog);
          send_log.push(bounceLog);

          const bounceCheckNow = evaluateBounceThreshold(campaign, send_log, minBounceSample);
          if (bounceCheckNow.exceeded && campaign.status === 'running') {
            campaign.status = 'paused';
            campaign.pause_reason = formatBounceAutoPauseReason(bounceCheckNow);
            campaign.updated_at = nowIso;
            dirtyCampaigns.set(campaign.id, campaign);
            stats.autoPausedCampaigns += 1;
          }
          continue;
        }

        if (sendResult.uncertain) {
          chosenInbox.status = 'paused';
          chosenInbox.pause_reason = `Mailbox paused after an uncertain send (${safeError}). The mail server did not confirm delivery before timing out, so automatic retries are blocked to prevent duplicates. Check the Sent folder, reconcile via npm run worker:recover, then reactivate this mailbox.`;
          cl.status = 'paused';
          cl.next_send_at = '';
          cl.last_error = `Delivery ended without confirmation after checking Sent (${safeError}). Check the Sent folder and reconcile via npm run worker:recover before retrying this lead.`;
        }
        stats.failed += 1;
        chosenInbox.consecutive_errors = Number(chosenInbox.consecutive_errors || 0) + 1;

        if (sendResult.isAuth) {
          chosenInbox.status = 'auth_error';
          chosenInbox.pause_reason = `Mailbox authentication failed (${safeError}). Your SMTP/IMAP credentials or Gmail OAuth token were rejected. Open Inboxes, update credentials, click Test connection, and reactivate this mailbox.`;
          stats.autoPausedInboxes += 1;
        } else if (chosenInbox.consecutive_errors >= maxInboxConsecutiveErrors) {
          chosenInbox.status = 'paused';
          chosenInbox.pause_reason = `Mailbox auto-paused after ${chosenInbox.consecutive_errors} consecutive send errors (${safeError}). Repeated provider failures can harm deliverability. Open Inboxes, run Test connection to verify the provider, then reactivate this mailbox.`;
          stats.autoPausedInboxes += 1;
        }
        dirtyInboxes.set(chosenInbox.id, chosenInbox);

        cl.error_count = Number(cl.error_count || 0) + 1;
        if (!sendResult.uncertain) {
          if (!sendResult.isTransient && !sendResult.isAuth) {
            // Policy, spam, quota, sender, or unclear permanent 5xx: pause lead cleanly WITHOUT suppressing it
            cl.status = 'paused';
            cl.next_send_at = '';
            cl.last_error = `Email was rejected by the mail server (${safeError}). This lead was NOT suppressed because the error did not prove the address does not exist. Check SPF/DKIM/DMARC, provider limits, and email content, then use Retry paused leads in Campaign Stats.`;
          } else if (cl.error_count >= maxLeadErrors) {
            cl.status = 'paused';
            cl.next_send_at = '';
            cl.last_error = `Lead paused after ${cl.error_count} failed delivery attempts (${safeError}). Repeated temporary or authentication errors stopped automatic retries. Check mailbox health in Inboxes, then use Retry paused leads in Campaign Stats.`;
          } else {
            const backoffMs = computeTransientRetryBackoffMs(cl.error_count);
            const backoffMinutes = Math.max(1, Math.round(backoffMs / 60_000));
            cl.next_send_at = new Date(nowMs + backoffMs).toISOString();
            cl.last_error = sendResult.isAuth
              ? `Mailbox authentication failed on attempt ${cl.error_count} of ${maxLeadErrors} (${safeError}). Credentials were rejected so delivery was deferred for ${backoffMinutes} minutes. Fix credentials in Inboxes and reactivate the mailbox.`
              : `Temporary delivery error on attempt ${cl.error_count} of ${maxLeadErrors} (${safeError}). The mail provider could not accept the message right now. OutreachFlow will automatically retry after ${backoffMinutes} minutes.`;
          }
        }
        if (cl.error_count >= maxLeadErrors) {
          cl.status = 'paused';
          cl.next_send_at = '';
        }
        cl.updated_at = nowIso;
        dirtyCampaignLeads.set(cl.id, cl);

        newLogs.push({
          id: crypto.randomUUID(),
          campaign_id: campaign.id,
          campaign_lead_id: cl.id,
          lead_id: lead.id,
          inbox_id: chosenInbox.id,
          step_number: nextStepNum,
          variant_id: variant.variantId,
          event_type: 'failed',
          message_id: '',
          thread_id: cl.thread_id || '',
          error_message: safeError,
          created_at: nowIso,
        });
        continue;
      }

      sendResult.messageId ||= delivery.messageId;
      // Send succeeded
      stats.sent += 1;
      lastInboxSentMs.set(chosenInbox.id, nowMs);
      chosenInbox.consecutive_errors = 0;
      const dayKey = inboxDayKey(chosenInbox, now);
      const hourKey = inboxHourKey(chosenInbox, now);
      chosenInbox.sent_today = getNormalizedInboxSentToday(chosenInbox, dayKey) + 1;
      chosenInbox.sent_today_date = dayKey;
      chosenInbox.sent_this_hour = (chosenInbox.sent_hour_key === hourKey ? Number(chosenInbox.sent_this_hour || 0) : 0) + 1;
      chosenInbox.sent_hour_key = hourKey;
      dirtyInboxes.set(chosenInbox.id, chosenInbox);

      campaignSentToday.set(campaign.id, dailyCount + 1);

      cl.assigned_inbox_id = chosenInbox.id;
      cl.current_step = nextStepNum;
      cl.last_sent_at = nowIso;
      cl.message_id = sendResult.messageId;
      if (!isFollowUp) {
        cl.thread_id = sendResult.threadId || sendResult.messageId;
        cl.step1_subject = rendered.subject;
      }
      cl.variant_id = variant.variantId;
      cl.error_count = 0;
      cl.last_error = '';
      cl.updated_at = nowIso;

      if (nextStepNum >= maxStepNum) {
        cl.status = 'completed';
        cl.next_send_at = '';
      } else {
        const upcomingStep = steps.find((s) => Number(s.step_number) === nextStepNum + 1);
        const hoursMin = Number(upcomingStep?.delay_hours_min || 0);
        const hoursMax = Number(upcomingStep?.delay_hours_max || 0);
        const delayMs = hoursMin > 0 || hoursMax > 0
          ? randomBetween(hoursMin, Math.max(hoursMin, hoursMax), rng) * 3_600_000
          : (upcomingStep
            ? randomBetween(upcomingStep.delay_days_min, upcomingStep.delay_days_max, rng)
            : 2) * 86_400_000;
        const jitterMs = Math.floor(rng() * 15 * 60 * 1000);
        cl.status = 'in_progress';
        cl.next_send_at = new Date(nowMs + delayMs + jitterMs).toISOString();
      }
      dirtyCampaignLeads.set(cl.id, cl);

      const sentLog = {
        id: delivery.id,
        campaign_id: campaign.id,
        campaign_lead_id: cl.id,
        lead_id: lead.id,
        inbox_id: chosenInbox.id,
        step_number: nextStepNum,
        variant_id: variant.variantId,
        event_type: 'sent',
        message_id: sendResult.messageId,
        thread_id: cl.thread_id,
        error_message: '',
        created_at: nowIso,
      };
      // Persist provider acceptance before the first database mutation. A crash before
      // this fsync leaves a claimed record, which recovery treats as uncertain.
      await transitionDelivery(repo, delivery, 'accepted', { messageId: sendResult.messageId || delivery.messageId, snapshot: { log: sentLog, enrollment: { ...cl }, inbox: { ...chosenInbox, credentials_json: undefined } } });
      await commitAcceptedDelivery(repo, delivery, now);
      dirtyCampaignLeads.delete(cl.id);
      dirtyInboxes.delete(chosenInbox.id);

      send_log.push(sentLog);
    }

    // Mark campaign completed if all leads have reached a terminal state
    const leadsInCamp = campaign_leads.filter((cl) => cl.campaign_id === campaign.id);
    if (
      leadsInCamp.length > 0 &&
      leadsInCamp.every((cl) => TERMINAL_LEAD_STATUSES.has(cl.status))
    ) {
      campaign.status = 'completed';
      campaign.updated_at = nowIso;
      dirtyCampaigns.set(campaign.id, campaign);
      stats.completedCampaigns += 1;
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

export async function runSchedulerTick(options = {}) {
  const repo = options.repo || getSharedRepository();
  assertWorkerExecutionAllowed();
  return withWorkerLock(repo, async () => {
    const recovery = await reconcileDeliveries(repo, options.now || new Date());
    if (recovery.blocked) {
      const err = new Error(
        'Outbound sending was paused because an accepted email delivery could not finish syncing to PostgreSQL. Sending stays suspended to prevent duplicate emails. Stop web and worker, run npm run worker:recover -- inspect, and follow deploy/DEPLOYMENT.md before restarting.'
      );
      err.code = 'RECONCILIATION_BLOCKED';
      throw err;
    }
    return schedulerTick({ ...options, repo });
  });
}
