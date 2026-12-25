import { withWorkerLock, assertWorkerExecutionAllowed, workerIsStopping } from './worker-state.js';
import { beginDelivery, transitionDelivery, reconcileDeliveries, commitAcceptedDelivery } from './delivery-state.js';
import crypto from 'node:crypto';
import { getSharedRepository } from '../db/repository.js';
import { renderEmailTemplate } from '../template/renderer.js';
import { findThreadReply, sendWithRetry } from '../email/transport.js';
import { outboundSendingEnabled } from './sending-policy.js';
import { resolvePublicAppUrl } from '../app-url.js';

const ACTIVE_LEAD_STATUSES = new Set(['pending', 'in_progress']);
const TERMINAL_LEAD_STATUSES = new Set([
  'replied',
  'bounced',
  'unsubscribed',
  'completed',
  'skipped',
]);

/**
 * Returns `{ weekday: 'Mon', timeMinutes: 570, dateKey: '2026-11-29' }` in the given IANA timezone.
 */
export function getZonedClock(date, timeZone = 'UTC') {
  const tz = timeZone || 'UTC';
  let parts;
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    parts = formatter.formatToParts(date);
  } catch {
    // Fallback to UTC if an invalid timezone string was stored on a lead
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    parts = formatter.formatToParts(date);
  }

  const map = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }

  const hour = Number(map.hour === '24' ? 0 : map.hour);
  const minute = Number(map.minute);
  return {
    weekday: map.weekday, // Mon, Tue, Wed, Thu, Fri, Sat, Sun
    timeMinutes: hour * 60 + minute,
    hour,
    dateKey: `${map.year}-${map.month}-${map.day}`,
  };
}

