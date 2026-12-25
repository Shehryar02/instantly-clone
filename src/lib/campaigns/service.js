import { withWorkerLock } from './worker-state.js';
import crypto from 'node:crypto';
import { getSharedRepository } from '../db/repository.js';
import { renderEmailTemplate } from '../template/renderer.js';
import { resolvePublicAppUrl } from '../app-url.js';

const ACTIVE_CAMPAIGN_STATUSES = new Set(['running', 'scheduled']);
const ACTIVE_LEAD_STATUSES = new Set(['pending', 'in_progress']);

function validateSettings(input) {
  for (const key of ['daily_limit', 'per_inbox_daily_cap', 'min_delay_sec', 'max_delay_sec', 'bounce_threshold_pct']) {
    if (input[key] !== undefined && (!Number.isFinite(Number(input[key])) || Number(input[key]) < 0)) throw new Error(`${key} must be a non-negative number`);
  }
  if (Number(input.max_delay_sec) < Number(input.min_delay_sec)) throw new Error('Maximum delay must be at least the minimum delay');
  if (input.timezone) new Intl.DateTimeFormat('en', { timeZone: input.timezone }).format(new Date());
  if (input.window_start && input.window_end && input.window_start >= input.window_end) throw new Error('Sending window end must be after its start');
  if (input.sending_days && !input.sending_days.length) throw new Error('Select at least one sending day');
  if (Array.isArray(input.steps)) {
    input.steps.forEach((step, index) => {
      if (Number(step.step_number ?? index + 1) !== index + 1) throw new Error('Email steps must be numbered consecutively');
      if (index && (Number(step.delay_days_min ?? step.delay_days ?? 2) < 0 || Number(step.delay_days_max ?? step.delay_days ?? 3) < Number(step.delay_days_min ?? step.delay_days ?? 2))) throw new Error('Follow-up delay range is invalid');
    });
  }
}

export function parseLeadNames(lead) {
  const full = String(lead.name || '').trim();
  const parts = full ? full.split(/\s+/) : [];
  return {
    first_name: lead.first_name || parts[0] || '',
    last_name: lead.last_name || (parts.length > 1 ? parts.slice(1).join(' ') : ''),
  };
}

