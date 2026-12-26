import { withWorkerLock } from './worker-state.js';
import { reopenDefinitivelyFailedDelivery } from './delivery-state.js';
import { parseHhMm } from './schedule-math.js';
import crypto from 'node:crypto';
import { getSharedRepository } from '../db/repository.js';
import { renderEmailTemplate } from '../template/renderer.js';
import { resolvePublicAppUrl } from '../app-url.js';

const ACTIVE_CAMPAIGN_STATUSES = new Set(['running', 'scheduled']);
const ACTIVE_LEAD_STATUSES = new Set(['pending', 'in_progress']);
const VALID_SENDING_DAYS = new Set(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
const VALID_HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/;

function validateSettings(input) {
  for (const key of ['daily_limit', 'per_inbox_daily_cap', 'min_delay_sec', 'max_delay_sec', 'bounce_threshold_pct']) {
    if (input[key] !== undefined && (!Number.isFinite(Number(input[key])) || Number(input[key]) < 0)) throw new Error(`${key} must be a non-negative number`);
  }
  if (Number(input.max_delay_sec) < Number(input.min_delay_sec)) throw new Error('Maximum delay must be at least the minimum delay');
  if (input.timezone) new Intl.DateTimeFormat('en', { timeZone: input.timezone }).format(new Date());
  if (input.window_start !== undefined && !VALID_HHMM.test(String(input.window_start))) {
    throw new Error('Sending window start must be a valid 24-hour time (HH:MM)');
  }
  if (input.window_end !== undefined && !VALID_HHMM.test(String(input.window_end))) {
    throw new Error('Sending window end must be a valid 24-hour time (HH:MM)');
  }
  if (input.window_start && input.window_end) {
    const startMin = parseHhMm(input.window_start, -1);
    const endMin = parseHhMm(input.window_end, -1);
    if (startMin >= endMin) throw new Error('Sending window end must be after its start');
  }
  if (input.sending_days !== undefined) {
    if (!Array.isArray(input.sending_days) || !input.sending_days.length) {
      throw new Error('Select at least one sending day');
    }
    const badDays = input.sending_days.filter((day) => !VALID_SENDING_DAYS.has(String(day)));
    if (badDays.length > 0) {
      throw new Error(`Invalid sending day(s): ${badDays.join(', ')}. Use Sun, Mon, Tue, Wed, Thu, Fri, Sat.`);
    }
  }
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
  if (!String(campaign.physical_address || '').trim()) {
    throw new Error(
      'Cannot launch campaign because compliance physical_address is missing. Email regulations require a physical mailing address in the footer. Edit the campaign Details to add your mailing address, then try launching again.'
    );
  }
  resolvePublicAppUrl();

  const assignedInboxes = inboxes.filter(
    (i) => (campaign.inbox_ids_json || []).includes(i.id) && i.status === 'active'
  );
  if (assignedInboxes.length === 0) {
    throw new Error(
      'Cannot launch campaign because no assigned sender mailbox is active. All selected mailboxes are paused, removed, or have authentication errors. Activate or reconnect a mailbox in Inboxes (or assign an active inbox in campaign Details), then try launching again.'
    );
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
      const variants = Array.isArray(step.variants_json) && step.variants_json.length > 0
        ? step.variants_json.map((v) => ({
            subject: v.subject ?? step.subject,
            body: v.body ?? step.body,
          }))
        : [{ subject: step.subject, body: step.body }];
      const seenVars = new Set();
      for (const variant of variants) {
        const rendered = renderEmailTemplate({
          previewMode: true,
          subjectTemplate: variant.subject,
          bodyTemplate: variant.body,
          lead,
          campaign,
          isFollowUp: Number(step.step_number) > 1,
          step1Subject: steps[0]?.subject || '',
        });
        for (const variable of rendered.missingVariables || []) {
          if (seenVars.has(variable)) continue;
          seenVars.add(variable);
          problems.push({ leadId: lead.id, email: lead.email || '', variable });
        }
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

async function resumeCampaignUnlocked(campaignId, repo = getSharedRepository(), clock = new Date()) {
  const { campaigns, inboxes } = await repo.loadTables(['campaigns', 'inboxes']);
  const campaign = campaigns.find((c) => c.id === campaignId);
  if (!campaign) throw new Error(`Campaign not found: ${campaignId}`);

  if (campaign.status !== 'paused' && campaign.status !== 'scheduled') {
    throw new Error(`Only paused or scheduled campaigns can be resumed (current: ${campaign.status}).`);
  }

  if (!String(campaign.physical_address || '').trim()) {
    throw new Error(
      'Cannot resume campaign because compliance physical_address is missing. Email regulations require a physical mailing address in the footer. Edit the campaign Details to add your mailing address, then try resuming again.'
    );
  }

  resolvePublicAppUrl();

  const assignedInboxes = inboxes.filter(
    (i) => (campaign.inbox_ids_json || []).includes(i.id) && i.status === 'active'
  );
  if (assignedInboxes.length === 0) {
    throw new Error(
      'Cannot resume campaign because no assigned sender mailbox is active. All selected mailboxes are paused, removed, or have authentication errors. Activate or reconnect a mailbox in Inboxes (or assign an active inbox in campaign Details), then try resuming again.'
    );
  }

  const now = clock.toISOString();
  const updated = {
    ...campaign,
    status: 'running',
    scheduled_at: '',
    pause_reason: '',
    updated_at: now,
  };

  // Record a durable resume marker so bounce-rate auto-pause evaluates only a fresh post-resume window.
  const resumeLog = {
    id: crypto.randomUUID(),
    campaign_id: campaign.id,
    campaign_lead_id: '',
    lead_id: '',
    inbox_id: '',
    step_number: 0,
    variant_id: '',
    event_type: 'campaign_resumed',
    message_id: '',
    thread_id: '',
    error_message: campaign.pause_reason
      ? `Resumed after: ${String(campaign.pause_reason).slice(0, 240)}`
      : 'Resumed by user',
    created_at: now,
  };

  await repo.flushBatch({
    upserts: { campaigns: [updated] },
    appends: { send_log: [resumeLog] },
  });
  return updated;
}

/**
 * Safely re-queues paused leads in a campaign while guaranteeing duplicate sends stay impossible.
 * Strictly refuses any lead whose delivery journal is claimed, accepted, uncertain, or committed
 * for the pending step, as well as any lead on the global suppression list.
 */
async function retryPausedLeadsUnlocked(
  campaignId,
  options = {},
  repo = getSharedRepository(),
  clock = new Date()
) {
  const { campaigns, campaign_steps, campaign_leads, leads, suppression_list } = await repo.loadTables([
    'campaigns',
    'campaign_steps',
    'campaign_leads',
    'leads',
    'suppression_list',
  ]);

  const campaign = campaigns.find((c) => c.id === campaignId);
  if (!campaign) throw new Error(`Campaign not found: ${campaignId}`);
  if (campaign.status === 'stopped') {
    throw new Error(
      'Cannot retry paused leads because this campaign is permanently stopped. Stopped campaigns cannot send again. Create a new campaign if you want to reach eligible leads.'
    );
  }

  const steps = campaign_steps
    .filter((s) => s.campaign_id === campaignId)
    .sort((a, b) => Number(a.step_number) - Number(b.step_number));
  const stepNums = new Set(steps.map((s) => Number(s.step_number)));

  const leadMap = new Map(leads.map((l) => [l.id, l]));
  const suppressionByEmail = new Map();
  for (const s of suppression_list) {
    const email = String(s.email || '').trim().toLowerCase();
    if (email) suppressionByEmail.set(email, s.reason || 'suppressed');
  }

  const requestedIds = Array.isArray(options?.campaign_lead_ids) && options.campaign_lead_ids.length > 0
    ? new Set(options.campaign_lead_ids.map((id) => String(id)))
    : null;

  const campaignEnrollments = campaign_leads.filter((cl) => cl.campaign_id === campaignId);
  const candidates = requestedIds
    ? campaignEnrollments.filter((cl) => requestedIds.has(cl.id))
    : campaignEnrollments.filter((cl) => cl.status === 'paused');

  const nowIso = clock.toISOString();
  const toUpdate = [];
  const retriedIds = [];
  const refused = [];

  for (const cl of candidates) {
    const lead = leadMap.get(cl.lead_id);
    const leadEmail = String(lead?.email || '').trim().toLowerCase();

    if (cl.status !== 'paused') {
      refused.push({
        campaign_lead_id: cl.id,
        lead_email: leadEmail,
        code: 'NOT_PAUSED',
        reason: `Lead is currently "${cl.status}", not paused, so it was not modified.`,
      });
      continue;
    }

    if (!lead || !leadEmail) {
      refused.push({
        campaign_lead_id: cl.id,
        lead_email: leadEmail,
        code: 'LEAD_NOT_FOUND',
        reason: 'Cannot retry this lead because the lead record or email address is missing. Check the Leads list before retrying.',
      });
      continue;
    }

    if (suppressionByEmail.has(leadEmail)) {
      const supReason = suppressionByEmail.get(leadEmail);
      refused.push({
        campaign_lead_id: cl.id,
        lead_email: leadEmail,
        code: 'SUPPRESSED',
        reason: `Cannot retry ${leadEmail} because this address is on the global Suppression List (${supReason}). Suppressed contacts are never emailed again.`,
      });
      continue;
    }

    const nextStepNum = Number(cl.current_step || 0) + 1;
    if (!stepNums.has(nextStepNum)) {
      refused.push({
        campaign_lead_id: cl.id,
        lead_email: leadEmail,
        code: 'NO_NEXT_STEP',
        reason: `Cannot retry ${leadEmail} because all sequence steps have already been completed.`,
      });
      continue;
    }

    const reopen = await reopenDefinitivelyFailedDelivery(repo, cl.id, nextStepNum, clock);
    if (!reopen.ok) {
      refused.push({
        campaign_lead_id: cl.id,
        lead_email: leadEmail,
        code: reopen.code,
        blocked_state: reopen.blockedState,
        reason: reopen.reason,
      });
      continue;
    }

    toUpdate.push({
      ...cl,
      status: Number(cl.current_step || 0) > 0 ? 'in_progress' : 'pending',
      error_count: 0,
      soft_bounce_count: 0,
      last_error: '',
      next_send_at: nowIso,
      updated_at: nowIso,
    });
    retriedIds.push(cl.id);
  }

  if (toUpdate.length > 0) {
    await repo.flushBatch({
      upserts: { campaign_leads: toUpdate },
    });
  }

  return {
    campaign_id: campaignId,
    retried_count: retriedIds.length,
    refused_count: refused.length,
    retried_ids: retriedIds,
    refused,
  };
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

export async function retryPausedLeads(campaignId, options = {}, repo = getSharedRepository(), clock = new Date()) {
  const result = await withWorkerLock(repo, () => retryPausedLeadsUnlocked(campaignId, options, repo, clock));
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
