import { withWorkerLock } from '@/lib/campaigns/worker-state';
import { getEffectiveInboxCap } from '@/lib/campaigns/scheduler';
import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { apiError, apiFailure, busyResponse, readJson } from '@/lib/api/http';
import { inboxCreateSchema, inboxPatchSchema } from '@/lib/api/schemas';
import { getSharedRepository } from '@/lib/db/repository';

export async function GET() {
  try {
    const repo = getSharedRepository();
    const inboxes = await repo.getAll('inboxes');
    const now = new Date();
    const sanitized = inboxes.map(({ credentials_json, ...rest }) => ({
      ...rest,
      effective_daily_cap: getEffectiveInboxCap(rest, null, now),
      has_credentials: Boolean(credentials_json && Object.keys(credentials_json).length > 0),
    }));
    return NextResponse.json({ inboxes: sanitized });
  } catch (error) {
    return apiFailure(error, 'Failed to load inboxes');
  }
}

async function POSTUnlocked(req) {
  const body = inboxCreateSchema.parse(await readJson(req));
  const now = new Date().toISOString();
  const inbox = {
    id: crypto.randomUUID(),
    email: body.email.trim().toLowerCase(),
    display_name: String(body.display_name || '').trim(),
    provider: body.provider || 'smtp_imap',
    credentials_json: body.credentials || {},
    status: body.status || 'active',
    daily_cap: Number(body.daily_cap ?? 30),
    hourly_cap: Number(body.hourly_cap ?? 10),
    timezone: body.timezone || 'UTC',
    warmup_enabled: Boolean(body.warmup_enabled ?? false),
    warmup_start_date: body.warmup_start_date || now,
    warmup_start_cap: Number(body.warmup_start_cap ?? 5),
    warmup_increment_per_day: Number(body.warmup_increment_per_day ?? 3),
    sent_today: 0,
    sent_today_date: '',
    sent_this_hour: 0,
    sent_hour_key: '',
    consecutive_errors: 0,
    last_polled_at: '',
    pause_reason: '',
  };
  if (inbox.daily_cap < 1) throw new Error('Daily cap must be at least 1');

  const repo = getSharedRepository();
  const existing = await repo.getAll('inboxes');
  if (existing.some((item) => item.email.toLowerCase() === inbox.email)) {
    throw new Error('This sender inbox is already connected');
  }
  await repo.appendRows('inboxes', [inbox]);
  const { credentials_json: _hidden, ...safe } = inbox;
  return NextResponse.json({ inbox: safe }, { status: 201 });
}

async function PATCHUnlocked(req) {
  const body = inboxPatchSchema.parse(await readJson(req));
  const repo = getSharedRepository();
  const inboxes = await repo.getAll('inboxes');
  const existing = inboxes.find((i) => i.id === body.id);
  if (!existing) throw new Error('Inbox not found');
  if (body.daily_cap !== undefined && Number(body.daily_cap) < 1) throw new Error('Daily cap must be at least 1');

  const updated = {
    ...existing,
    display_name: body.display_name ?? existing.display_name,
    status: body.status ?? existing.status,
    daily_cap: body.daily_cap !== undefined ? Number(body.daily_cap) : existing.daily_cap,
    hourly_cap: body.hourly_cap !== undefined ? Number(body.hourly_cap) : (existing.hourly_cap || 10),
    timezone: body.timezone ?? (existing.timezone || 'UTC'),
    warmup_enabled: body.warmup_enabled !== undefined ? Boolean(body.warmup_enabled) : existing.warmup_enabled,
    warmup_start_cap: body.warmup_start_cap !== undefined ? Number(body.warmup_start_cap) : existing.warmup_start_cap,
    warmup_increment_per_day: body.warmup_increment_per_day !== undefined ? Number(body.warmup_increment_per_day) : existing.warmup_increment_per_day,
    consecutive_errors: body.status === 'active' ? 0 : existing.consecutive_errors,
    pause_reason: body.status === 'active' ? '' : body.pause_reason ?? existing.pause_reason,
    credentials_json: body.credentials ?? existing.credentials_json,
  };

  await repo.upsertRows('inboxes', [updated]);
  const { credentials_json: _hidden, ...safe } = updated;
  return NextResponse.json({ inbox: safe });
}

async function DELETEUnlocked(req) {
  const urlId = new URL(req.url).searchParams.get('id');
  const body = await readJson(req);
  const id = urlId || body.id;
  if (!id) return apiError('validation', 'Inbox id is required', 400);
  const repo = getSharedRepository();
  const { deleted } = await repo.deleteWhere('inboxes', (i) => i.id === id);
  if (deleted === 0) throw new Error('Inbox not found');
  return NextResponse.json({ deleted: true, id });
}

async function locked(handler, req) {
  try {
    const result = await withWorkerLock(getSharedRepository(), () => handler(req));
    if (result?.busy) return busyResponse();
    return result;
  } catch (error) {
    return apiFailure(error, 'Inbox request failed');
  }
}

export function POST(req) { return locked(POSTUnlocked, req); }
export function PATCH(req) { return locked(PATCHUnlocked, req); }
export function DELETE(req) { return locked(DELETEUnlocked, req); }
