import { NextResponse } from 'next/server';
import { assignLeadsToCampaign } from '@/lib/campaigns/service';
import { getSharedRepository } from '@/lib/sheets/repository';

export async function GET(_req, { params }) {
  try {
    const { id } = await params;
    const repo = getSharedRepository();
    const { campaign_leads, leads, inboxes } = await repo.loadTables([
      'campaign_leads',
      'leads',
      'inboxes',
    ]);

    const leadById = new Map(leads.map((l) => [l.id, l]));
    const inboxById = new Map(inboxes.map((i) => [i.id, i]));

    const enriched = campaign_leads
      .filter((cl) => cl.campaign_id === id)
      .map((cl) => {
        const lead = leadById.get(cl.lead_id);
        const inbox = inboxById.get(cl.assigned_inbox_id);
        return {
          ...cl,
          lead_name: lead?.name || '',
          lead_email: lead?.email || '',
          lead_business: lead?.business || '',
          lead_verification: lead?.verification || '',
          lead_list_name: lead?.list_name || '',
          inbox_email: inbox?.email || '',
        };
      });

    return NextResponse.json({ campaign_leads: enriched });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load campaign leads' },
      { status: 500 }
    );
  }
}

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const result = await assignLeadsToCampaign(id, body);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to assign leads' },
      { status: 400 }
    );
  }
}
