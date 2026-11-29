import { NextResponse } from 'next/server';
import { getSharedRepository } from '@/lib/sheets/repository';
import { updateCampaign, deleteCampaign } from '@/lib/campaigns/service';
import { computeCampaignAnalytics } from '@/lib/campaigns/analytics';

export async function GET(_req, { params }) {
  try {
    const { id } = await params;
    const repo = getSharedRepository();
    const { campaigns, campaign_steps, campaign_leads, send_log, inboxes } = await repo.loadTables([
      'campaigns',
      'campaign_steps',
      'campaign_leads',
      'send_log',
      'inboxes',
    ]);

    const campaign = campaigns.find((c) => c.id === id);
    if (!campaign) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    const steps = campaign_steps
      .filter((s) => s.campaign_id === id)
      .sort((a, b) => a.step_number - b.step_number);

    const analytics = computeCampaignAnalytics(id, {
      campaignLeads: campaign_leads,
      sendLogs: send_log,
      inboxes,
    });

    return NextResponse.json({ campaign, steps, analytics });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch campaign' },
      { status: 500 }
    );
  }
}

export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const result = await updateCampaign(id, body);
    return NextResponse.json(result);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Failed to update campaign';
    const status = msg.includes('not found') ? 404 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}

export async function DELETE(_req, { params }) {
  try {
    const { id } = await params;
    const result = await deleteCampaign(id);
    return NextResponse.json(result);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Failed to delete campaign';
    const status = msg.includes('not found') ? 404 : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
