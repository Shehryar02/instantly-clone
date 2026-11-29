import { NextResponse } from 'next/server';
import { resumeCampaign } from '@/lib/campaigns/service';

export async function POST(_req, { params }) {
  try {
    const { id } = await params;
    const campaign = await resumeCampaign(id);
    return NextResponse.json({ campaign });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to resume campaign' },
      { status: 400 }
    );
  }
}
