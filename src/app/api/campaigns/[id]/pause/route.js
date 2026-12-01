import { NextResponse } from 'next/server';
import { apiFailure, readJson } from '@/lib/api/http';
import { pauseSchema } from '@/lib/api/schemas';
import { pauseCampaign } from '@/lib/campaigns/service';

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const body = pauseSchema.parse(await readJson(req));
    const campaign = await pauseCampaign(id, body.reason || 'Paused by user');
    return NextResponse.json({ campaign });
  } catch (error) {
    return apiFailure(error, 'Failed to pause campaign');
  }
}
