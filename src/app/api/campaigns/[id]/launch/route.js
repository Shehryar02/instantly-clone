import { NextResponse } from 'next/server';
import { apiFailure, readJson } from '@/lib/api/http';
import { launchSchema } from '@/lib/api/schemas';
import { launchCampaign } from '@/lib/campaigns/service';

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const body = launchSchema.parse(await readJson(req));
    const campaign = await launchCampaign(id, body);
    return NextResponse.json({ campaign });
  } catch (error) {
    return apiFailure(error, 'Failed to launch campaign');
  }
}
