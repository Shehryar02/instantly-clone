import { withWorkerLock } from '@/lib/campaigns/worker-state';
import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { apiError, apiFailure, busyResponse, readJson } from '@/lib/api/http';
import { suppressionSchema } from '@/lib/api/schemas';
import { getSharedRepository } from '@/lib/db/repository';

export async function GET() {
  try {
    const repo = getSharedRepository();
    const { suppression_list, leads, campaigns } = await repo.loadTables([
      'suppression_list',
      'leads',
      'campaigns',
    ]);

    const leadByEmail = new Map(leads.map((l) => [String(l.email || '').trim().toLowerCase(), l]));
    const campaignById = new Map(campaigns.map((c) => [c.id, c]));
    const enriched = suppression_list.map((item) => {
      const lead = leadByEmail.get(String(item.email || '').trim().toLowerCase());
      const camp = campaignById.get(item.source_campaign_id);
      return {
        ...item,
        lead_name: lead?.name || '',
        lead_business: lead?.business || '',
        campaign_name: camp?.name || '',
      };
    });
    return NextResponse.json({ suppression_list: enriched });
  } catch (error) {
    return apiFailure(error, 'Failed to fetch suppression list');
  }
}

async function POSTUnlocked(req) {
  const body = suppressionSchema.parse(await readJson(req));
  const email = body.email.trim().toLowerCase();
  const repo = getSharedRepository();
  const existing = await repo.getAll('suppression_list');
  if (existing.some((s) => String(s.email).toLowerCase() === email)) {
    return NextResponse.json({ already_suppressed: true });
  }
  const entry = {
    id: crypto.randomUUID(),
    email,
    reason: body.reason || 'manual',
    source_campaign_id: body.source_campaign_id || '',
    details: body.details || '',
    created_at: new Date().toISOString(),
  };
  await repo.appendRows('suppression_list', [entry]);
  return NextResponse.json({ entry }, { status: 201 });
}

async function DELETEUnlocked(req) {
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return apiError('validation', 'id is required', 400);
  const repo = getSharedRepository();
  const { deleted } = await repo.deleteWhere('suppression_list', (s) => s.id === id);
  if (deleted === 0) throw new Error('Suppression entry not found');
  return NextResponse.json({ deleted: true, id });
}

async function locked(handler, req) {
  try {
    const result = await withWorkerLock(getSharedRepository(), () => handler(req), { waitMs: 3_000 });
    if (result?.busy) return busyResponse();
    return result;
  } catch (error) {
    return apiFailure(error, 'Suppression request failed');
  }
}

export function POST(req) { return locked(POSTUnlocked, req); }
export function DELETE(req) { return locked(DELETEUnlocked, req); }
