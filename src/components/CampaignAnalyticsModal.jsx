'use client';

import React, { useEffect, useState } from 'react';
import { errorText, fetchWithTimeout as fetch } from '@/lib/api/client';
import RequestError from './RequestError';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import { TableSkeleton } from '@/components/ui/Skeleton';

function leadStatusTone(status) {
  switch (status) {
    case 'replied': return 'green';
    case 'in_progress': return 'blue';
    case 'completed': return 'neutral';
    case 'bounced':
    case 'unsubscribed': return 'rose';
    case 'skipped':
    case 'paused': return 'amber';
    default: return 'neutral';
  }
}

export default function CampaignAnalyticsModal({ isOpen, campaignId, onClose }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [campaign, setCampaign] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [leads, setLeads] = useState([]);
  const [events, setEvents] = useState([]);

  useEffect(() => {
    if (!isOpen || !campaignId) return;
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError('');
      try {
        const [campRes, leadsRes, activityRes] = await Promise.all([
          fetch(`/api/campaigns/${campaignId}`),
          fetch(`/api/campaigns/${campaignId}/leads`),
          fetch(`/api/activity?campaign_id=${encodeURIComponent(campaignId)}`),
        ]);
        const [campData, leadsData, activityData] = await Promise.all([
          campRes.json().catch(() => ({})),
          leadsRes.json().catch(() => ({})),
          activityRes.json().catch(() => ({})),
        ]);
        if (!campRes.ok || !leadsRes.ok || !activityRes.ok) {
          throw new Error(
            errorText(campData, '') ||
              errorText(leadsData, '') ||
              errorText(activityData, 'Unable to load campaign analytics.')
          );
        }
        if (cancelled) return;
        setCampaign(campData.campaign || null);
        setAnalytics(campData.analytics || null);
        setLeads(leadsData.campaign_leads || []);
        setEvents(activityData.events || []);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load campaign analytics.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [isOpen, campaignId, retry]);

  return (
    <Modal
      open={isOpen}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={campaign?.name || 'Campaign statistics'}
      description="Delivery totals, replies per step, and individual lead progress."
      size="xl"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-6">
        {error ? (
          <RequestError error={error} onRetry={() => setRetry((n) => n + 1)} />
        ) : loading || !analytics ? (
          <TableSkeleton rows={4} />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {[
                { label: 'Sent', value: analytics.sent || 0 },
                { label: 'Replies', value: `${analytics.replied || 0} (${analytics.reply_rate_pct || 0}%)` },
                { label: 'Out of office', value: analytics.ooo_replied || 0 },
                { label: 'Bounced', value: `${analytics.bounced || 0} (${analytics.bounce_rate_pct || 0}%)` },
                { label: 'Unsubscribed', value: analytics.unsubscribed || 0 },
                { label: 'Remaining', value: analytics.leads_remaining || 0 },
              ].map((m) => (
                <div key={m.label} className="rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc] p-3.5">
                  <div className="text-[12px] text-[#475569]">{m.label}</div>
                  <div className="mt-1 text-[18px] font-bold tabular-nums text-[#0f172a]">{m.value}</div>
                </div>
              ))}
            </div>

            {analytics.per_inbox_sent?.length > 0 ? (
              <div className="space-y-2">
                <h3 className="text-[14px] font-semibold text-[#0f172a]">Sends by mailbox</h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {analytics.per_inbox_sent.map((row) => (
                    <div
                      key={row.inbox_id}
                      className="flex items-center justify-between rounded-[8px] border border-[#e2e8f0] bg-white px-3.5 py-2.5 text-[13px]"
                    >
                      <span className="truncate font-medium text-[#0f172a]">{row.email || row.inbox_id}</span>
                      <span className="font-semibold tabular-nums text-[#155eef]">{row.sent} sent</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="space-y-2">
              <h3 className="text-[14px] font-semibold text-[#0f172a]">
                Enrolled leads ({leads.length})
              </h3>
              {leads.length === 0 ? (
                <p className="text-[13px] text-[#475569]">No leads enrolled in this campaign yet.</p>
              ) : (
                <div className="overflow-x-auto rounded-[10px] border border-[#e2e8f0]">
                  <table className="w-full text-left text-[13px]">
                    <thead className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                      <tr>
                        <th className="px-3.5 py-2.5">Lead</th>
                        <th className="px-3.5 py-2.5">Status</th>
                        <th className="px-3.5 py-2.5">Step</th>
                        <th className="px-3.5 py-2.5">Note</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f1f5f9]">
                      {leads.slice(0, 100).map((cl) => (
                        <tr key={cl.id}>
                          <td className="px-3.5 py-2.5 font-medium text-[#0f172a]">
                            {cl.lead?.email || cl.email || cl.lead_id}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <Badge tone={leadStatusTone(cl.status)}>{cl.status}</Badge>
                          </td>
                          <td className="px-3.5 py-2.5 tabular-nums text-[#334155]">
                            Step {cl.current_step || 0}
                          </td>
                          <td className="px-3.5 py-2.5 text-[#475569]">
                            {cl.skip_reason || cl.last_error || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {events.length > 0 ? (
              <div className="space-y-2">
                <h3 className="text-[14px] font-semibold text-[#0f172a]">Recent events</h3>
                <ul className="divide-y divide-[#f1f5f9] rounded-[10px] border border-[#e2e8f0]">
                  {events.slice(0, 15).map((ev) => (
                    <li key={ev.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-[13px]">
                      <span className="font-medium text-[#0f172a]">
                        {ev.event_type} · {ev.lead_email || ev.lead_id}
                      </span>
                      <span className="text-[12px] text-[#64748b] tabular-nums">
                        {ev.created_at ? new Date(ev.created_at).toLocaleString() : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        )}
      </div>
    </Modal>
  );
}
