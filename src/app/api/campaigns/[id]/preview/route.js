import { NextResponse } from 'next/server';
import { getSharedRepository } from '@/lib/sheets/repository';
import { renderEmailTemplate } from '@/lib/template/renderer';

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const stepNumber = Number(body.step_number ?? 1);
    const repo = getSharedRepository();

    const { campaigns, campaign_steps, leads } = await repo.loadTables([
      'campaigns',
      'campaign_steps',
      'leads',
    ]);

    const campaign = campaigns.find((c) => c.id === id);
    if (!campaign) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    const steps = campaign_steps
      .filter((s) => s.campaign_id === id)
      .sort((a, b) => a.step_number - b.step_number);

    const step = steps.find((s) => Number(s.step_number) === stepNumber);
    if (!step) {
      return NextResponse.json({ error: `Step ${stepNumber} not found` }, { status: 404 });
    }

    const sampleLead =
      body.sample_lead ||
      (body.lead_id ? leads.find((l) => l.id === body.lead_id) : null) || {
        id: 'sample-lead',
        name: 'Alex Rivera',
        first_name: 'Alex',
        business: 'Acme Labs',
        email: 'alex@acmelabs.io',
      };

    const step1 = steps.find((s) => Number(s.step_number) === 1);
    const step1Subject =
      stepNumber > 1 && step1
        ? renderEmailTemplate({
            subjectTemplate: step1.subject,
            bodyTemplate: step1.body,
            lead: sampleLead,
            campaign,
          }).subject
        : '';

    const effectiveCampaign = {
      ...campaign,
      ...(body.include_unsubscribe_footer !== undefined
        ? { include_unsubscribe_footer: Boolean(body.include_unsubscribe_footer) }
        : {}),
      ...(body.physical_address !== undefined ? { physical_address: body.physical_address } : {}),
    };

    const rendered = renderEmailTemplate({
      subjectTemplate: body.subject ?? step.subject,
      bodyTemplate: body.body ?? step.body,
      lead: sampleLead,
      campaign: effectiveCampaign,
      isFollowUp: stepNumber > 1,
      step1Subject,
      baseUrl: new URL(req.url).origin,
    });

    return NextResponse.json({
      ...rendered,
      sample_lead: sampleLead,
      step_number: stepNumber,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Preview failed' },
      { status: 400 }
    );
  }
}
