import { NextResponse } from 'next/server';
import { apiError, apiFailure, readJson } from '@/lib/api/http';
import { testSendSchema } from '@/lib/api/schemas';
import { getSharedRepository } from '@/lib/sheets/repository';
import { renderEmailTemplate } from '@/lib/template/renderer';
import { sendWithRetry } from '@/lib/email/transport';

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const body = testSendSchema.parse(await readJson(req));
    const toEmail = body.to_email.trim().toLowerCase();
    const stepNumber = Number(body.step_number ?? 1);
    const repo = getSharedRepository();
    const { campaigns, campaign_steps, leads, inboxes } = await repo.loadTables([
      'campaigns',
      'campaign_steps',
      'leads',
      'inboxes',
    ]);

    const campaign = campaigns.find((c) => c.id === id);
    if (!campaign) return apiFailure(new Error('Campaign not found'));

    const step = campaign_steps.find(
      (s) => s.campaign_id === id && Number(s.step_number) === stepNumber
    );
    if (!step) return apiFailure(new Error(`Step ${stepNumber} not found`));

    const inbox =
      (body.inbox_id ? inboxes.find((i) => i.id === body.inbox_id && i.status === 'active') : null) ||
      inboxes.find((i) => (campaign.inbox_ids_json || []).includes(i.id) && i.status === 'active') ||
      inboxes.find((i) => i.status === 'active');

    if (!inbox) return apiError('bad_request', 'No active inbox available for test send', 400);

    const sampleLead =
      body.sample_lead ||
      (body.lead_id ? leads.find((l) => l.id === body.lead_id) : null) || {
        id: 'test-lead',
        name: 'Test Recipient',
        first_name: 'Test',
        business: 'Example Co',
        email: toEmail,
      };

    const effectiveCampaign = {
      ...campaign,
      include_unsubscribe_footer:
        body.include_unsubscribe_footer !== undefined
          ? Boolean(body.include_unsubscribe_footer)
          : Boolean(campaign.include_unsubscribe_footer),
      ...(body.physical_address !== undefined ? { physical_address: body.physical_address } : {}),
    };

    const firstStep = campaign_steps.find((s) => s.campaign_id === id && Number(s.step_number) === 1);
    const firstRendered = renderEmailTemplate({ subjectTemplate: body.first_subject ?? firstStep?.subject ?? '', bodyTemplate: '', lead: sampleLead, campaign: effectiveCampaign, baseUrl: new URL(req.url).origin });
    const rendered = renderEmailTemplate({
      isFollowUp: stepNumber > 1,
      step1Subject: firstRendered.subject,
      subjectTemplate: body.subject ?? step.subject,
      bodyTemplate: body.body ?? step.body,
      lead: sampleLead,
      campaign: effectiveCampaign,
      baseUrl: new URL(req.url).origin,
    });

    if (!rendered.ok) {
      return apiError('validation', 'Missing required template variables', 422, rendered.missingVariables);
    }

    const sendRes = await sendWithRetry({
      inbox,
      to: toEmail,
      subject: `[TEST] ${rendered.subject || 'Follow-up'}`,
      text: rendered.text,
      html: rendered.html,
      unsubscribeUrl: rendered.unsubscribeUrl,
    });

    if (!sendRes.ok) return apiError('send_failed', sendRes.error, 502);

    return NextResponse.json({
      success: true,
      from: inbox.email,
      to: toEmail,
      message_id: sendRes.messageId,
      thread_id: sendRes.threadId,
    });
  } catch (error) {
    return apiFailure(error, 'Test send failed');
  }
}
