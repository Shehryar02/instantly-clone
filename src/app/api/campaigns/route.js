import { NextResponse } from 'next/server';
import { apiFailure, readJson } from '@/lib/api/http';
import { campaignWriteSchema } from '@/lib/api/schemas';
import { getSharedRepository } from '@/lib/db/repository';
import { createCampaign } from '@/lib/campaigns/service';
import { computeCampaignAnalytics, getStepCountsByCampaign } from '@/lib/campaigns/analytics';

export async function GET(req) {
  try {
    const url = new URL(req.url);
    const from = url.searchParams.get('from') || '';
    const to = url.searchParams.get('to') || '';
    const repo = getSharedRepository();
    const [{ campaigns, campaign_leads, send_log, inboxes }, stepCountByCampaign] = await Promise.all([
      repo.loadTables(['campaigns', 'campaign_leads', 'send_log', 'inboxes']),
      getStepCountsByCampaign(repo),
    ]);

    const enriched = campaigns.map((c) => ({
      ...c,
      step_count: stepCountByCampaign.get(c.id) || 0,
      analytics: computeCampaignAnalytics(c.id, {
        campaignLeads: campaign_leads,
        sendLogs: send_log,
        inboxes,
        from,
        to,
      }),
    }));

    return NextResponse.json({ campaigns: enriched });
  } catch (error) {
    return apiFailure(error, 'Failed to load campaigns');
  }
}

export async function POST(req) {
  try {
    const body = campaignWriteSchema.parse(await readJson(req));
    const result = await createCampaign(body);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return apiFailure(error, 'Failed to create campaign');
  }
}
