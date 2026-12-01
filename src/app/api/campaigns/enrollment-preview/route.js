import { NextResponse } from 'next/server';
import { apiFailure, readJson } from '@/lib/api/http';
import { assignSchema } from '@/lib/api/schemas';
import { previewLeadAssignment } from '@/lib/campaigns/service';

export async function POST(req) {
  try {
    const body = assignSchema.parse(await readJson(req));
    const result = await previewLeadAssignment(body.campaign_id || '', body);
    return NextResponse.json(result);
  } catch (error) {
    return apiFailure(error, 'Failed to preview enrollment');
  }
}
