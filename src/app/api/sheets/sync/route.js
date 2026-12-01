import { withWorkerLock } from '@/lib/campaigns/worker-state';
import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { apiFailure, busyResponse, readJson } from '@/lib/api/http';
import { leadSyncSchema } from '@/lib/api/schemas';
import { getGoogleSheetsClient } from '@/lib/sheets/client';
import { getSharedRepository } from '@/lib/sheets/repository';

export async function GET() {
  try {
    const { sheets, spreadsheetId } = getGoogleSheetsClient();
    const meta = await sheets.spreadsheets.get({
      spreadsheetId,
      fields: 'properties.title,sheets.properties.title',
    });
    const spreadsheetTitle = meta.data.properties?.title || 'Google Sheet';
    const repo = getSharedRepository();
    const leads = await repo.getAll('leads');
    return NextResponse.json({
      connected: true,
      spreadsheetTitle,
      sheetName: 'Leads',
      remoteRowCount: leads.length,
      spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}`,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to reach Google Sheets';
    return NextResponse.json({ connected: false, error: { code: 'sheets', message } }, { status: 200 });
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
    return apiFailure(error, 'Failed to sync with Google Sheets');
  }
}
