import crypto from 'node:crypto';
import { getSharedRepository } from '../sheets/repository.js';

const ACTIVE_CAMPAIGN_STATUSES = new Set(['running', 'scheduled']);
const ACTIVE_LEAD_STATUSES = new Set(['pending', 'in_progress']);

export function parseLeadNames(lead) {
  const full = String(lead.name || '').trim();
  const parts = full ? full.split(/\s+/) : [];
  return {
    first_name: lead.first_name || parts[0] || '',
    last_name: lead.last_name || (parts.length > 1 ? parts.slice(1).join(' ') : ''),
  };
}

export async function createCampaign(input, repo = getSharedRepository()) {
  const now = new Date().toISOString();
  const campaignId = crypto.randomUUID();

  const campaign = {
    id: campaignId,
    name: String(input.name || 'Untitled Campaign').trim(),
    status: input.status || 'draft',
    lead_filter_json: input.lead_filter || {},
    inbox_ids_json: Array.isArray(input.inbox_ids) ? input.inbox_ids : [],
    per_inbox_daily_cap: Number(input.per_inbox_daily_cap ?? 30),
    rotation_rule: input.rotation_rule || 'round_robin',
    timezone: input.timezone || 'UTC',
    timezone_mode: input.timezone_mode || 'fixed',
    sending_days_json: Array.isArray(input.sending_days)
      ? input.sending_days
      : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    window_start: input.window_start || '09:00',
    window_end: input.window_end || '17:00',
    daily_limit: Number(input.daily_limit ?? 50),
    min_delay_sec: Number(input.min_delay_sec ?? 120),
    max_delay_sec: Number(input.max_delay_sec ?? 540),
    stop_on_reply: input.stop_on_reply ?? true,
    stop_on_bounce: input.stop_on_bounce ?? true,
    stop_on_unsubscribe: input.stop_on_unsubscribe ?? true,
    bounce_threshold_pct: Number(input.bounce_threshold_pct ?? 4),
    physical_address: String(input.physical_address || '').trim(),
    unsubscribe_text: String(input.unsubscribe_text || 'Unsubscribe').trim(),
    include_unsubscribe_footer: input.include_unsubscribe_footer ?? false,
    rr_cursor: 0,
    pause_reason: '',
    created_at: now,
    updated_at: now,
  };

  const rawSteps = Array.isArray(input.steps) ? input.steps : [];
  const steps = rawSteps.map((s, idx) => {
    const stepNumber = Number(s.step_number ?? idx + 1);
    return {
      id: crypto.randomUUID(),
      campaign_id: campaignId,
      step_number: stepNumber,
      delay_days_min: stepNumber === 1 ? 0 : Number(s.delay_days_min ?? s.delay_days ?? 2),
      delay_days_max: stepNumber === 1 ? 0 : Number(s.delay_days_max ?? s.delay_days ?? 3),
      subject: stepNumber === 1 ? String(s.subject || '').trim() : '',
      body: String(s.body || ''),
      variants_json: Array.isArray(s.variants) ? s.variants : [],
      created_at: now,
    };
  });

  await repo.flushBatch({
    appends: {
      campaigns: [campaign],
      campaign_steps: steps,
    },
  });

  return { campaign, steps };
}

