import { NextResponse } from 'next/server';
import { getSharedRepository } from '@/lib/sheets/repository';
import { renderEmailTemplate } from '@/lib/template/renderer';
import { sendWithRetry } from '@/lib/email/transport';

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const toEmail = String(body.to_email || '').trim().toLowerCase();
    const stepNumber = Number(body.step_number ?? 1);

    if (!toEmail) {
      return NextResponse.json({ error: 'to_email is required' }, { status: 400 });
    }

    const repo = getSharedRepository();
    const { campaigns, campaign_steps, leads, inboxes } = await repo.loadTables([
      'campaigns',
      'campaign_steps',
      'leads',
      'inboxes',
    ]);

    const campaign = campaigns.find((c) => c.id === id);
    if (!campaign) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    const step = campaign_steps.find(
      (s) => s.campaign_id === id && Number(s.step_number) === stepNumber
    );
    if (!step) {
      return NextResponse.json({ error: `Step ${stepNumber} not found` }, { status: 404 });
    }

    const inbox =
      (body.inbox_id ? inboxes.find((i) => i.id === body.inbox_id) : null) ||
      inboxes.find((i) => (campaign.inbox_ids_json || []).includes(i.id) && i.status === 'active') ||
      inboxes.find((i) => i.status === 'active');

    if (!inbox) {
      return NextResponse.json({ error: 'No active inbox available for test send' }, { status: 400 });
    }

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

    const rendered = renderEmailTemplate({
      subjectTemplate: body.subject ?? step.subject,
      bodyTemplate: body.body ?? step.body,
      lead: sampleLead,
      campaign: effectiveCampaign,
      baseUrl: new URL(req.url).origin,
    });

    if (!rendered.ok) {
      return NextResponse.json(
        { error: 'Missing required template variables', missingVariables: rendered.missingVariables },
        { status: 422 }
      );
    }

    const sendRes = await sendWithRetry({
      inbox,
      to: toEmail,
      subject: `[TEST] ${rendered.subject || 'Follow-up'}`,
      text: rendered.text,
      html: rendered.html,
      unsubscribeUrl: rendered.unsubscribeUrl,
    });

    if (!sendRes.ok) {
      return NextResponse.json({ error: sendRes.error }, { status: 502 });
    }

    return NextResponse.json({
      success: true,
      from: inbox.email,
      to: toEmail,
      message_id: sendRes.messageId,
      thread_id: sendRes.threadId,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Test send failed' },
      { status: 500 }
    );
  }
}
