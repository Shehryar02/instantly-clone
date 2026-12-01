import { NextResponse } from 'next/server';
import { apiFailure } from '@/lib/api/http';
import { stopCampaign } from '@/lib/campaigns/service';

export async function POST(_req, { params }) {
  try {
    const { id } = await params;
    const campaign = await stopCampaign(id);
    return NextResponse.json({ campaign });
  } catch (error) {
    return apiFailure(error, 'Failed to stop campaign');
  }
}
