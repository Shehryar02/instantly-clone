import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiFailure, busyResponse, readJson } from '@/lib/api/http';
import { leadSyncSchema } from '@/lib/api/schemas';
import { withWorkerLock } from '@/lib/campaigns/worker-state';
import { deriveOutreachStatus } from '@/lib/leads/status';
import { deleteLeadsSafely } from '@/lib/leads/delete';
import { getSharedRepository } from '@/lib/db/repository';

const leadDeleteSchema = z.object({
  id: z.string().min(1).optional(),
  ids: z.array(z.string().min(1)).optional(),
});

export async function GET() {
  try {
    const repo = getSharedRepository();
    const { leads, campaign_leads } = await repo.loadTables(['leads', 'campaign_leads']);
    const byLead = new Map();
    for (const row of campaign_leads) {
      const list = byLead.get(row.lead_id) || [];
      list.push(row);
      byLead.set(row.lead_id, list);
    }
    return NextResponse.json({
      leads: leads.map((lead) => ({
        ...lead,
        outreach_status: deriveOutreachStatus(byLead.get(lead.id) || []),
      })),
    });
  } catch (error) {
    return apiFailure(error, 'Failed to load leads from PostgreSQL');
  }
}

async function POSTUnlocked(req) {
  const { leads } = leadSyncSchema.parse(await readJson(req));
  const syncedAt = new Date().toISOString();
  const normalized = leads.map((lead) => {
    const fullName = (lead.name || '').trim();
    const parts = fullName ? fullName.split(/\s+/) : [];
    return {
      id: lead.id || crypto.randomUUID(),
      name: fullName,
      first_name: lead.first_name || parts[0] || '',
      last_name: lead.last_name || (parts.length > 1 ? parts.slice(1).join(' ') : ''),
      business: (lead.business || '').trim(),
      email: lead.email.trim().toLowerCase(),
      verification: lead.verification || 'Unverified',
      list_name: (lead.list_name || '').trim(),
      timezone: (lead.timezone || '').trim(),
      custom_fields_json: lead.custom_fields_json || {},
      source: lead.source || 'Manual',
      created_at: lead.created_at || syncedAt,
      synced_at: syncedAt,
    };
  });
  const repo = getSharedRepository();
  const { updated, appended } = await repo.upsertRows('leads', normalized, 'email');
  return NextResponse.json({
    success: true,
    addedRows: appended,
    updatedRows: updated,
    totalSynced: appended + updated,
    syncedAt,
    syncedIds: leads.map((l) => l.id),
  });
}

export async function POST(req) {
  try {
    const result = await withWorkerLock(getSharedRepository(), () => POSTUnlocked(req));
    if (result?.busy) return busyResponse();
    return result;
  } catch (error) {
    return apiFailure(error, 'Failed to save leads to PostgreSQL');
  }
}

async function DELETEUnlocked(req) {
  const urlId = new URL(req.url).searchParams.get('id');
  const body = leadDeleteSchema.parse(await readJson(req));
  const ids = body.ids?.length ? body.ids : urlId ? [urlId] : body.id ? [body.id] : [];
  if (ids.length === 0) {
    return apiError('validation', 'At least one lead id is required', 400);
  }

  const outcome = await deleteLeadsSafely(getSharedRepository(), ids);
  if (outcome.deleted_count === 0 && outcome.blocked_count > 0) {
    const firstReason = outcome.blocked[0]?.reason || 'Selected leads are active in a running or paused campaign.';
    return NextResponse.json(
      {
        ok: false,
        error: { code: 'conflict', message: firstReason },
        ...outcome,
      },
      { status: 409 }
    );
  }
  if (outcome.deleted_count === 0 && outcome.not_found_count > 0) {
    return apiError('not_found', 'Lead not found', 404);
  }

  return NextResponse.json({ ok: true, ...outcome });
}

export async function DELETE(req) {
  try {
    const result = await withWorkerLock(getSharedRepository(), () => DELETEUnlocked(req));
    if (result?.busy) return busyResponse();
    return result;
  } catch (error) {
    return apiFailure(error, 'Failed to delete leads');
  }
}
