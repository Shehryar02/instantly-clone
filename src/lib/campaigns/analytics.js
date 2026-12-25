export function computeCampaignAnalytics(campaignId, { campaignLeads = [], sendLogs = [], inboxes = [], from = '', to = '' } = {}) {
  const leads = campaignLeads.filter((cl) => cl.campaign_id === campaignId);
  const logs = sendLogs.filter((l) => {
    if (l.campaign_id !== campaignId) return false;
    if (from && String(l.created_at || '') < from) return false;
    if (to && String(l.created_at || '') > to) return false;
    return true;
  });
  const inboxEmailById = new Map(inboxes.map((i) => [i.id, i.email]));

  let sent = 0;
  let failed = 0;
  let replied = 0;
  let oooReplied = 0;
  let bounced = 0;
  let unsubscribed = 0;

  const perStepReplies = {};
  const perInboxSent = {};

  for (const log of logs) {
    switch (log.event_type) {
      case 'sent': {
        sent += 1;
        if (log.inbox_id) {
          if (!perInboxSent[log.inbox_id]) {
            perInboxSent[log.inbox_id] = {
              inbox_id: log.inbox_id,
              email: inboxEmailById.get(log.inbox_id) || '',
              sent: 0,
            };
          }
          perInboxSent[log.inbox_id].sent += 1;
        }
        break;
      }
      case 'failed':
        failed += 1;
        break;
      case 'replied': {
        replied += 1;
        const stepKey = String(log.step_number || 1);
        perStepReplies[stepKey] = (perStepReplies[stepKey] || 0) + 1;
        break;
      }
      case 'ooo_replied':
        oooReplied += 1;
        break;
      case 'bounced':
        bounced += 1;
        break;
      case 'unsubscribed':
        unsubscribed += 1;
        break;
      default:
        break;
    }
  }

  let leadsRemaining = 0;
  let completed = 0;
  let skipped = 0;
  let paused = 0;

  for (const cl of leads) {
    if (cl.status === 'pending' || cl.status === 'in_progress') {
      leadsRemaining += 1;
    } else if (cl.status === 'completed') {
      completed += 1;
    } else if (cl.status === 'skipped') {
      skipped += 1;
    } else if (cl.status === 'paused') {
      paused += 1;
    }
  }

  const bounceRatePct = sent > 0 ? Number(((bounced / sent) * 100).toFixed(2)) : 0;
  const replyRatePct = sent > 0 ? Number(((replied / sent) * 100).toFixed(2)) : 0;

  return {
    campaign_id: campaignId,
    total_leads: leads.length,
    leads_remaining: leadsRemaining,
    completed,
    skipped,
    paused,
    sent,
    failed,
    replied,
    ooo_replied: oooReplied,
    bounced,
    unsubscribed,
    reply_rate_pct: replyRatePct,
    bounce_rate_pct: bounceRatePct,
    per_step_replies: perStepReplies,
    per_inbox_sent: Object.values(perInboxSent),
  };
}

/**
 * Computes step counts per campaign in a single grouped Prisma query (with InMemoryRepository fallback).
 */
export async function getStepCountsByCampaign(repo) {
  const counts = new Map();
  if (typeof repo?.prisma?.campaignStep?.groupBy === 'function') {
    const grouped = await repo.prisma.campaignStep.groupBy({
      by: ['campaign_id'],
      _count: { _all: true },
    });
    for (const row of grouped) {
      counts.set(row.campaign_id, Number(row._count?._all || 0));
    }
    return counts;
  }
  const steps = await repo.getAll('campaign_steps');
  for (const step of steps) {
    counts.set(step.campaign_id, (counts.get(step.campaign_id) || 0) + 1);
  }
  return counts;
}
