import { z } from 'zod';

const stepSchema = z.object({
  id: z.string().optional(),
  step_number: z.coerce.number().optional(),
  delay_days: z.coerce.number().optional(),
  delay_days_min: z.coerce.number().optional(),
  delay_days_max: z.coerce.number().optional(),
  delay_hours_min: z.coerce.number().optional(),
  delay_hours_max: z.coerce.number().optional(),
  subject: z.string().optional(),
  body: z.string().optional(),
  variants: z.array(z.object({}).passthrough()).optional(),
}).passthrough();

export const campaignWriteSchema = z.object({
  name: z.string().optional(),
  steps: z.array(stepSchema).optional(),
  inbox_ids: z.array(z.string()).optional(),
  daily_limit: z.coerce.number().optional(),
  per_inbox_daily_cap: z.coerce.number().optional(),
  min_delay_sec: z.coerce.number().optional(),
  max_delay_sec: z.coerce.number().optional(),
  bounce_threshold_pct: z.coerce.number().optional(),
  timezone: z.string().optional(),
  timezone_mode: z.enum(['fixed', 'per_lead']).optional(),
  window_start: z.string().optional(),
  window_end: z.string().optional(),
  sending_days: z.array(z.string()).optional(),
  rotation_rule: z.string().optional(),
  physical_address: z.string().optional(),
  unsubscribe_text: z.string().optional(),
  include_unsubscribe_footer: z.boolean().optional(),
  stop_on_reply: z.boolean().optional(),
  stop_on_bounce: z.boolean().optional(),
  stop_on_unsubscribe: z.boolean().optional(),
  lead_filter: z.object({}).passthrough().optional(),
}).passthrough();

export const launchSchema = z.object({
  scheduled_at: z.string().optional(),
  skip_problem_leads: z.boolean().optional(),
}).passthrough();

const inboxBaseSchema = z.object({
  email: z.string().trim().email(),
  display_name: z.string().optional(),
  provider: z.enum(['smtp_imap', 'gmail_oauth']).optional(),
  credentials: z.object({}).passthrough().optional(),
  status: z.enum(['active', 'paused']).optional(),
  daily_cap: z.coerce.number().optional(),
  hourly_cap: z.coerce.number().int().min(1).optional(),
  timezone: z.string().optional(),
  warmup_enabled: z.boolean().optional(),
  warmup_start_date: z.string().optional(),
  warmup_start_cap: z.coerce.number().optional(),
  warmup_increment_per_day: z.coerce.number().optional(),
});

export const inboxCreateSchema = inboxBaseSchema.superRefine((data, ctx) => {
  const provider = data.provider || 'smtp_imap';
  const creds = data.credentials && typeof data.credentials === 'object' ? data.credentials : {};
  if (provider === 'gmail_oauth') {
    if (!String(creds.refresh_token || '').trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['credentials', 'refresh_token'],
        message: 'Gmail OAuth refresh token is required',
      });
    }
    return;
  }
  if (!String(creds.smtp_host || '').trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['credentials', 'smtp_host'],
      message: 'SMTP host is required',
    });
  }
  if (!String(creds.smtp_pass || '')) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['credentials', 'smtp_pass'],
      message: 'SMTP password is required',
    });
  }
  if (!String(creds.imap_host || '').trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['credentials', 'imap_host'],
      message: 'IMAP host is required',
    });
  }
});

export const inboxPatchSchema = inboxBaseSchema.partial().extend({
  id: z.string().min(1),
  pause_reason: z.string().optional(),
  email: z.string().trim().email().optional(),
});

export const leadSyncSchema = z.object({
  leads: z.array(z.object({
    id: z.string().optional(),
    name: z.string().optional(),
    email: z.string().trim().email(),
    business: z.string().optional(),
    first_name: z.string().optional(),
    last_name: z.string().optional(),
    verification: z.string().optional(),
    list_name: z.string().optional(),
    timezone: z.string().optional(),
    custom_fields_json: z.object({}).passthrough().optional(),
    source: z.string().optional(),
    created_at: z.string().optional(),
  }).passthrough()).min(1),
});

export const suppressionSchema = z.object({
  email: z.string().trim().email(),
  reason: z.string().optional(),
  source_campaign_id: z.string().optional(),
  details: z.string().optional(),
});

export const assignSchema = z.object({
  lead_ids: z.array(z.string()).optional(),
  list_names: z.array(z.string()).optional(),
  verification_allowed: z.array(z.string()).optional(),
}).passthrough();

export const previewSchema = z.object({
  step_number: z.coerce.number().optional(),
  lead_id: z.string().optional(),
  subject: z.string().optional(),
  body: z.string().optional(),
  sample_lead: z.object({}).passthrough().optional(),
  include_unsubscribe_footer: z.boolean().optional(),
  physical_address: z.string().optional(),
  campaign: z.object({}).passthrough().optional(),
  steps: z.array(z.object({}).passthrough()).optional(),
  lead: z.object({}).passthrough().optional(),
}).passthrough();

export const testSendSchema = previewSchema.extend({
  request_id: z.string().uuid(),
  to_email: z.string().trim().email(),
  inbox_id: z.string().optional(),
  first_subject: z.string().optional(),
});

export const pauseSchema = z.object({
  reason: z.string().optional(),
}).passthrough();

export const retryPausedSchema = z.object({
  campaign_lead_ids: z.array(z.string().min(1)).optional(),
}).passthrough();
