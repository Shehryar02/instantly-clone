import { NextResponse } from 'next/server';
import { getSharedRepository } from '@/lib/sheets/repository';
import { createCampaign } from '@/lib/campaigns/service';
import { computeCampaignAnalytics } from '@/lib/campaigns/analytics';

export async function GET() {
  try {
    const repo = getSharedRepository();
    const { campaigns, campaign_leads, send_log, inboxes } = await repo.loadTables([
      'campaigns',
      'campaign_leads',
      'send_log',
      'inboxes',
    ]);

    const enriched = campaigns.map((c) => ({
      ...c,
      analytics: computeCampaignAnalytics(c.id, {
        campaignLeads: campaign_leads,
        sendLogs: send_log,
        inboxes,
      }),
    }));

    return NextResponse.json({ campaigns: enriched });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load campaigns' },
      { status: 500 }
    );
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const result = await createCampaign(body);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to create campaign' },
      { status: 400 }
    );
  }
}
