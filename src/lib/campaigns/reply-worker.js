import { withWorkerLock } from './worker-state.js';
import crypto from 'node:crypto';
import { getSharedRepository } from '../sheets/repository.js';
import { pollInboxMessages, isAuthError } from '../email/transport.js';
import { evaluateBounceThreshold } from './scheduler.js';

const BOUNCE_SENDERS = ['mailer-daemon', 'postmaster', 'mail-daemon', 'bounce'];
const OOO_PHRASES = [
  'out of office',
  'automatic reply',
  'auto-reply',
  'autoreply',
  'away from my desk',
  'on vacation',
  'on annual leave',
  'currently away',
  'limited access to email',
  'will return on',
  'returning on',
];
const UNSUB_PHRASES = [
  'unsubscribe',
  'remove me',
  'take me off',
  'opt out',
  'stop emailing',
  'stop sending',
];
const NEGATIVE_PHRASES = [
  'not interested',
  'no thanks',
  'do not contact',
  "don't contact",
  'leave me alone',
  'spam',
];

export function extractReplyText(value) {
  const lines = String(value || '').split(/\r?\n/);
  const reply = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(On .+wrote:|[-_]{2,}\s*(Original Message|Forwarded message)|From:\s|>)/i.test(line)) break;
    if (/^\s*(---|--\s*)$/.test(line)) break;
    if (/^\s*unsubscribe\s*:\s*https?:\/\//i.test(line)) break;
    reply.push(line);
  }
  return reply.join('\n').trim();
}

export function classifyIncomingMessage(msg) {
  const from = String(msg.fromEmail || '').toLowerCase();
  const subject = String(msg.subject || '').toLowerCase();
  const rawText = String(msg.text || '').toLowerCase();
  const text = extractReplyText(msg.text).toLowerCase();
  const headers = msg.headers || {};
  const autoSubmitted = String(headers['auto-submitted'] || '').toLowerCase();
  const contentType = String(headers['content-type'] || '').toLowerCase();
  const failedRecipients = String(headers['x-failed-recipients'] || '').toLowerCase();

  // 1. Bounce / DSN detection
  const isBounceSender = BOUNCE_SENDERS.some((s) => from.includes(s));
  const isBounceContent =
    contentType.includes('delivery-status') ||
    failedRecipients !== '' ||
    subject.includes('delivery status notification') ||
    subject.includes('undeliverable') ||
    subject.includes('mail delivery failed') ||
    subject.includes('returned mail') ||
    text.includes('550 5.1.1') ||
    text.includes('address not found') ||
    text.includes('user unknown') ||
    text.includes('recipient address rejected');

  if (isBounceSender || isBounceContent) {
    let bouncedEmail = failedRecipients.split(/[,\s]+/)[0] || '';
    if (!bouncedEmail) {
      const match =
        rawText.match(/final-recipient:\s*(?:rfc822;)?\s*([^\s<>]+@[^\s<>]+)/i) ||
        rawText.match(/original-recipient:\s*(?:rfc822;)?\s*([^\s<>]+@[^\s<>]+)/i) ||
        rawText.match(/<([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})>/i);
      if (match) bouncedEmail = match[1].toLowerCase();
    }
    const statusCode = rawText.match(/\b([45])\.\d{1,3}\.\d{1,3}\b/)?.[1]
      || rawText.match(/\b([45])\d{2}\b/)?.[1]
      || '';
    const softWords = ['mailbox full', 'temporarily unavailable', 'try again later', 'greylist', 'resources temporarily'];
    const hardWords = ['user unknown', 'address not found', 'recipient address rejected', 'no such user', 'mailbox does not exist'];
    let bounceClass = 'hard';
    if (statusCode === '4' || softWords.some((word) => text.includes(word) || subject.includes(word))) bounceClass = 'soft';
    if (statusCode === '5' || hardWords.some((word) => text.includes(word) || subject.includes(word))) bounceClass = 'hard';
    return { kind: 'bounce', bouncedEmail, bounceClass };
  }

  // 2. Out-of-Office detection
  const hasAutoHeader =
    (autoSubmitted && autoSubmitted !== 'no') ||
    Boolean(headers['x-auto-response-suppress']) ||
    subject.startsWith('automatic reply:') ||
    subject.startsWith('out of office');

  if (hasAutoHeader || OOO_PHRASES.some((p) => subject.includes(p) || text.includes(p))) {
    return { kind: 'ooo' };
  }

  // 3. Unsubscribe request
  if (UNSUB_PHRASES.some((p) => subject.includes(p) || text.includes(p))) {
    return { kind: 'unsubscribe' };
  }

  // 4. Negative or positive/neutral human reply
  const isNegative = NEGATIVE_PHRASES.some((p) => text.includes(p));
  return { kind: 'reply', isNegative };
}

/**
 * Polls active inboxes and processes replies, OOO, bounces, and unsubscribes.
 */
