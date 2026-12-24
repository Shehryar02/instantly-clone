import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { computeCampaignAnalytics } from '../campaigns/analytics.js';
import { isHeartbeatStale, readHeartbeat } from '../campaigns/worker-state.js';

/**
 * In-app system health and issue monitor.
 * IMPORTANT: This module must NEVER import any mail, SMTP, SMS, or push transport.
 * All alerts are stored in PostgreSQL (`system_alerts`) and displayed inside the dashboard only.
 */

import { ALERT_TYPES, SEVERITY_RANK } from './alert-types.js';

export { ALERT_TYPES, SEVERITY_RANK };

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
    details: 'OutreachFlow cannot reach PostgreSQL. Sending and workspace updates are unavailable until the database recovers.',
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
        details: `Only ${freeMb} MB (${freePct.toFixed(1)}%) free disk space remaining on the host.`,
      };
    }
  } catch {
    // Ignore on platforms where statfs is unavailable
  }
  return null;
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
    uncertainCount = 0,
    diskStatFn = undefined,
    skipDiskCheck = false,
  } = {}
) {
  const nowIso = now.toISOString();
  const nowMs = now.getTime();

  const tables = await repo.loadTables([
    'campaigns',
    'campaign_leads',
    'inboxes',
    'send_log',
    'system_alerts',
  ]);
  const campaigns = tables.campaigns || [];
  const campaignLeads = tables.campaign_leads || [];
  const inboxes = tables.inboxes || [];
  const sendLog = tables.send_log || [];
  const existingAlerts = tables.system_alerts || [];

  const hb = heartbeat !== undefined ? heartbeat : await readHeartbeat().catch(() => null);
  const detected = [];

  // 1. Worker heartbeat stale or stopped
  if (!hb || isHeartbeatStale(hb, nowMs)) {
    const lastAt = hb?.updated_at || hb?.updatedAt;
    detected.push({
      type: 'worker_stale',
      severity: 'critical',
      title: 'Background worker is not running',
      details: lastAt
        ? `Last worker heartbeat was at ${lastAt}. Emails and reply checks will not run until the worker restarts.`
        : 'No worker heartbeat has been recorded. Start the standalone worker service.',
    });
  } else {
    // 2. Scheduler tick failing or slow
    if (hb.scheduler?.error || Number(hb.scheduler?.durationMs || 0) > 15_000) {
      detected.push({
        type: 'scheduler_failing',
        severity: 'warning',
        title: hb.scheduler?.error ? 'Scheduler tick failed' : 'Scheduler tick running slowly',
        details: hb.scheduler?.error
          ? 'The last scheduler cycle reported an error. Check worker logs.'
          : `Last scheduler cycle took ${Math.round(Number(hb.scheduler.durationMs) / 1000)}s.`,
      });
    }
    // 3. Reply & bounce polling failing
    if (hb.inbox_poll?.error) {
      detected.push({
        type: 'inbox_poll_failing',
        severity: 'warning',
        title: 'Reply and bounce polling failed',
        details: 'The last inbox poll cycle reported an error. Replies or bounces may be delayed.',
      });
    }
  }

  // 4. Uncertain deliveries awaiting manual recovery
  if (uncertainCount > 0) {
    detected.push({
      type: 'uncertain_deliveries',
      severity: 'critical',
      title: `${uncertainCount} uncertain deliver${uncertainCount === 1 ? 'y' : 'ies'} need review`,
      details: 'One or more sends timed out before confirmation. Review delivery journals before resuming affected leads.',
    });
  }

  // 5. Inboxes: auth failure, auto-paused, daily cap reached
  for (const inbox of inboxes) {
    const reason = String(inbox.pause_reason || '');
    const lowerReason = reason.toLowerCase();
    const isAuthIssue =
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
        details: reason || 'SMTP/IMAP login or Gmail OAuth token failed. Re-test or update credentials in Inboxes.',
        inbox_id: inbox.id,
      });
    } else if (inbox.status === 'paused' && Number(inbox.consecutive_errors || 0) >= 3) {
      detected.push({
        type: 'inbox_auto_paused',
        severity: 'warning',
        title: `Mailbox auto-paused: ${inbox.email}`,
        details: reason || `Paused after ${inbox.consecutive_errors} consecutive sending errors.`,
        inbox_id: inbox.id,
      });
    }

    const cap = Number(inbox.effective_daily_cap || inbox.daily_cap || 0);
    if (inbox.status === 'active' && cap > 0 && Number(inbox.sent_today || 0) >= cap) {
      detected.push({
        type: 'inbox_daily_cap_reached',
        severity: 'info',
        title: `Daily cap reached: ${inbox.email}`,
        details: `${inbox.sent_today} of ${cap} daily emails sent. Sending will resume after the daily reset.`,
        inbox_id: inbox.id,
      });
    }
  }

  // 6. Send failures spiking (>= 5 failed sends in last 60 minutes)
  const oneHourAgo = new Date(nowMs - 60 * 60_000).toISOString();
  const recentFailures = sendLog.filter(
    (l) => l.event_type === 'failed' && String(l.created_at || '') >= oneHourAgo
  );
  if (recentFailures.length >= 5) {
    detected.push({
      type: 'send_failures_spiking',
      severity: 'warning',
      title: `Send failures spiking (${recentFailures.length} in the last hour)`,
      details: 'Multiple email deliveries failed recently. Check mailbox credentials and provider limits.',
    });
  }

  // 7. Campaigns: auto-paused (bounce threshold), high bounce rate, stuck, finished, new replies
  const twoHoursAgo = new Date(nowMs - 2 * 60 * 60_000).toISOString();
  const twentyFourHoursAgo = new Date(nowMs - 24 * 60 * 60_000).toISOString();

  for (const camp of campaigns) {
    const analytics = computeCampaignAnalytics(camp.id, {
      campaignLeads,
      sendLogs: sendLog,
      inboxes,
    });
    const pauseReason = String(camp.pause_reason || '');

    if (camp.status === 'paused' && pauseReason.toLowerCase().includes('bounce')) {
      detected.push({
        type: 'campaign_auto_paused',
        severity: 'critical',
        title: `Campaign auto-paused: ${camp.name}`,
        details: pauseReason,
        campaign_id: camp.id,
      });
    }

    if (analytics.sent >= 10 && analytics.bounce_rate_pct >= 3) {
      detected.push({
        type: 'bounce_rate_high',
        severity: 'warning',
        title: `High bounce rate on ${camp.name} (${analytics.bounce_rate_pct}%)`,
        details: `${analytics.bounced} bounces out of ${analytics.sent} sent emails. Clean your lead list to protect domain reputation.`,
        campaign_id: camp.id,
      });
    }

    if (camp.status === 'running') {
      const overdue = campaignLeads.filter(
        (cl) =>
          cl.campaign_id === camp.id &&
          (cl.status === 'pending' || cl.status === 'in_progress') &&
          cl.next_send_at &&
          String(cl.next_send_at) < twoHoursAgo
      );
      const recentSends = sendLog.filter(
        (l) => l.campaign_id === camp.id && l.event_type === 'sent' && String(l.created_at || '') >= twoHoursAgo
      );
      if (overdue.length > 0 && recentSends.length === 0) {
        detected.push({
          type: 'campaign_stuck',
          severity: 'warning',
          title: `Campaign may be stuck: ${camp.name}`,
          details: `${overdue.length} lead(s) are overdue with no sends in the last 2 hours. Check sending window, caps, and worker status.`,
          campaign_id: camp.id,
        });
      }
    }

    if (camp.status === 'completed') {
      detected.push({
        type: 'campaign_finished',
        severity: 'info',
        title: `Campaign finished: ${camp.name}`,
        details: `${analytics.sent} sent, ${analytics.replied} replies, ${analytics.bounced} bounces.`,
        campaign_id: camp.id,
      });
    }

    const recentReplies = sendLog.filter(
      (l) =>
        l.campaign_id === camp.id &&
        l.event_type === 'replied' &&
        String(l.created_at || '') >= twentyFourHoursAgo
    );
    if (recentReplies.length > 0) {
      detected.push({
        type: 'new_reply_received',
        severity: 'info',
        title: `${recentReplies.length} new repl${recentReplies.length === 1 ? 'y' : 'ies'} in ${camp.name}`,
        details: 'Follow-ups were stopped automatically for prospects who replied.',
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
      toUpsert.push({
        ...existing,
        severity: item.severity,
        title: item.title,
        details: item.details || '',
        last_seen: nowIso,
        occurrences: Number(existing.occurrences || 1) + 1,
      });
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
    await repo.upsertRows('system_alerts', toUpsert, 'id');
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