export async function updateCampaign(campaignId, patch, repo = getSharedRepository()) {
  const { campaigns, campaign_steps } = await repo.loadTables(['campaigns', 'campaign_steps']);
  const existing = campaigns.find((c) => c.id === campaignId);
  if (!existing) {
    throw new Error(`Campaign not found: ${campaignId}`);
  }

  const now = new Date().toISOString();
  const updatedCampaign = {
    ...existing,
    name: patch.name !== undefined ? String(patch.name).trim() : existing.name,
    lead_filter_json: patch.lead_filter !== undefined ? patch.lead_filter : existing.lead_filter_json,
    inbox_ids_json: patch.inbox_ids !== undefined ? patch.inbox_ids : existing.inbox_ids_json,
    per_inbox_daily_cap:
      patch.per_inbox_daily_cap !== undefined
        ? Number(patch.per_inbox_daily_cap)
        : existing.per_inbox_daily_cap,
    rotation_rule: patch.rotation_rule ?? existing.rotation_rule,
    timezone: patch.timezone ?? existing.timezone,
    timezone_mode: patch.timezone_mode ?? existing.timezone_mode,
    sending_days_json:
      patch.sending_days !== undefined ? patch.sending_days : existing.sending_days_json,
    window_start: patch.window_start ?? existing.window_start,
    window_end: patch.window_end ?? existing.window_end,
    daily_limit: patch.daily_limit !== undefined ? Number(patch.daily_limit) : existing.daily_limit,
    min_delay_sec:
      patch.min_delay_sec !== undefined ? Number(patch.min_delay_sec) : existing.min_delay_sec,
    max_delay_sec:
      patch.max_delay_sec !== undefined ? Number(patch.max_delay_sec) : existing.max_delay_sec,
    stop_on_reply: patch.stop_on_reply ?? existing.stop_on_reply,
    stop_on_bounce: patch.stop_on_bounce ?? existing.stop_on_bounce,
    stop_on_unsubscribe: patch.stop_on_unsubscribe ?? existing.stop_on_unsubscribe,
    bounce_threshold_pct:
      patch.bounce_threshold_pct !== undefined
        ? Number(patch.bounce_threshold_pct)
        : existing.bounce_threshold_pct,
    physical_address:
      patch.physical_address !== undefined
        ? String(patch.physical_address).trim()
        : existing.physical_address,
    unsubscribe_text:
      patch.unsubscribe_text !== undefined
        ? String(patch.unsubscribe_text).trim()
        : existing.unsubscribe_text,
    include_unsubscribe_footer:
      patch.include_unsubscribe_footer !== undefined
        ? Boolean(patch.include_unsubscribe_footer)
        : existing.include_unsubscribe_footer ?? false,
    updated_at: now,
  };

  const stepUpserts = [];
  if (Array.isArray(patch.steps)) {
    const existingByStepNum = new Map(
      campaign_steps
        .filter((s) => s.campaign_id === campaignId)
        .map((s) => [Number(s.step_number), s])
    );

    for (let i = 0; i < patch.steps.length; i++) {
      const s = patch.steps[i];
      const stepNumber = Number(s.step_number ?? i + 1);
      const prev = existingByStepNum.get(stepNumber);
      stepUpserts.push({
        id: prev?.id || s.id || crypto.randomUUID(),
        campaign_id: campaignId,
        step_number: stepNumber,
        delay_days_min: stepNumber === 1 ? 0 : Number(s.delay_days_min ?? s.delay_days ?? 2),
        delay_days_max: stepNumber === 1 ? 0 : Number(s.delay_days_max ?? s.delay_days ?? 3),
        subject: stepNumber === 1 ? String(s.subject || '').trim() : '',
        body: String(s.body || ''),
        variants_json: Array.isArray(s.variants) ? s.variants : prev?.variants_json || [],
        created_at: prev?.created_at || now,
      });
    }
  }

  await repo.flushBatch({
    upserts: {
      campaigns: [updatedCampaign],
      ...(stepUpserts.length > 0 ? { campaign_steps: stepUpserts } : {}),
    },
  });

  return { campaign: updatedCampaign, updatedSteps: stepUpserts };
}

/**
 * Assigns leads to a campaign by explicit IDs or targeting filters, enforcing:
 * - Only verified valid emails (skips Invalid / Unverified)
 * - Global suppression list check
 * - Cross-campaign active deduplication
 */
export async function assignLeadsToCampaign(
  campaignId,
  targeting = {},
  repo = getSharedRepository()
) {
  const { campaigns, leads, campaign_leads, suppression_list } = await repo.loadTables([
    'campaigns',
    'leads',
    'campaign_leads',
    'suppression_list',
  ]);

  const campaign = campaigns.find((c) => c.id === campaignId);
  if (!campaign) throw new Error(`Campaign not found: ${campaignId}`);

  const filter = {
    ...(campaign.lead_filter_json || {}),
    ...targeting,
  };

  const allowedVerifications = new Set(
    (Array.isArray(filter.verification_allowed) && filter.verification_allowed.length > 0
      ? filter.verification_allowed
      : ['Valid']
    ).map((v) => String(v).toLowerCase())
  );

  const targetListNames = Array.isArray(filter.list_names)
    ? new Set(filter.list_names.map((n) => String(n).trim().toLowerCase()))
    : null;

  const targetLeadIds = Array.isArray(filter.lead_ids) ? new Set(filter.lead_ids) : null;

  const suppressedEmails = new Set(
    suppression_list.map((s) => String(s.email || '').trim().toLowerCase()).filter(Boolean)
  );

  const activeCampaignIds = new Set(
    campaigns.filter((c) => ACTIVE_CAMPAIGN_STATUSES.has(c.status)).map((c) => c.id)
  );

  const activeElsewhereLeadIds = new Set();
  const alreadyInThisCampaignLeadIds = new Set();

  for (const cl of campaign_leads) {
    if (cl.campaign_id === campaignId) {
      alreadyInThisCampaignLeadIds.add(cl.lead_id);
    } else if (activeCampaignIds.has(cl.campaign_id) && ACTIVE_LEAD_STATUSES.has(cl.status)) {
      activeElsewhereLeadIds.add(cl.lead_id);
    }
  }

  const now = new Date().toISOString();
  const toInsert = [];
  const skipped = {
    already_in_campaign: 0,
    active_in_other_campaign: 0,
    suppressed: 0,
    unverified_or_invalid: 0,
  };

  for (const lead of leads) {
    if (targetLeadIds && !targetLeadIds.has(lead.id)) continue;
    if (
      targetListNames &&
      targetListNames.size > 0 &&
      !targetListNames.has(String(lead.list_name || '').trim().toLowerCase())
    ) {
      continue;
    }

    if (alreadyInThisCampaignLeadIds.has(lead.id)) {
      skipped.already_in_campaign += 1;
      continue;
    }

    const email = String(lead.email || '').trim().toLowerCase();
    if (!email || !allowedVerifications.has(String(lead.verification || '').toLowerCase())) {
      skipped.unverified_or_invalid += 1;
      continue;
    }

    if (suppressedEmails.has(email)) {
      skipped.suppressed += 1;
      continue;
    }

    if (activeElsewhereLeadIds.has(lead.id)) {
      skipped.active_in_other_campaign += 1;
      continue;
    }

    toInsert.push({
      id: crypto.randomUUID(),
      campaign_id: campaignId,
      lead_id: lead.id,
      assigned_inbox_id: '',
      current_step: 0,
      status: 'pending',
      skip_reason: '',
      next_send_at: now,
      last_sent_at: '',
      thread_id: '',
      message_id: '',
      step1_subject: '',
      variant_id: '',
      error_count: 0,
      last_error: '',
      updated_at: now,
    });
  }

  if (toInsert.length > 0) {
    await repo.appendRows('campaign_leads', toInsert);
  }

  return {
    added: toInsert.length,
    skipped,
  };
}

