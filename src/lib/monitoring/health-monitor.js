import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { computeCampaignAnalytics } from '../campaigns/analytics.js';
import { listDeliveries } from '../campaigns/delivery-state.js';
import {
  getHeartbeatLoopHealth,
  isHeartbeatStale,
  readHeartbeat,
} from '../campaigns/worker-state.js';
import { isRecipientAllowed, outboundSendingEnabled } from '../campaigns/sending-policy.js';
import {
  getEffectiveInboxCap,
  getNormalizedInboxSentToday,
  getOpenWindowMinutesSinceDue,
  getZonedClock,
  inboxDayKey,
  inboxHasCapacity,
  isWithinSendingWindow,
  parseHhMm,
} from '../campaigns/schedule-math.js';
import { isWorkspaceBusyError, redactSecrets } from '../engine-errors.js';

/**
 * In-app system health and issue monitor.
 * IMPORTANT: This module must NEVER import any mail, SMTP, SMS, or push transport.
 * All alerts are stored in PostgreSQL (`system_alerts`) and displayed inside the dashboard only.
 */

import { ALERT_TYPES, SEVERITY_RANK } from './alert-types.js';

export { ALERT_TYPES, SEVERITY_RANK };

const ACCEPTED_STUCK_GRACE_MS = 2 * 60 * 1000;

export function alertTargetKey(type, campaignId = '', inboxId = '') {
  return `${type}|${campaignId || ''}|${inboxId || ''}`;
}

export function buildDatabaseDownAlert(now = new Date()) {
  const iso = now.toISOString();
  return {
    id: 'synthetic-db-down',
    type: 'db_connection_failed',
    severity: 'critical',
    title: 'Database connection failed',
    details:
      'OutreachFlow cannot reach PostgreSQL because the database service is unreachable or rejecting connections. Check systemctl status postgresql and DATABASE_URL, then refresh once PostgreSQL recovers.',
    campaign_id: '',
    inbox_id: '',
    status: 'open',
    read: false,
    first_seen: iso,
    last_seen: iso,
    occurrences: 1,
  };
}

async function checkDiskSpaceLow(diskStatFn) {
  try {
    const statFn = diskStatFn || ((p) => fs.statfs(p));
    const stat = await statFn(process.cwd());
    if (!stat || !stat.bsize || !stat.blocks) return null;
    const freeBytes = Number(stat.bavail) * Number(stat.bsize);
    const totalBytes = Number(stat.blocks) * Number(stat.bsize);
    const freeMb = Math.round(freeBytes / (1024 * 1024));
    const freePct = totalBytes > 0 ? (freeBytes / totalBytes) * 100 : 100;
    if (freeMb < 512 || freePct < 5) {
      return {
        type: 'disk_space_low',
        severity: 'critical',
        title: 'Server disk space is low',
        details: `Only ${freeMb} MB (${freePct.toFixed(1)}%) free disk space remains on the host. PostgreSQL and logs can fail if the disk fills up. Free disk space or rotate old backups and logs immediately.`,
      };
    }
  } catch {
    // Ignore on platforms where statfs is unavailable
  }
  return null;
}

async function countUnresolvedDeliveries(repo, nowMs) {
  try {
    if (repo?.prisma?.deliveryJournal?.findMany) {
      const rows = await repo.prisma.deliveryJournal.findMany({
        where: { state: { in: ['uncertain', 'accepted'] } },
        select: { state: true, updated_at: true },
      });
      return rows.filter((row) => {
        if (row.state === 'uncertain') return true;
        const ts = Date.parse(row.updated_at || '');
        return !Number.isFinite(ts) || nowMs - ts >= ACCEPTED_STUCK_GRACE_MS;
      }).length;
    }
    const open = await listDeliveries(repo, { onlyOpen: true });
    return open.filter((row) => {
      if (row.state === 'uncertain') return true;
      if (row.state === 'accepted') {
        const ts = Date.parse(row.updated_at || '');
        return !Number.isFinite(ts) || nowMs - ts >= ACCEPTED_STUCK_GRACE_MS;
      }
      return false;
    }).length;
  } catch {
    return 0;
  }
}

