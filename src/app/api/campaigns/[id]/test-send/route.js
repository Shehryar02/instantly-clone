import { NextResponse } from 'next/server.js';
import { apiError, apiFailure, readJson } from '../../../../../lib/api/http.js';
import { testSendSchema } from '../../../../../lib/api/schemas.js';
import { getSharedRepository } from '../../../../../lib/db/repository.js';
import { renderEmailTemplate } from '../../../../../lib/template/renderer.js';
import { sendTestEmail } from '../../../../../lib/campaigns/test-send.js';
import { withWorkerLock } from '../../../../../lib/campaigns/worker-state.js';
import { SESSION_COOKIE, verifySessionToken } from '../../../../../lib/auth/session.js';
import { originAllowed } from '../../../../../lib/auth/csrf.js';

export async function handleTestSend(req, { params }, { repo = getSharedRepository(), sender } = {}) {
  try {
    const { id } = await params;
    const body = testSendSchema.parse(await readJson(req));
    const toEmail = body.to_email.trim().toLowerCase();
    const stepNumber = Number(body.step_number ?? 1);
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

    let inbox = null;
    if (body.inbox_id) {
      const requested = inboxes.find((i) => i.id === body.inbox_id);
      if (!requested) {
        return apiError(
          'not_found',
          'Requested sender mailbox was not found. Select an active connected inbox in Inboxes and try sending the test again.',
          404
        );
      }
      if (requested.status !== 'active') {
        return apiError(
          'bad_request',
          `Cannot send a test email from ${requested.email} because this mailbox is currently "${requested.status}". OutreachFlow will not silently fall back to another inbox. Activate ${requested.email} in Inboxes or select another active mailbox, then retry.`,
          400
        );
      }
      inbox = requested;
    } else {
      inbox =
        inboxes.find((i) => (campaign.inbox_ids_json || []).includes(i.id) && i.status === 'active') ||
        inboxes.find((i) => i.status === 'active');
    }

    if (!inbox) return apiError('bad_request', 'No active inbox available for test send', 400);

    const sourceLead =
      body.sample_lead ||
      (body.lead_id ? leads.find((l) => l.id === body.lead_id) : null) || {
        id: 'test-lead',
        name: 'Test Recipient',
        first_name: 'Test',
        business: 'Example Co',
        email: toEmail,
      };

    const sampleLead = { ...sourceLead, id: 'test-recipient', email: toEmail };

    const effectiveCampaign = {
      ...campaign,
      include_unsubscribe_footer:
        body.include_unsubscribe_footer !== undefined
          ? Boolean(body.include_unsubscribe_footer)
          : Boolean(campaign.include_unsubscribe_footer),
      ...(body.physical_address !== undefined ? { physical_address: body.physical_address } : {}),
    };

    const firstStep = campaign_steps.find((s) => s.campaign_id === id && Number(s.step_number) === 1);
    const firstRendered = renderEmailTemplate({ previewMode: true, subjectTemplate: body.first_subject ?? firstStep?.subject ?? '', bodyTemplate: '', lead: sampleLead, campaign: effectiveCampaign });
    const rendered = renderEmailTemplate({
      isFollowUp: stepNumber > 1,
      step1Subject: firstRendered.subject,
      subjectTemplate: body.subject ?? step.subject,
      bodyTemplate: body.body ?? step.body,
      lead: sampleLead,
      campaign: effectiveCampaign,
    });

    if (!rendered.ok) {
      return apiError('validation', 'Missing required template variables', 422, rendered.missingVariables);
    }

    const sendRes = await sendTestEmail({
      repo,
      campaign,
      requestId: body.request_id,
      ...(sender ? { sender } : {}),
      payload: {
        inbox,
        to: toEmail,
        subject: `[TEST] ${rendered.subject || 'Follow-up'}`,
        text: rendered.text,
        html: rendered.html,
        unsubscribeUrl: rendered.unsubscribeUrl,
      },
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

export async function POST(req, context) {
  const cookie = req.cookies?.get(SESSION_COOKIE)?.value || (req.headers.get('cookie') || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1);
  if (!verifySessionToken(cookie)) return apiError('unauthorized', 'Administrator sign-in required', 401);
  if (!originAllowed(req)) return apiError('csrf', 'Cross-origin request blocked', 403);
  try {
    const result = await withWorkerLock(
      getSharedRepository(),
      () => handleTestSend(req, context),
      { waitMs: 3_000 }
    );
    if (result?.busy) return apiError('busy', 'Workspace is busy; retry later', 409);
    return result;
  } catch (error) { return apiFailure(error, 'Test send failed'); }
}
