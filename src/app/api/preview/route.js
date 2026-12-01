import { NextResponse } from 'next/server';
import { apiFailure, readJson } from '@/lib/api/http';
import { previewSchema } from '@/lib/api/schemas';
import { renderEmailTemplate } from '@/lib/template/renderer';

export async function POST(req) {
  try {
    const body = previewSchema.parse(await readJson(req));
    const stepNumber = Number(body.step_number ?? 1);
    const steps = body.steps || [];
    const step = steps.find((item) => Number(item.step_number) === stepNumber);
    if (!step) return apiFailure(new Error('Select an existing email step to preview.'));
    const campaign = body.campaign || {};
    const lead = body.lead || {};
    const first = renderEmailTemplate({ previewMode: true, subjectTemplate: steps[0]?.subject || '', bodyTemplate: '', lead, campaign, baseUrl: new URL(req.url).origin });
    const result = renderEmailTemplate({
      previewMode: true,
      subjectTemplate: step.subject || '',
      bodyTemplate: step.body || '',
      lead,
      campaign,
      isFollowUp: stepNumber > 1,
      step1Subject: first.subject,
      baseUrl: new URL(req.url).origin,
    });
    return NextResponse.json(result);
  } catch (error) {
    return apiFailure(error, 'Unable to render preview');
  }
}
