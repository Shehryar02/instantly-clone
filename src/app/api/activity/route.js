import { NextResponse } from 'next/server';
import { apiFailure } from '@/lib/api/http';
import { getSharedRepository } from '@/lib/sheets/repository';

export async function GET(req) {
  try {
    const url = new URL(req.url);
    const campaignId = url.searchParams.get('campaign_id') || '';
    const leadId = url.searchParams.get('lead_id') || '';
    const repo = getSharedRepository();
    const { send_log, leads, campaigns, inboxes, suppression_list, campaign_leads } = await repo.loadTables([
      'send_log',
      'leads',
      'campaigns',
      'inboxes',
      'suppression_list',
      'campaign_leads',
    ]);

    const leadById = new Map(leads.map((lead) => [lead.id, lead]));
    const campaignById = new Map(campaigns.map((campaign) => [campaign.id, campaign]));
    const inboxById = new Map(inboxes.map((inbox) => [inbox.id, inbox]));

    const events = send_log
      .filter((log) => {
        if (campaignId && log.campaign_id !== campaignId) return false;
        if (leadId && log.lead_id !== leadId) return false;
        return true;
      })
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
      .slice(0, 200)
      .map((log) => {
        const lead = leadById.get(log.lead_id);
        const email = String(lead?.email || '').trim().toLowerCase();
        const reply = log.event_type === 'replied'
          ? suppression_list
            .filter((row) =>
              String(row.email || '').trim().toLowerCase() === email &&
              row.source_campaign_id === log.campaign_id &&
              (row.reason === 'warm_lead' || row.reason === 'negative_reply')
            )
            .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))[0]
          : null;
        return {
          ...log,
          lead_name: lead?.name || '',
          lead_email: lead?.email || '',
          campaign_name: campaignById.get(log.campaign_id)?.name || '',
          inbox_email: inboxById.get(log.inbox_id)?.email || '',
          note: reply?.details || log.error_message || '',
        };
      });

    const enrollments = campaign_leads
      .filter((row) => {
        if (campaignId && row.campaign_id !== campaignId) return false;
        if (leadId && row.lead_id !== leadId) return false;
        if (!campaignId && !leadId) return false;
        return true;
      })
      .map((row) => {
        const lead = leadById.get(row.lead_id);
        return {
          ...row,
          lead_name: lead?.name || '',
          lead_email: lead?.email || '',
          campaign_name: campaignById.get(row.campaign_id)?.name || '',
          inbox_email: inboxById.get(row.assigned_inbox_id)?.email || '',
        };
      });

    return NextResponse.json({ events, enrollments });
  } catch (error) {
    return apiFailure(error, 'Failed to load activity');
  }
}