function parseHhMm(str, fallbackMinutes) {
  const match = String(str || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallbackMinutes;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function isWithinSendingWindow(campaign, lead, now) {
  const tz =
    campaign.timezone_mode === 'per_lead' && lead?.timezone
      ? lead.timezone
      : campaign.timezone || 'UTC';

  const clock = getZonedClock(now, tz);
  const allowedDays = Array.isArray(campaign.sending_days_json)
    ? campaign.sending_days_json
    : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

  if (!allowedDays.includes(clock.weekday)) {
    return { allowed: false, reason: `outside_day:${clock.weekday}`, dateKey: clock.dateKey };
  }

  const startMin = parseHhMm(campaign.window_start, 9 * 60);
  const endMin = parseHhMm(campaign.window_end, 17 * 60);

  if (clock.timeMinutes < startMin || clock.timeMinutes > endMin) {
    return { allowed: false, reason: 'outside_window', dateKey: clock.dateKey };
  }

  return { allowed: true, dateKey: clock.dateKey };
}

/**
 * Computes effective inbox daily cap accounting for warm-up ramp.
 */
export function getEffectiveInboxCap(inbox, campaign, now) {
  let cap = Number(inbox.daily_cap ?? 30);

  if (inbox.warmup_enabled) {
    const startCap = Number(inbox.warmup_start_cap ?? 5);
    const increment = Number(inbox.warmup_increment_per_day ?? 3);
    const startMs = inbox.warmup_start_date ? new Date(inbox.warmup_start_date).getTime() : now.getTime();
    const daysElapsed = Math.max(0, Math.floor((now.getTime() - startMs) / 86_400_000));
    const rampedCap = startCap + daysElapsed * increment;
    cap = Math.min(cap, rampedCap);
  }

  if (campaign?.per_inbox_daily_cap > 0) {
    cap = Math.min(cap, Number(campaign.per_inbox_daily_cap));
  }

  return Math.max(0, cap);
}

function getNormalizedInboxSentToday(inbox, todayDateKey) {
  if (inbox.sent_today_date !== todayDateKey) return 0;
  return Number(inbox.sent_today || 0);
}

export function inboxDayKey(inbox, now) {
  return getZonedClock(now, inbox?.timezone || 'UTC').dateKey;
}

export function inboxHourKey(inbox, now) {
  const clock = getZonedClock(now, inbox?.timezone || 'UTC');
  return `${clock.dateKey}T${String(clock.hour).padStart(2, '0')}`;
}

export function sentThisHour(inbox, now) {
  if (inbox.sent_hour_key !== inboxHourKey(inbox, now)) return 0;
  return Number(inbox.sent_this_hour || 0);
}

export function inboxHasCapacity(inbox, campaign, now) {
  const dayKey = inboxDayKey(inbox, now);
  const cap = getEffectiveInboxCap(inbox, campaign, now);
  if (getNormalizedInboxSentToday(inbox, dayKey) >= cap) return false;
  const hourlyCap = Number(inbox.hourly_cap ?? 10);
  if (hourlyCap > 0 && sentThisHour(inbox, now) >= hourlyCap) return false;
  return true;
}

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
 * Evaluates campaign bounce rate and auto-pauses if above threshold.
 */
export function evaluateBounceThreshold(campaign, sendLogs, minSample = 5) {
  const logs = sendLogs.filter((l) => l.campaign_id === campaign.id);
  const sent = logs.filter((l) => l.event_type === 'sent').length;
  const bounced = logs.filter((l) => l.event_type === 'bounced').length;

  if (sent < minSample) return { exceeded: false, sent, bounced, ratePct: 0 };

  const ratePct = (bounced / sent) * 100;
  const threshold = Number(campaign.bounce_threshold_pct ?? 4);
  return {
    exceeded: ratePct > threshold,
    sent,
    bounced,
    ratePct: Number(ratePct.toFixed(2)),
    threshold,
  };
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
  minBounceSample = 5,
  baseUrl,
  replyLookup = findThreadReply,
} = {}) {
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

  // Track last sent timestamp per inbox (from send_log) to enforce human delay pacing
  const lastInboxSentMs = new Map();
  for (const log of send_log) {
    if (log.event_type === 'sent' && log.inbox_id && log.created_at) {
      const ts = new Date(log.created_at).getTime();
      const prev = lastInboxSentMs.get(log.inbox_id) || 0;
      if (ts > prev) lastInboxSentMs.set(log.inbox_id, ts);
    }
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
  const newLogs = [];

  const stats = {
    processed: 0,
    sent: 0,
    skipped: 0,
    failed: 0,
    deferred: 0,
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
      campaign.pause_reason = `Auto-paused: bounce rate ${bounceCheck.ratePct}% exceeded ${bounceCheck.threshold}%`;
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

      const isFollowUp = nextStepNum > 1;
      const variant = pickStepVariant(step, cl.variant_id, rng);
      const resolvedBaseUrl = resolvePublicAppUrl({ baseUrl });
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
        const requiredDelaySec = randomBetween(campaign.min_delay_sec, campaign.max_delay_sec, rng);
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

      if (nextStepNum > 1) {
        try {
          const reply = await replyLookup({ inbox: chosenInbox, messageId: cl.message_id, threadId: cl.thread_id });
          if (reply) {
            cl.status = 'replied';
            cl.next_send_at = '';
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
              event_type: 'replied',
              message_id: reply.messageId || '',
              thread_id: cl.thread_id || '',
              error_message: 'Reply found before follow-up',
              created_at: nowIso,
            });
            stats.skipped += 1;
            continue;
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
      const { record: delivery, created } = await beginDelivery(repo, `${campaign.id}:${cl.id}:${step.id || nextStepNum}:${nextStepNum}`, { campaign_lead_id: cl.id, step_number: nextStepNum, inbox_id: chosenInbox.id, legacyKey: `${campaign.id}:${cl.id}:${nextStepNum}` });
      if (!created) {
        cl.status = 'paused';
        cl.last_error = 'An earlier delivery may have succeeded. Verify the Sent folder before retrying this lead.';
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
          inReplyTo: isFollowUp ? cl.message_id : '',
          references: isFollowUp ? [cl.thread_id, cl.message_id].filter(Boolean) : [],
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
        await transitionDelivery(repo, delivery, sendResult.uncertain ? 'uncertain' : 'definitively_failed', { retryable: !sendResult.uncertain && sendResult.isTransient, reason: sendResult.error });
        if (sendResult.uncertain) {
          chosenInbox.status = 'paused';
          chosenInbox.pause_reason = 'Uncertain delivery requires reconciliation';
          cl.status = 'paused';
          cl.last_error = sendResult.uncertain
            ? `Delivery uncertain after checking Sent. ${sendResult.error}`
            : `Delivery uncertain; check Sent before retrying. ${sendResult.error}`;
        }
        stats.failed += 1;
        chosenInbox.consecutive_errors = Number(chosenInbox.consecutive_errors || 0) + 1;

        if (sendResult.isAuth) {
          chosenInbox.status = 'auth_error';
          chosenInbox.pause_reason = `Auth failure: ${sendResult.error}`;
          stats.autoPausedInboxes += 1;
        } else if (chosenInbox.consecutive_errors >= maxInboxConsecutiveErrors) {
          chosenInbox.status = 'paused';
          chosenInbox.pause_reason = `Repeated send errors (${chosenInbox.consecutive_errors}): ${sendResult.error}`;
          stats.autoPausedInboxes += 1;
        }
        dirtyInboxes.set(chosenInbox.id, chosenInbox);

        cl.error_count = Number(cl.error_count || 0) + 1;
        if (!sendResult.uncertain) cl.last_error = sendResult.error;
        if (cl.error_count >= maxLeadErrors) {
          cl.status = 'paused';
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
          error_message: sendResult.error,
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
    },
    appends: {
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
    if (recovery.blocked) throw new Error('Accepted delivery reconciliation is blocked; sending is suspended');
    return schedulerTick({ ...options, repo });
  });
}
