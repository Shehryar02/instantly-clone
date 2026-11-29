import { NextResponse } from 'next/server';
import { launchCampaign } from '@/lib/campaigns/service';

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const campaign = await launchCampaign(id, body);
    return NextResponse.json({ campaign });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Failed to launch campaign';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
