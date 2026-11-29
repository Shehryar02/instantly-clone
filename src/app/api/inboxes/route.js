import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getSharedRepository } from '@/lib/sheets/repository';

export async function GET() {
  try {
    const repo = getSharedRepository();
    const inboxes = await repo.getAll('inboxes');
    // Redact raw secrets on GET
    const sanitized = inboxes.map(({ credentials_json, ...rest }) => ({
      ...rest,
      has_credentials: Boolean(credentials_json && Object.keys(credentials_json).length > 0),
    }));
    return NextResponse.json({ inboxes: sanitized });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load inboxes' },
      { status: 500 }
    );
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    if (!body.email) {
      return NextResponse.json({ error: 'Inbox email is required' }, { status: 400 });
    }

    const now = new Date().toISOString();
    const inbox = {
      id: crypto.randomUUID(),
      email: String(body.email).trim().toLowerCase(),
      display_name: String(body.display_name || '').trim(),
      provider: body.provider || 'smtp_imap',
      credentials_json: body.credentials || {},
      status: body.status || 'active',
      daily_cap: Number(body.daily_cap ?? 30),
      warmup_enabled: Boolean(body.warmup_enabled ?? false),
      warmup_start_date: body.warmup_start_date || now,
      warmup_start_cap: Number(body.warmup_start_cap ?? 5),
      warmup_increment_per_day: Number(body.warmup_increment_per_day ?? 3),
      sent_today: 0,
      sent_today_date: now.slice(0, 10),
      consecutive_errors: 0,
      last_polled_at: '',
      pause_reason: '',
    };

    const repo = getSharedRepository();
    await repo.appendRows('inboxes', [inbox]);
    const { credentials_json: _hidden, ...safe } = inbox;
    return NextResponse.json({ inbox: safe }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to create inbox' },
      { status: 400 }
    );
  }
}

export async function PATCH(req) {
  try {
    const body = await req.json();
    if (!body.id) {
      return NextResponse.json({ error: 'Inbox id is required' }, { status: 400 });
    }

    const repo = getSharedRepository();
    const inboxes = await repo.getAll('inboxes');
    const existing = inboxes.find((i) => i.id === body.id);
    if (!existing) {
      return NextResponse.json({ error: 'Inbox not found' }, { status: 404 });
    }

    const updated = {
      ...existing,
      display_name: body.display_name ?? existing.display_name,
      status: body.status ?? existing.status,
      daily_cap: body.daily_cap !== undefined ? Number(body.daily_cap) : existing.daily_cap,
      warmup_enabled:
        body.warmup_enabled !== undefined ? Boolean(body.warmup_enabled) : existing.warmup_enabled,
      warmup_start_cap:
        body.warmup_start_cap !== undefined
          ? Number(body.warmup_start_cap)
          : existing.warmup_start_cap,
      warmup_increment_per_day:
        body.warmup_increment_per_day !== undefined
          ? Number(body.warmup_increment_per_day)
          : existing.warmup_increment_per_day,
      consecutive_errors:
        body.status === 'active' ? 0 : existing.consecutive_errors,
      pause_reason: body.status === 'active' ? '' : body.pause_reason ?? existing.pause_reason,
      credentials_json: body.credentials ?? existing.credentials_json,
    };

    await repo.upsertRows('inboxes', [updated]);
    const { credentials_json: _hidden, ...safe } = updated;
    return NextResponse.json({ inbox: safe });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to update inbox' },
      { status: 400 }
    );
  }
}

export async function DELETE(req) {
  try {
    const urlId = new URL(req.url).searchParams.get('id');
    const body = await req.json().catch(() => ({}));
    const id = urlId || body.id;
    if (!id) {
      return NextResponse.json({ error: 'Inbox id is required' }, { status: 400 });
    }

    const repo = getSharedRepository();
    const { deleted } = await repo.deleteWhere('inboxes', (i) => i.id === id);
    if (deleted === 0) {
      return NextResponse.json({ error: 'Inbox not found' }, { status: 404 });
    }

    return NextResponse.json({ deleted: true, id });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to delete inbox' },
      { status: 400 }
    );
  }
}