async function replyBounceWorker({
  repo = getSharedRepository(),
  now = new Date(),
  poller = pollInboxMessages,
  oooDelayDays = 3,
  minBounceSample = 5,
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
  const leadByEmail = new Map(
    leads.map((l) => [String(l.email || '').trim().toLowerCase(), l])
  );
  const suppressedEmails = new Set(
    suppression_list.map((s) => String(s.email || '').trim().toLowerCase()).filter(Boolean)
  );

  // Lookup helpers for matching incoming messages to campaign_leads
  const clByMessageId = new Map();
  const clByThreadId = new Map();
  for (const cl of campaign_leads) {
    if (cl.message_id) clByMessageId.set(cl.message_id.trim(), cl);
    if (cl.thread_id) clByThreadId.set(cl.thread_id.trim(), cl);
  }

  const clById = new Map(campaign_leads.map((cl) => [cl.id, cl]));
  for (const log of send_log) {
    if (log.event_type === 'sent' && log.message_id && clById.has(log.campaign_lead_id)) clByMessageId.set(log.message_id.trim(), clById.get(log.campaign_lead_id));
  }

  const seenInboundIds = new Set(
    send_log.map((l) => l.message_id).filter(Boolean)
  );

  const dirtyCampaigns = new Map();
  const dirtyCampaignLeads = new Map();
  const dirtyInboxes = new Map();
  const dirtyLeads = new Map();
  const newSuppressions = [];
  const newLogs = [];

  const stats = {
    inboxesPolled: 0,
    replies: 0,
    oooDelayed: 0,
    bounces: 0,
    unsubscribes: 0,
    autoPausedCampaigns: 0,
    authErrors: 0,
  };

  for (const inbox of inboxes) {
    if (inbox.status !== 'active') continue;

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
        inbox.status = 'auth_error';
        inbox.pause_reason = `IMAP/Gmail poll auth error: ${err.message}`;
        dirtyInboxes.set(inbox.id, inbox);
        stats.authErrors += 1;
      }
      continue;
    }

    for (const msg of messages) {
      if (msg.messageId && seenInboundIds.has(msg.messageId)) continue;
      if (msg.messageId) seenInboundIds.add(msg.messageId);

      const classification = classifyIncomingMessage(msg);

      // Match campaign_lead via In-Reply-To / References / threadId / email
      let matchedCl = null;
      if (msg.inReplyTo && clByMessageId.has(msg.inReplyTo.trim())) {
        matchedCl = clByMessageId.get(msg.inReplyTo.trim());
      }
      if (!matchedCl && Array.isArray(msg.references)) {
        for (const ref of msg.references) {
          if (clByMessageId.has(ref.trim())) {
            matchedCl = clByMessageId.get(ref.trim());
            break;
          }
          if (clByThreadId.has(ref.trim())) {
            matchedCl = clByThreadId.get(ref.trim());
            break;
          }
        }
      }
      if (!matchedCl && msg.threadId && clByThreadId.has(msg.threadId.trim())) {
        matchedCl = clByThreadId.get(msg.threadId.trim());
      }
      if (!matchedCl) {
        const lookupEmail =
          classification.kind === 'bounce' && classification.bouncedEmail
            ? classification.bouncedEmail
            : msg.fromEmail;
        const matchedLead = leadByEmail.get(String(lookupEmail || '').toLowerCase());
        if (matchedLead) {
          matchedCl = campaign_leads.find(
            (cl) =>
              cl.lead_id === matchedLead.id &&
              cl.assigned_inbox_id === inbox.id &&
              ['pending', 'in_progress', 'completed'].includes(cl.status)
          );
        }
      }

      if (!matchedCl) continue;
      const campaign = campaignMap.get(matchedCl.campaign_id);
      const lead = leadMap.get(matchedCl.lead_id);
      if (!campaign || !lead) continue;

      const leadEmail = String(lead.email || '').trim().toLowerCase();

      const addSuppression = (reason, details) => {
        if (!leadEmail || suppressedEmails.has(leadEmail)) return;
        suppressedEmails.add(leadEmail);
        newSuppressions.push({
          id: crypto.randomUUID(),
          email: leadEmail,
          reason,
          source_campaign_id: campaign.id,
          details: String(details || '').slice(0, 300),
          created_at: nowIso,
        });
      };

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
        addSuppression('bounced', msg.subject || msg.text);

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
          error_message: msg.subject || 'Delivery bounce',
          created_at: nowIso,
        };
        newLogs.push(logRow);
        send_log.push(logRow);

        // Evaluate bounce threshold immediately
        const bounceCheck = evaluateBounceThreshold(campaign, send_log, minBounceSample);
        if (bounceCheck.exceeded && campaign.status === 'running') {
          campaign.status = 'paused';
          campaign.pause_reason = `Auto-paused: bounce rate ${bounceCheck.ratePct}% exceeded ${bounceCheck.threshold}%`;
          campaign.updated_at = nowIso;
          dirtyCampaigns.set(campaign.id, campaign);
          stats.autoPausedCampaigns += 1;
        }
      } else if (classification.kind === 'ooo') {
        stats.oooDelayed += 1;
        // Delay next step instead of stopping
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
        addSuppression('unsubscribed', msg.text || msg.subject);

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
          addSuppression(suppressionReason, extractReplyText(msg.text) || msg.subject);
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
  const repo = options.repo || getSharedRepository();
  return withWorkerLock(repo, () => replyBounceWorker({ ...options, repo }));
}
