import { NextResponse } from 'next/server';
import { pauseCampaign } from '@/lib/campaigns/service';

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const campaign = await pauseCampaign(id, body.reason || 'Paused by user');
    return NextResponse.json({ campaign });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to pause campaign' },
      { status: 400 }
    );
  }
}
