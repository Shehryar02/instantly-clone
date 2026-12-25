const LAUNCHED_CAMPAIGN_STATUSES = new Set([
  'running',
  'paused',
  'scheduled',
  'stopped',
  'completed',
]);

/**
 * Safely deletes leads by ID (Modified Option 1 — no schema change):
 * - Blocks leads that have any send_log history OR belong to any campaign that was
 *   ever launched (running, paused, scheduled, stopped, completed).
 * - Allows deleting leads only in never-launched draft campaigns or in no campaign.
 * - Never removes suppression_list entries or send_log / delivery_journals history.
 * - Cascades campaign_leads rows for deleted draft-only leads (matching Prisma onDelete: Cascade).
 */
export async function deleteLeadsSafely(repo, rawIds) {
  const uniqueIds = Array.from(
    new Set((Array.isArray(rawIds) ? rawIds : [rawIds]).map((id) => String(id || '').trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) {
    return { deleted_count: 0, blocked_count: 0, not_found_count: 0, deleted_ids: [], blocked: [] };
  }

  const { leads, campaigns, campaign_leads, send_log } = await repo.loadTables([
    'leads',
    'campaigns',
    'campaign_leads',
    'send_log',
  ]);

  const leadById = new Map(leads.map((l) => [l.id, l]));
  const campaignById = new Map(campaigns.map((c) => [c.id, c]));

  const leadsWithSendHistory = new Set();
  for (const log of send_log || []) {
    if (log.lead_id) leadsWithSendHistory.add(log.lead_id);
  }

  const launchedCampaignByLeadId = new Map();
  for (const cl of campaign_leads || []) {
    const camp = campaignById.get(cl.campaign_id);
    if (!camp || !LAUNCHED_CAMPAIGN_STATUSES.has(camp.status)) continue;
    if (!launchedCampaignByLeadId.has(cl.lead_id)) {
      launchedCampaignByLeadId.set(cl.lead_id, camp);
    }
  }

  const toDeleteIds = [];
  const blocked = [];
  let notFoundCount = 0;

  for (const id of uniqueIds) {
    const lead = leadById.get(id);
    if (!lead) {
      notFoundCount += 1;
      continue;
    }

    const launchedCamp = launchedCampaignByLeadId.get(id);
    if (launchedCamp) {
      blocked.push({
        id: lead.id,
        email: lead.email,
        campaign_id: launchedCamp.id,
        campaign_name: launchedCamp.name,
        campaign_status: launchedCamp.status,
        reason: `Cannot delete ${lead.email} because it belongs to ${launchedCamp.status} campaign "${launchedCamp.name}". Add this email to Suppression instead if you want to stop emailing them.`,
      });
      continue;
    }

    if (leadsWithSendHistory.has(id)) {
      blocked.push({
        id: lead.id,
        email: lead.email,
        reason: `Cannot delete ${lead.email} because it has existing send history. Add this email to Suppression instead if you want to stop emailing them.`,
      });
      continue;
    }

    toDeleteIds.push(id);
  }

  if (toDeleteIds.length > 0) {
    const deleteSet = new Set(toDeleteIds);
    // Delete Lead rows; Prisma cascades draft campaign_leads via onDelete: Cascade.
    // send_log, delivery_journals, and suppression_list remain intact.
    await repo.deleteWhere('leads', (row) => deleteSet.has(row.id));
    // Mirror cascade in InMemoryRepository (no-op in PostgreSQL where rows already cascaded).
    await repo.deleteWhere('campaign_leads', (row) => deleteSet.has(row.lead_id));
  }

  return {
    deleted_count: toDeleteIds.length,
    blocked_count: blocked.length,
    not_found_count: notFoundCount,
    deleted_ids: toDeleteIds,
    blocked,
  };
}