export async function launchCampaign(campaignId, options = {}, repo = getSharedRepository()) {
  const { campaigns, campaign_steps, campaign_leads, inboxes } = await repo.loadTables([
    'campaigns',
    'campaign_steps',
    'campaign_leads',
    'inboxes',
  ]);

  const campaign = campaigns.find((c) => c.id === campaignId);
  if (!campaign) throw new Error(`Campaign not found: ${campaignId}`);

  const steps = campaign_steps
    .filter((s) => s.campaign_id === campaignId)
    .sort((a, b) => a.step_number - b.step_number);

  if (steps.length === 0) {
    throw new Error('Cannot launch campaign with zero steps.');
  }
  if (!steps[0].subject || !steps[0].body) {
    throw new Error('Step 1 must have a subject and body before launch.');
  }
  if (!campaign.physical_address) {
    throw new Error('Compliance physical_address is required before launch.');
  }

  const assignedInboxes = inboxes.filter(
    (i) => (campaign.inbox_ids_json || []).includes(i.id) && i.status === 'active'
  );
  if (assignedInboxes.length === 0) {
    throw new Error('Campaign must have at least one active inbox before launch.');
  }

  const now = new Date().toISOString();
  const nextStatus = options.scheduled_at ? 'scheduled' : 'running';

  const updatedCampaign = {
    ...campaign,
    status: nextStatus,
    pause_reason: '',
    updated_at: now,
  };

  // Ensure pending leads have a next_send_at
  const leadUpdates = [];
  const startAt = options.scheduled_at || now;
  for (const cl of campaign_leads) {
    if (cl.campaign_id === campaignId && cl.status === 'pending' && !cl.next_send_at) {
      leadUpdates.push({ ...cl, next_send_at: startAt, updated_at: now });
    }
  }

  await repo.flushBatch({
    upserts: {
      campaigns: [updatedCampaign],
      ...(leadUpdates.length > 0 ? { campaign_leads: leadUpdates } : {}),
    },
  });

  return updatedCampaign;
}

export async function pauseCampaign(
  campaignId,
  reason = 'Paused by user',
  repo = getSharedRepository()
) {
  const campaigns = await repo.getAll('campaigns');
  const campaign = campaigns.find((c) => c.id === campaignId);
  if (!campaign) throw new Error(`Campaign not found: ${campaignId}`);

  // Progress on campaign_leads (current_step, thread_id, next_send_at, status) is untouched
  const updated = {
    ...campaign,
    status: 'paused',
    pause_reason: reason,
    updated_at: new Date().toISOString(),
  };

  await repo.upsertRows('campaigns', [updated]);
  return updated;
}

export async function resumeCampaign(campaignId, repo = getSharedRepository()) {
  const campaigns = await repo.getAll('campaigns');
  const campaign = campaigns.find((c) => c.id === campaignId);
  if (!campaign) throw new Error(`Campaign not found: ${campaignId}`);

  if (campaign.status !== 'paused' && campaign.status !== 'scheduled') {
    throw new Error(`Only paused or scheduled campaigns can be resumed (current: ${campaign.status}).`);
  }

  const updated = {
    ...campaign,
    status: 'running',
    pause_reason: '',
    updated_at: new Date().toISOString(),
  };

  await repo.upsertRows('campaigns', [updated]);
  return updated;
}

export async function deleteCampaign(campaignId, repo = getSharedRepository()) {
  const { deleted } = await repo.deleteWhere('campaigns', (c) => c.id === campaignId);
  if (deleted === 0) {
    throw new Error(`Campaign not found: ${campaignId}`);
  }
  await repo.deleteWhere('campaign_steps', (s) => s.campaign_id === campaignId);
  await repo.deleteWhere('campaign_leads', (cl) => cl.campaign_id === campaignId);
  return { deleted: true, id: campaignId };
}
