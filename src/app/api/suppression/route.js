import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getSharedRepository } from '@/lib/sheets/repository';

export async function GET() {
  try {
    const repo = getSharedRepository();
    const { suppression_list, leads, campaigns } = await repo.loadTables([
      'suppression_list',
      'leads',
      'campaigns',
    ]);

    const leadByEmail = new Map(
      leads.map((l) => [String(l.email || '').trim().toLowerCase(), l])
    );
    const campaignById = new Map(campaigns.map((c) => [c.id, c]));

    const enriched = suppression_list.map((item) => {
      const lead = leadByEmail.get(String(item.email || '').trim().toLowerCase());
      const camp = campaignById.get(item.source_campaign_id);
      return {
        ...item,
        lead_name: lead?.name || '',
        lead_business: lead?.business || '',
        campaign_name: camp?.name || '',
      };
    });

    return NextResponse.json({ suppression_list: enriched });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch suppression list' },
      { status: 500 }
    );
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const email = String(body.email || '').trim().toLowerCase();
    if (!email) {
      return NextResponse.json({ error: 'email is required' }, { status: 400 });
    }

    const repo = getSharedRepository();
    const existing = await repo.getAll('suppression_list');
    if (existing.some((s) => String(s.email).toLowerCase() === email)) {
      return NextResponse.json({ already_suppressed: true });
    }

    const entry = {
      id: crypto.randomUUID(),
      email,
      reason: body.reason || 'manual',
      source_campaign_id: body.source_campaign_id || '',
      details: body.details || '',
      created_at: new Date().toISOString(),
    };

    await repo.appendRows('suppression_list', [entry]);
    return NextResponse.json({ entry }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to add suppression entry' },
      { status: 400 }
    );
  }
}

export async function DELETE(req) {
  try {
    const id = new URL(req.url).searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'id is required' }, { status: 400 });
    }
    const repo = getSharedRepository();
    const { deleted } = await repo.deleteWhere('suppression_list', (s) => s.id === id);
    if (deleted === 0) {
      return NextResponse.json({ error: 'Suppression entry not found' }, { status: 404 });
    }
    return NextResponse.json({ deleted: true, id });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to remove suppression entry' },
      { status: 400 }
    );
  }
}
