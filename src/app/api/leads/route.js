import { NextResponse } from 'next/server';
import { apiFailure } from '@/lib/api/http';
import { deriveOutreachStatus } from '@/lib/leads/status';
import { getSharedRepository } from '@/lib/sheets/repository';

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
    return apiFailure(error, 'Failed to load leads from Google Sheets');
  }
}