async function createCampaignUnlocked(input, repo = getSharedRepository()) {
  validateSettings(input);
  const now = new Date().toISOString();
  const campaignId = crypto.randomUUID();

  const campaign = {
    id: campaignId,
    name: String(input.name || 'Untitled Campaign').trim(),
    status: 'draft',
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
    include_unsubscribe_footer: input.include_unsubscribe_footer ?? true,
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
      delay_hours_min: stepNumber === 1 ? 0 : Number(s.delay_hours_min ?? 0),
      delay_hours_max: stepNumber === 1 ? 0 : Number(s.delay_hours_max ?? s.delay_hours_min ?? 0),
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

async function updateCampaignUnlocked(campaignId, patch, repo = getSharedRepository()) {
  const { campaigns, campaign_steps } = await repo.loadTables(['campaigns', 'campaign_steps']);
  const existing = campaigns.find((c) => c.id === campaignId);
  if (!existing) {
    throw new Error(`Campaign not found: ${campaignId}`);
  }

  validateSettings({ ...existing, ...patch });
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
        : existing.include_unsubscribe_footer ?? true,
    updated_at: now,
  };

  if (Array.isArray(patch.steps) && ['running', 'scheduled'].includes(existing.status)) {
    throw new Error('Pause the campaign before editing its email sequence.');
  }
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
        delay_hours_min: stepNumber === 1 ? 0 : Number(s.delay_hours_min ?? prev?.delay_hours_min ?? 0),
        delay_hours_max: stepNumber === 1 ? 0 : Number(s.delay_hours_max ?? s.delay_hours_min ?? prev?.delay_hours_max ?? 0),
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

  if (Array.isArray(patch.steps)) {
    const keepIds = new Set(stepUpserts.map((step) => step.id));
    await repo.deleteWhere('campaign_steps', (step) => step.campaign_id === campaignId && !keepIds.has(step.id));
  }
  return { campaign: updatedCampaign, updatedSteps: stepUpserts };
}

/**
 * Assigns leads to a campaign by explicit IDs or targeting filters, enforcing:
 * - Only verified valid emails (skips Invalid / Unverified)
 * - Global suppression list check
 * - Cross-campaign active deduplication
 */
async function assignLeadsToCampaignUnlocked(
  campaignId,
  targeting = {},
  repo = getSharedRepository(),
  clock = new Date(),
  options = {}
) {
  const { campaigns, leads, campaign_leads, suppression_list } = await repo.loadTables([
    'campaigns',
    'leads',
    'campaign_leads',
    'suppression_list',
  ]);

  const campaign = campaigns.find((c) => c.id === campaignId) || (options.allowMissingCampaign
    ? { id: campaignId || '', lead_filter_json: {}, status: 'draft' }
    : null);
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

  const now = clock.toISOString();
  const toInsert = [];
  const skipped = {
    already_in_campaign: 0,
    active_in_other_campaign: 0,
    suppressed: 0,
    unverified_or_invalid: 0,
  };
  const skippedLeads = [];
  const noteSkip = (reason, lead) => {
    skipped[reason] += 1;
    if (skippedLeads.length < 25) {
      skippedLeads.push({
        email: String(lead.email || '').trim().toLowerCase(),
        name: lead.name || '',
        reason,
      });
    }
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
      noteSkip('already_in_campaign', lead);
      continue;
    }

    const email = String(lead.email || '').trim().toLowerCase();
    if (!email || !allowedVerifications.has(String(lead.verification || '').toLowerCase())) {
      noteSkip('unverified_or_invalid', lead);
      continue;
    }

    if (suppressedEmails.has(email)) {
      noteSkip('suppressed', lead);
      continue;
    }

    if (activeElsewhereLeadIds.has(lead.id)) {
      noteSkip('active_in_other_campaign', lead);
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

  if (toInsert.length > 0 && !options.dryRun) {
    await repo.appendRows('campaign_leads', toInsert);
  }

  const skippedTotal = Object.values(skipped).reduce((sum, count) => sum + count, 0);
  return {
    added: toInsert.length,
    skipped,
    skipped_leads: skippedLeads,
    skipped_total: skippedTotal,
    dry_run: Boolean(options.dryRun),
  };
}

async function launchCampaignUnlocked(campaignId, options = {}, repo = getSharedRepository()) {
  const { campaigns, campaign_steps, campaign_leads, inboxes, leads } = await repo.loadTables([
    'campaigns',
    'campaign_steps',
    'campaign_leads',
    'inboxes',
    'leads',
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
  if (steps.some((step, index) => Number(step.step_number) !== index + 1 || !step.body?.trim())) throw new Error('Every sequence step needs a body and consecutive step number.');
  validateSettings({ ...campaign, sending_days: campaign.sending_days_json });
  if (!campaign_leads.some((lead) => lead.campaign_id === campaignId && ['pending', 'in_progress'].includes(lead.status))) throw new Error('Enroll at least one eligible lead before launch.');
  if (!campaign.physical_address) {
    throw new Error('Compliance physical_address is required before launch.');
  }
  resolvePublicAppUrl();

  const assignedInboxes = inboxes.filter(
    (i) => (campaign.inbox_ids_json || []).includes(i.id) && i.status === 'active'
  );
  if (assignedInboxes.length === 0) {
    throw new Error('Campaign must have at least one active inbox before launch.');
  }

  const leadById = new Map(leads.map((lead) => [lead.id, lead]));
  const activeEnrollments = campaign_leads.filter((row) => row.campaign_id === campaignId && ['pending', 'in_progress'].includes(row.status));
  const problems = [];
  for (const enrollment of activeEnrollments) {
    const lead = leadById.get(enrollment.lead_id);
    if (!lead) {
      problems.push({ leadId: enrollment.lead_id, email: '', variable: 'lead' });
      continue;
    }
    for (const step of steps) {
      const rendered = renderEmailTemplate({
        previewMode: true,
        subjectTemplate: step.subject,
        bodyTemplate: step.body,
        lead,
        campaign,
        isFollowUp: Number(step.step_number) > 1,
        step1Subject: steps[0]?.subject || '',
      });
      for (const variable of rendered.missingVariables || []) {
        problems.push({ leadId: lead.id, email: lead.email || '', variable });
      }
    }
  }
  const problemLeadIds = new Set(problems.map((problem) => problem.leadId));
  if (problems.length && !options.skip_problem_leads) {
    const error = new Error(`Missing variables: ${problems.slice(0, 8).map((problem) => `${problem.email || problem.leadId} (${problem.variable})`).join(', ')}`);
    error.code = 'preflight';
    error.fields = problems;
    throw error;
  }

  const now = new Date().toISOString();
  const scheduledDate = options.scheduled_at ? new Date(options.scheduled_at) : null;
  if (scheduledDate && !Number.isFinite(scheduledDate.getTime())) throw new Error('Invalid scheduled start date');
  const nextStatus = scheduledDate && scheduledDate.getTime() > Date.now() ? 'scheduled' : 'running';

  const updatedCampaign = {
    ...campaign,
    status: nextStatus,
    scheduled_at: scheduledDate?.toISOString() || '',
    pause_reason: '',
    updated_at: now,
  };

  const leadUpdates = [];
  const startAt = options.scheduled_at || now;
  for (const cl of campaign_leads) {
    if (cl.campaign_id !== campaignId || cl.status !== 'pending') continue;
    if (problemLeadIds.has(cl.lead_id)) {
      leadUpdates.push({ ...cl, status: 'skipped', skip_reason: 'missing_variable', next_send_at: '', updated_at: now });
      continue;
    }
    leadUpdates.push({ ...cl, next_send_at: startAt, updated_at: now });
  }
  const remaining = activeEnrollments.filter((row) => !problemLeadIds.has(row.lead_id));
  if (remaining.length === 0) throw new Error('Enroll at least one eligible lead before launch.');

  await repo.flushBatch({
    upserts: {
      campaigns: [updatedCampaign],
      ...(leadUpdates.length > 0 ? { campaign_leads: leadUpdates } : {}),
    },
  });

  return updatedCampaign;
}

async function pauseCampaignUnlocked(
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

async function resumeCampaignUnlocked(campaignId, repo = getSharedRepository()) {
  const campaigns = await repo.getAll('campaigns');
  const campaign = campaigns.find((c) => c.id === campaignId);
  if (!campaign) throw new Error(`Campaign not found: ${campaignId}`);

  if (campaign.status !== 'paused' && campaign.status !== 'scheduled') {
    throw new Error(`Only paused or scheduled campaigns can be resumed (current: ${campaign.status}).`);
  }

  const updated = {
    ...campaign,
    status: 'running',
    scheduled_at: '',
    pause_reason: '',
    updated_at: new Date().toISOString(),
  };

  await repo.upsertRows('campaigns', [updated]);
  return updated;
}

async function deleteCampaignUnlocked(campaignId, repo = getSharedRepository()) {
  const { deleted } = await repo.deleteWhere('campaigns', (c) => c.id === campaignId);
  if (deleted === 0) {
    throw new Error(`Campaign not found: ${campaignId}`);
  }
  await repo.deleteWhere('campaign_steps', (s) => s.campaign_id === campaignId);
  await repo.deleteWhere('campaign_leads', (cl) => cl.campaign_id === campaignId);
  await repo.deleteWhere('send_log', (row) => row.campaign_id === campaignId);
  return { deleted: true, id: campaignId };
}

async function stopCampaignUnlocked(campaignId, repo = getSharedRepository()) {
  const { campaigns, campaign_leads } = await repo.loadTables(['campaigns', 'campaign_leads']);
  const campaign = campaigns.find((c) => c.id === campaignId);
  if (!campaign) throw new Error(`Campaign not found: ${campaignId}`);
  const now = new Date().toISOString();
  const updated = {
    ...campaign,
    status: 'stopped',
    pause_reason: 'Stopped by user',
    updated_at: now,
  };
  const leadUpdates = campaign_leads
    .filter((cl) => cl.campaign_id === campaignId && ['pending', 'in_progress'].includes(cl.status))
    .map((cl) => ({ ...cl, status: 'stopped', next_send_at: '', updated_at: now }));
  await repo.flushBatch({
    upserts: {
      campaigns: [updated],
      ...(leadUpdates.length ? { campaign_leads: leadUpdates } : {}),
    },
  });
  return updated;
}

export async function createCampaign(...args) {
  const repo = args[1] || getSharedRepository();
  args[1] = repo;
  const result = await withWorkerLock(repo, () => createCampaignUnlocked(...args));
  if (result?.busy) throw new Error('Another operation is running. Please wait and retry.');
  return result;
}

export async function updateCampaign(...args) {
  const repo = args[2] || getSharedRepository();
  args[2] = repo;
  const result = await withWorkerLock(repo, () => updateCampaignUnlocked(...args));
  if (result?.busy) throw new Error('Another operation is running. Please wait and retry.');
  return result;
}

export async function assignLeadsToCampaign(...args) {
  const repo = args[2] || getSharedRepository();
  args[2] = repo;
  const result = await withWorkerLock(repo, () => assignLeadsToCampaignUnlocked(...args));
  if (result?.busy) throw new Error('Another operation is running. Please wait and retry.');
  return result;
}

export async function previewLeadAssignment(campaignId, targeting = {}, repo = getSharedRepository()) {
  const result = await withWorkerLock(repo, () => assignLeadsToCampaignUnlocked(
    campaignId,
    targeting,
    repo,
    new Date(),
    { dryRun: true, allowMissingCampaign: !campaignId },
  ));
  if (result?.busy) throw new Error('Another operation is running. Please wait and retry.');
  return result;
}

export async function launchCampaign(...args) {
  const repo = args[2] || getSharedRepository();
  args[2] = repo;
  const result = await withWorkerLock(repo, () => launchCampaignUnlocked(...args));
  if (result?.busy) throw new Error('Another operation is running. Please wait and retry.');
  return result;
}

export async function pauseCampaign(...args) {
  const repo = args[2] || getSharedRepository();
  args[2] = repo;
  const result = await withWorkerLock(repo, () => pauseCampaignUnlocked(...args));
  if (result?.busy) throw new Error('Another operation is running. Please wait and retry.');
  return result;
}

export async function resumeCampaign(...args) {
  const repo = args[1] || getSharedRepository();
  args[1] = repo;
  const result = await withWorkerLock(repo, () => resumeCampaignUnlocked(...args));
  if (result?.busy) throw new Error('Another operation is running. Please wait and retry.');
  return result;
}

export async function deleteCampaign(...args) {
  const repo = args[1] || getSharedRepository();
  args[1] = repo;
  const result = await withWorkerLock(repo, () => deleteCampaignUnlocked(...args));
  if (result?.busy) throw new Error('Another operation is running. Please wait and retry.');
  return result;
}

export async function stopCampaign(...args) {
  const repo = args[1] || getSharedRepository();
  args[1] = repo;
  const result = await withWorkerLock(repo, () => stopCampaignUnlocked(...args));
  if (result?.busy) throw new Error('Another operation is running. Please wait and retry.');
  return result;
}