function mergeAlertsInMemory(existingAlerts, toUpsert) {
  const byId = new Map(existingAlerts.map((row) => [row.id, row]));
  for (const row of toUpsert) {
    byId.set(row.id, row);
  }
  return Array.from(byId.values()).sort((a, b) =>
    String(b.last_seen || '').localeCompare(String(a.last_seen || ''))
  );
}

/**
 * Evaluates all health and issue conditions from current repository state + worker heartbeat,
 * deduplicates open alerts by (type, campaign_id, inbox_id), and auto-resolves cleared conditions.
 */
export async function evaluateSystemAlerts(
  repo,
  {
    now = new Date(),
    heartbeat = undefined,
    uncertainCount = undefined,
    diskStatFn = undefined,
    skipDiskCheck = false,
    readOnlyOnBusy = false,
    bumpOccurrences = true,
    stuckThresholdMs = 2 * 60 * 60_000,
    schedulerMaxAgeMs = 5 * 60_000,
    pollMaxAgeMs = 10 * 60_000,
  } = {}
) {
  const nowIso = now.toISOString();
  const nowMs = now.getTime();

  const tables = await repo.loadTables([
    'campaigns',
    'campaign_steps',
    'campaign_leads',
    'leads',
    'inboxes',
    'suppression_list',
    'send_log',
    'system_alerts',
  ]);
  const campaigns = tables.campaigns || [];
  const campaignSteps = tables.campaign_steps || [];
  const campaignLeads = tables.campaign_leads || [];
  const leads = tables.leads || [];
  const inboxes = tables.inboxes || [];
  const suppressionList = tables.suppression_list || [];
  const sendLog = tables.send_log || [];
  const existingAlerts = tables.system_alerts || [];

  const hb = heartbeat !== undefined ? heartbeat : await readHeartbeat().catch(() => null);
  const loopHealth = getHeartbeatLoopHealth(hb, nowMs, { schedulerMaxAgeMs, pollMaxAgeMs });
  const resolvedUncertainCount =
    uncertainCount !== undefined ? Number(uncertainCount) : await countUnresolvedDeliveries(repo, nowMs);

  const detected = [];
  const heartbeatStale = !hb || isHeartbeatStale(hb, nowMs);

  // 1. Worker heartbeat stale or stopped
  if (heartbeatStale) {
    const lastAt = hb?.updated_at || hb?.updatedAt;
    detected.push({
      type: 'worker_stale',
      severity: 'critical',
      title: 'Background worker is not running',
      details: lastAt
        ? `No worker heartbeat has arrived since ${lastAt}. Outbound sending and reply polling stop while the worker is offline. Check systemctl status outreachflow-worker and restart outreachflow-worker.service.`
        : 'No worker heartbeat has been recorded yet. Outbound sending and reply polling require the standalone worker service. Start outreachflow-worker.service and verify DATABASE_URL.',
    });
  } else {
    // 2. Scheduler tick failing, stalled (despite fresh process pulse), or slow
    if (loopHealth.schedulerStale) {
      const mins = Math.max(1, Math.round((loopHealth.schedulerAgeMs || 0) / 60_000));
      detected.push({
        type: 'scheduler_failing',
        severity: 'critical',
        title: `Scheduler loop appears stalled (${mins}m since last tick)`,
        details: `The worker process pulse is alive, but no scheduler tick has finished for ${mins} minutes. A hung mail connection or workspace lock may be blocking the worker loop. Inspect journalctl -u outreachflow-worker -n 100 and restart outreachflow-worker.service.`,
      });
    } else if (hb.scheduler?.error || Number(hb.scheduler?.durationMs || 0) > 15_000) {
      const safeErr = redactSecrets(hb.scheduler?.error || '');
      detected.push({
        type: 'scheduler_failing',
        severity: 'warning',
        title: safeErr ? 'Scheduler tick failed' : 'Scheduler tick running slowly',
        details: safeErr
          ? safeErr
          : `The last scheduler cycle took ${Math.round(Number(hb.scheduler.durationMs) / 1000)}s because database or mail calls were slow. Monitor mailbox response times and server load.`,
      });
    }

    // 3. Reply & bounce polling failing or stalled (despite fresh process pulse)
    if (loopHealth.pollStale) {
      const mins = Math.max(1, Math.round((loopHealth.pollAgeMs || 0) / 60_000));
      detected.push({
        type: 'inbox_poll_failing',
        severity: 'warning',
        title: `Reply and bounce polling appears stalled (${mins}m since last poll)`,
        details: `The worker process pulse is alive, but no inbox poll has finished for ${mins} minutes. A slow or hung IMAP/Gmail connection may be blocking reply checks. Inspect journalctl -u outreachflow-worker -n 100 and test mailbox connections in Inboxes.`,
      });
    } else if (hb.inbox_poll?.error) {
      const safeErr = redactSecrets(hb.inbox_poll.error);
      detected.push({
        type: 'inbox_poll_failing',
        severity: 'warning',
        title: 'Reply and bounce polling failed',
        details:
          safeErr ||
          'The last inbox poll cycle failed, which can delay reply and bounce detection. Open Inboxes, click Test connection on each active mailbox, and check worker logs.',
      });
    }
  }

  // 4. Uncertain or stuck-accepted deliveries awaiting manual recovery
  if (resolvedUncertainCount > 0) {
    detected.push({
      type: 'uncertain_deliveries',
      severity: 'critical',
      title: `${resolvedUncertainCount} uncertain deliver${resolvedUncertainCount === 1 ? 'y' : 'ies'} need review`,
      details:
        'One or more outbound sends timed out or failed to finish recording after provider acceptance, so automatic retries are blocked to prevent duplicate emails. Check your Sent folder and reconcile journals with npm run worker:recover before resuming affected leads.',
    });
  }

  // 5. Inboxes: auth failure, auto-paused, daily cap reached
  for (const inbox of inboxes) {
    const reason = redactSecrets(inbox.pause_reason || '');
    const lowerReason = reason.toLowerCase();
    const isAuthIssue =
      inbox.status === 'auth_error' ||
      lowerReason.includes('auth') ||
      lowerReason.includes('invalid_grant') ||
      lowerReason.includes('token') ||
      lowerReason.includes('revoked') ||
      lowerReason.includes('credentials') ||
      lowerReason.includes('login');

    if (isAuthIssue) {
      detected.push({
        type: 'inbox_auth_failed',
        severity: 'critical',
        title: `Mailbox authentication failed: ${inbox.email}`,
        details:
          reason ||
          'SMTP/IMAP login or Gmail OAuth token failed because the provider rejected your credentials. Open Inboxes, update credentials or reconnect the mailbox, run Test connection, and click Activate.',
        inbox_id: inbox.id,
      });
    } else if (inbox.status === 'paused' && Number(inbox.consecutive_errors || 0) >= 3) {
      detected.push({
        type: 'inbox_auto_paused',
        severity: 'warning',
        title: `Mailbox auto-paused: ${inbox.email}`,
        details:
          reason ||
          `This mailbox was auto-paused after ${inbox.consecutive_errors} consecutive sending errors to protect deliverability. Open Inboxes, click Test connection, resolve the provider issue, and click Activate.`,
        inbox_id: inbox.id,
      });
    }

    const effectiveCap = getEffectiveInboxCap(inbox, null, now);
    const todayKey = inboxDayKey(inbox, now);
    const sentToday = getNormalizedInboxSentToday(inbox, todayKey);
    if (inbox.status === 'active' && effectiveCap > 0 && sentToday >= effectiveCap) {
      detected.push({
        type: 'inbox_daily_cap_reached',
        severity: 'info',
        title: `Daily cap reached: ${inbox.email}`,
        details: `${inbox.email} reached its daily sending cap (${sentToday} of ${effectiveCap} sent today). Sending pauses automatically until midnight (${inbox.timezone || 'UTC'}) to protect deliverability. No action is needed unless you want to raise limits in Inboxes.`,
        inbox_id: inbox.id,
      });
    }
  }

  // 6. Send failures spiking (>= 5 failed sends in last 60 minutes)
  const oneHourAgoMs = nowMs - 60 * 60_000;
  const recentFailures = sendLog.filter((l) => {
    if (l.event_type !== 'failed') return false;
    const ts = Date.parse(l.created_at || '');
    return Number.isFinite(ts) && ts >= oneHourAgoMs;
  });
  if (recentFailures.length >= 5) {
    detected.push({
      type: 'send_failures_spiking',
      severity: 'warning',
      title: `Send failures spiking (${recentFailures.length} in the last hour)`,
      details:
        'Multiple outbound email deliveries failed in the last 60 minutes due to provider rejections, rate limits, or network errors. Open Activity to inspect error messages and run Test connection in Inboxes.',
    });
  }

  // Prepare lookup maps for campaign health checks
  const leadMap = new Map(leads.map((l) => [l.id, l]));
  const inboxMap = new Map(inboxes.map((i) => [i.id, i]));
  const suppressedEmails = new Set(
    suppressionList.map((s) => String(s.email || '').trim().toLowerCase()).filter(Boolean)
  );
  const stepsByCampaign = new Map();
  for (const step of campaignSteps) {
    const list = stepsByCampaign.get(step.campaign_id) || [];
    list.push(step);
    stepsByCampaign.set(step.campaign_id, list);
  }
  const lastInboxSentMs = new Map();
  for (const log of sendLog) {
    if (log.event_type === 'sent' && log.inbox_id && log.created_at) {
      const ts = Date.parse(log.created_at);
      if (Number.isFinite(ts) && ts > (lastInboxSentMs.get(log.inbox_id) || 0)) {
        lastInboxSentMs.set(log.inbox_id, ts);
      }
    }
  }

  // Track latest resolved timestamp per alert key so resolved campaign_finished alerts do not re-open forever
  const latestResolvedByKey = new Map();
  for (const row of existingAlerts) {
    if (row.status === 'resolved') {
      const key = alertTargetKey(row.type, row.campaign_id, row.inbox_id);
      const prev = latestResolvedByKey.get(key);
      if (!prev || String(row.last_seen || '') > String(prev.last_seen || '')) {
        latestResolvedByKey.set(key, row);
      }
    }
  }

  // 7. Campaigns: auto-paused (bounce threshold), high bounce rate, stuck, finished, new replies
  const stuckCutoffMs = nowMs - stuckThresholdMs;
  const twentyFourHoursAgoMs = nowMs - 24 * 60 * 60_000;
  const sendingEnabled = outboundSendingEnabled();
  const workerLoopHealthy = !heartbeatStale && !loopHealth.schedulerStale;

  for (const camp of campaigns) {
    const analytics = computeCampaignAnalytics(camp.id, {
      campaignLeads,
      sendLogs: sendLog,
      inboxes,
    });
    const pauseReason = redactSecrets(camp.pause_reason || '');

    if (camp.status === 'paused' && pauseReason.toLowerCase().includes('bounce')) {
      detected.push({
        type: 'campaign_auto_paused',
        severity: 'critical',
        title: `Campaign auto-paused: ${camp.name}`,
        details: pauseReason.includes('Resume')
          ? pauseReason
          : `${pauseReason}. Sending was paused automatically to protect your sender reputation. Verify and clean your remaining lead list before resuming this campaign.`,
        campaign_id: camp.id,
      });
    }

    if (analytics.sent >= 10 && analytics.bounce_rate_pct >= 3) {
      detected.push({
        type: 'bounce_rate_high',
        severity: 'warning',
        title: `High bounce rate on ${camp.name} (${analytics.bounce_rate_pct}%)`,
        details: `${analytics.bounced} bounces occurred out of ${analytics.sent} sent emails because recipient addresses were invalid or rejected. Clean unverified addresses from your lead list to protect domain reputation.`,
        campaign_id: camp.id,
      });
    }

    if (camp.status === 'running' && sendingEnabled && workerLoopHealthy) {
      const campSteps = stepsByCampaign.get(camp.id) || [];
      const campTodayKey = getZonedClock(now, camp.timezone || 'UTC').dateKey;
      let campSentToday = 0;
      let hasRecentSend = false;
      for (const log of sendLog) {
        if (log.campaign_id !== camp.id || log.event_type !== 'sent' || !log.created_at) continue;
        const ts = Date.parse(log.created_at);
        if (!Number.isFinite(ts)) continue;
        if (ts >= stuckCutoffMs) hasRecentSend = true;
        if (getZonedClock(new Date(ts), camp.timezone || 'UTC').dateKey === campTodayKey) {
          campSentToday += 1;
        }
      }

      const campUnderDailyLimit =
        !(Number(camp.daily_limit || 0) > 0 && campSentToday >= Number(camp.daily_limit));

      if (campSteps.length > 0 && !hasRecentSend && campUnderDailyLimit) {
        const pacingMs =
          Math.max(Number(camp.max_delay_sec || 0), Number(camp.min_delay_sec || 0)) * 1000;
        const isInboxSendableNow = (inbox) => {
          if (!inbox || inbox.status !== 'active') return false;
          if (!inboxHasCapacity(inbox, camp, now)) return false;
          const lastMs = lastInboxSentMs.get(inbox.id) || 0;
          if (lastMs > 0 && nowMs - lastMs < pacingMs) return false;
          return true;
        };

        const campInboxIds = Array.isArray(camp.inbox_ids_json) ? camp.inbox_ids_json : [];
        const sendableInboxes = campInboxIds
          .map((id) => inboxMap.get(id))
          .filter(isInboxSendableNow);

        const allowedVerifications = new Set(
          (Array.isArray(camp.lead_filter_json?.verification_allowed) &&
          camp.lead_filter_json.verification_allowed.length > 0
            ? camp.lead_filter_json.verification_allowed
            : ['Valid']
          ).map((v) => String(v).toLowerCase())
        );

        const windowStartMin = parseHhMm(camp.window_start, 9 * 60);
        const windowEndMin = parseHhMm(camp.window_end, 17 * 60);
        const windowDurationMin = Math.max(0, windowEndMin - windowStartMin);
        const requiredOpenMin = Math.min(
          Math.round(stuckThresholdMs / 60_000),
          Math.max(15, windowDurationMin)
        );

        const trulyOverdue = campaignLeads.filter((cl) => {
          if (cl.campaign_id !== camp.id) return false;
          if (cl.status !== 'pending' && cl.status !== 'in_progress') return false;

          const nextStepNum = Number(cl.current_step || 0) + 1;
          if (!campSteps.some((s) => Number(s.step_number) === nextStepNum)) return false;

          const lead = leadMap.get(cl.lead_id);
          if (!lead) return false;

          const leadEmail = String(lead.email || '').trim().toLowerCase();
          if (!leadEmail || suppressedEmails.has(leadEmail)) return false;
          if (!allowedVerifications.has(String(lead.verification || '').toLowerCase())) return false;
          if (!isRecipientAllowed(leadEmail)) return false;

          if (nextStepNum > 1 && cl.assigned_inbox_id) {
            if (!isInboxSendableNow(inboxMap.get(cl.assigned_inbox_id))) return false;
          } else if (sendableInboxes.length === 0) {
            return false;
          }

          const rawDue = cl.next_send_at || camp.updated_at || camp.created_at || '';
          const dueMs = rawDue ? Date.parse(rawDue) : NaN;
          if (!Number.isFinite(dueMs) || nowMs - dueMs < requiredOpenMin * 60_000) return false;

          if (!isWithinSendingWindow(camp, lead, now).allowed) return false;
          const openMinutes = getOpenWindowMinutesSinceDue(camp, lead, dueMs, now, requiredOpenMin);
          return openMinutes >= requiredOpenMin;
        });

        if (trulyOverdue.length > 0) {
          detected.push({
            type: 'campaign_stuck',
            severity: 'warning',
            title: `Campaign may be stuck: ${camp.name}`,
            details: `${trulyOverdue.length} eligible lead(s) have been overdue inside the active sending window with zero sends in the last ${Math.round(requiredOpenMin / 60 * 10) / 10}h. Sending is enabled and at least one assigned mailbox has capacity, so an error may be blocking delivery. Inspect Activity and worker logs (journalctl -u outreachflow-worker -n 100) to identify the failure.`,
            campaign_id: camp.id,
          });
        }
      }
    }

    if (camp.status === 'completed') {
      const finishedKey = alertTargetKey('campaign_finished', camp.id, '');
      const prevResolved = latestResolvedByKey.get(finishedKey);
      const resolvedMs = Date.parse(prevResolved?.last_seen || '');
      const campUpdatedMs = Date.parse(camp.updated_at || '');
      const alreadyAcknowledged =
        Boolean(prevResolved) &&
        (!Number.isFinite(campUpdatedMs) || (Number.isFinite(resolvedMs) && resolvedMs >= campUpdatedMs));

      if (!alreadyAcknowledged) {
        detected.push({
          type: 'campaign_finished',
          severity: 'info',
          title: `Campaign finished: ${camp.name}`,
          details: `All enrolled leads reached a terminal state (${analytics.sent} sent, ${analytics.replied} replies, ${analytics.bounced} bounces). Open Campaigns → Stats to review performance.`,
          campaign_id: camp.id,
        });
      }
    }

    const recentReplies = sendLog.filter((l) => {
      if (l.campaign_id !== camp.id || l.event_type !== 'replied') return false;
      const ts = Date.parse(l.created_at || '');
      return Number.isFinite(ts) && ts >= twentyFourHoursAgoMs;
    });
    if (recentReplies.length > 0) {
      detected.push({
        type: 'new_reply_received',
        severity: 'info',
        title: `${recentReplies.length} new repl${recentReplies.length === 1 ? 'y' : 'ies'} in ${camp.name}`,
        details: 'Prospects replied to your outreach and remaining follow-ups were stopped automatically. Check your mailbox to respond.',
        campaign_id: camp.id,
      });
    }
  }

  // 8. Disk space low
  if (!skipDiskCheck) {
    const diskAlert = await checkDiskSpaceLow(diskStatFn);
    if (diskAlert) detected.push(diskAlert);
  }

  // Deduplicate + upsert active alerts, auto-resolve cleared alerts
  const openByKey = new Map();
  for (const row of existingAlerts) {
    if (row.status === 'open') {
      openByKey.set(alertTargetKey(row.type, row.campaign_id, row.inbox_id), row);
    }
  }

  const activeKeys = new Set();
  const toUpsert = [];

  for (const item of detected) {
    const key = alertTargetKey(item.type, item.campaign_id, item.inbox_id);
    activeKeys.add(key);
    const existing = openByKey.get(key);
    if (existing) {
      const contentChanged =
        existing.severity !== item.severity ||
        existing.title !== item.title ||
        String(existing.details || '') !== String(item.details || '');
      if (bumpOccurrences || contentChanged) {
        toUpsert.push({
          ...existing,
          severity: item.severity,
          title: item.title,
          details: item.details || '',
          last_seen: nowIso,
          occurrences: bumpOccurrences
            ? Number(existing.occurrences || 1) + 1
            : Number(existing.occurrences || 1),
        });
      }
    } else {
      toUpsert.push({
        id: crypto.randomUUID(),
        type: item.type,
        severity: item.severity,
        title: item.title,
        details: item.details || '',
        campaign_id: item.campaign_id || '',
        inbox_id: item.inbox_id || '',
        status: 'open',
        read: false,
        first_seen: nowIso,
        last_seen: nowIso,
        occurrences: 1,
      });
    }
  }

  // Auto-resolve open alerts whose condition cleared (never auto-resolve manual test_alert)
  for (const [key, existing] of openByKey.entries()) {
    if (existing.type === 'test_alert') continue;
    if (!activeKeys.has(key)) {
      toUpsert.push({
        ...existing,
        status: 'resolved',
        last_seen: nowIso,
      });
    }
  }

  if (toUpsert.length > 0) {
    try {
      await repo.upsertRows('system_alerts', toUpsert, 'id');
    } catch (err) {
      if (readOnlyOnBusy && isWorkspaceBusyError(err)) {
        return mergeAlertsInMemory(existingAlerts, toUpsert);
      }
      throw err;
    }
  }

  const refreshed = await repo.getAll('system_alerts');
  return refreshed.sort((a, b) => String(b.last_seen || '').localeCompare(String(a.last_seen || '')));
}

export async function createTestAlert(repo, now = new Date()) {
  const iso = now.toISOString();
  const alert = {
    id: crypto.randomUUID(),
    type: 'test_alert',
    severity: 'info',
    title: 'Test notification',
    details: 'In-app alerts are working. No emails or external messages were sent.',
    campaign_id: '',
    inbox_id: '',
    status: 'open',
    read: false,
    first_seen: iso,
    last_seen: iso,
    occurrences: 1,
  };
  await repo.upsertRows('system_alerts', [alert], 'id');
  return alert;
}
