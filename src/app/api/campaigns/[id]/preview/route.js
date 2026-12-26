import { NextResponse } from 'next/server';
import { apiFailure, readJson } from '@/lib/api/http';
import { previewSchema } from '@/lib/api/schemas';
import { getSharedRepository } from '@/lib/db/repository';
import { renderEmailTemplate } from '@/lib/template/renderer';

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const body = previewSchema.parse(await readJson(req));
    const stepNumber = Number(body.step_number ?? 1);
    const repo = getSharedRepository();

    const { campaigns, campaign_steps, leads } = await repo.loadTables([
      'campaigns',
      'campaign_steps',
      'leads',
    ]);

    const campaign = campaigns.find((c) => c.id === id);
    if (!campaign) return apiFailure(new Error('Campaign not found'));

    const steps = campaign_steps
      .filter((s) => s.campaign_id === id)
      .sort((a, b) => a.step_number - b.step_number);

    const step = steps.find((s) => Number(s.step_number) === stepNumber);
    if (!step) return apiFailure(new Error(`Step ${stepNumber} not found`));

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
            previewMode: true,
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
      previewMode: true,
      subjectTemplate: body.subject ?? step.subject,
      bodyTemplate: body.body ?? step.body,
      lead: sampleLead,
      campaign: effectiveCampaign,
      isFollowUp: stepNumber > 1,
      step1Subject,
    });

    return NextResponse.json({
      ...rendered,
      sample_lead: sampleLead,
      step_number: stepNumber,
    });
  } catch (error) {
    return apiFailure(error, 'Preview failed');
  }
}
