import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { apiFailure, busyResponse, readJson } from '@/lib/api/http';
import { leadSyncSchema } from '@/lib/api/schemas';
import { withWorkerLock } from '@/lib/campaigns/worker-state';
import { deriveOutreachStatus } from '@/lib/leads/status';
import { getSharedRepository } from '@/lib/db/repository';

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
