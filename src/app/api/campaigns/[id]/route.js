import { NextResponse } from 'next/server';
import { apiFailure, readJson } from '@/lib/api/http';
import { campaignWriteSchema } from '@/lib/api/schemas';
import { getSharedRepository } from '@/lib/sheets/repository';
import { updateCampaign, deleteCampaign } from '@/lib/campaigns/service';
import { computeCampaignAnalytics } from '@/lib/campaigns/analytics';

export async function GET(req, { params }) {
  try {
    const { id } = await params;
    const url = new URL(req.url);
    const from = url.searchParams.get('from') || '';
    const to = url.searchParams.get('to') || '';
    const repo = getSharedRepository();
    const { campaigns, campaign_steps, campaign_leads, send_log, inboxes } = await repo.loadTables([
      'campaigns',
      'campaign_steps',
      'campaign_leads',
      'send_log',
      'inboxes',
    ]);

    const campaign = campaigns.find((c) => c.id === id);
    if (!campaign) return apiFailure(new Error('Campaign not found'));

    const steps = campaign_steps
      .filter((s) => s.campaign_id === id)
      .sort((a, b) => a.step_number - b.step_number);

    const analytics = computeCampaignAnalytics(id, {
      campaignLeads: campaign_leads,
      sendLogs: send_log,
      inboxes,
      from,
      to,
    });

    return NextResponse.json({ campaign, steps, analytics });
  } catch (error) {
    return apiFailure(error, 'Failed to fetch campaign');
  }
}

export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const body = campaignWriteSchema.parse(await readJson(req));
    const result = await updateCampaign(id, body);
    return NextResponse.json(result);
  } catch (error) {
    return apiFailure(error, 'Failed to update campaign');
  }
}

export async function DELETE(_req, { params }) {
  try {
    const { id } = await params;
    const result = await deleteCampaign(id);
    return NextResponse.json(result);
  } catch (error) {
    return apiFailure(error, 'Failed to delete campaign');
  }
}
