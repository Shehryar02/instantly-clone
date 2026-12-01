'use client';
import { fetchWithTimeout as fetch } from '@/lib/api/client';

import React, { useState, useEffect } from 'react';
import RequestError from './RequestError';
import { X, BarChart3 } from 'lucide-react';

function leadStatusStyle(status) {
  switch (status) {
    case 'replied':
      return 'bg-emerald-500/10 text-emerald-600 border-emerald-500/25';
    case 'in_progress':
      return 'bg-blue-500/10 text-blue-600 border-blue-500/25';
    case 'pending':
      return 'bg-[#eaecf0] text-[#475467] border-[#d0d5dd]';
    case 'completed':
      return 'bg-teal-500/10 text-teal-400 border-teal-500/25';
    case 'bounced':
    case 'unsubscribed':
      return 'bg-rose-500/10 text-rose-600 border-rose-500/25';
    case 'skipped':
    case 'paused':
      return 'bg-amber-500/10 text-amber-600 border-amber-500/25';
    default:
      return 'bg-[#eaecf0] text-[#667085] border-[#d0d5dd]';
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
      try {
        const [campRes, leadsRes, activityRes] = await Promise.all([
          fetch(`/api/campaigns/${campaignId}`),
          fetch(`/api/campaigns/${campaignId}/leads`),
          fetch(`/api/activity?campaign_id=${encodeURIComponent(campaignId)}`),
        ]);
        const [campData, leadsData, activityData] = await Promise.all([campRes.json(), leadsRes.json(), activityRes.json()]);
        if (!campRes.ok || !leadsRes.ok || !activityRes.ok) throw new Error(campData.error || leadsData.error || activityData.error || 'Unable to load analytics');
        if (cancelled) return;
        setError('');
        setCampaign(campData.campaign || null);
        setAnalytics(campData.analytics || null);
        setLeads(leadsData.campaign_leads || []);
        setEvents(activityData.events || []);
      } catch (err) {
        if (!cancelled) setError(err.message || 'Unable to load analytics');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    Promise.resolve().then(() => { if (!cancelled) load(); });
    return () => {
      cancelled = true;
    };
  }, [isOpen, campaignId, retry]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 backdrop-blur-sm p-4">
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-xl border border-[#eaecf0] bg-[#ffffff] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#eaecf0]/80 bg-[#ffffff]">
          <div className="flex items-center gap-2.5">
            <BarChart3 className="h-4 w-4 text-blue-600" />
            <div>
              <h3 className="text-sm font-semibold text-[#182230]">
                {campaign?.name || 'Campaign Analytics'}
              </h3>
              <p className="text-[11px] text-[#667085]">
                Delivery performance, per-step replies, and per-lead sequence progress
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#667085] hover:bg-[#eaecf0] hover:text-[#182230]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          {error ? <RequestError error={error} onRetry={() => setRetry((n) => n + 1)} /> : loading || !analytics ? (
            <div className="py-14 text-center text-[#667085]">Loading analytics...</div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Sent', val: analytics.sent, sub: `${analytics.failed} failed` },
                  {
                    label: 'Replied',
                    val: analytics.replied,
                    sub: `${analytics.reply_rate_pct}% · ${analytics.ooo_replied} OOO`,
                  },
                  {
                    label: 'Bounced',
                    val: analytics.bounced,
                    sub: `${analytics.bounce_rate_pct}% bounce rate`,
                  },
                  {
                    label: 'Remaining',
                    val: analytics.leads_remaining,
                    sub: `${analytics.completed} done · ${analytics.skipped} skipped`,
                  },
                ].map((c) => (
                  <div
                    key={c.label}
                    className="rounded-lg border border-[#eaecf0] bg-[#f9fafb] p-3.5"
                  >
                    <div className="text-[#667085]">{c.label}</div>
                    <div className="mt-1 text-xl font-semibold text-[#182230] font-mono">{c.val}</div>
                    <div className="mt-0.5 text-[11px] text-[#98a2b3]">{c.sub}</div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-lg border border-[#eaecf0] bg-[#f9fafb] overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-[#eaecf0] font-medium text-[#344054]">
                    Replies by Step
                  </div>
                  <div className="divide-y divide-[#eaecf0]/60">
                    {Object.keys(analytics.per_step_replies || {}).length === 0 ? (
                      <div className="p-4 text-center text-[#98a2b3]">No replies yet</div>
                    ) : (
                      Object.entries(analytics.per_step_replies).map(([step, count]) => (
                        <div key={step} className="px-3.5 py-2 flex justify-between">
                          <span className="text-[#475467]">Step {step}</span>
                          <span className="font-mono text-emerald-600">{count}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="rounded-lg border border-[#eaecf0] bg-[#f9fafb] overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-[#eaecf0] font-medium text-[#344054]">
                    Sent by Inbox
                  </div>
                  <div className="divide-y divide-[#eaecf0]/60">
                    {(analytics.per_inbox_sent || []).length === 0 ? (
                      <div className="p-4 text-center text-[#98a2b3]">No sends yet</div>
                    ) : (
                      analytics.per_inbox_sent.map((row) => (
                        <div key={row.inbox_id} className="px-3.5 py-2 flex justify-between">
                          <span className="text-[#475467] truncate">{row.email || row.inbox_id}</span>
                          <span className="font-mono text-[#182230]">{row.sent}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-[#eaecf0] bg-[#f9fafb] overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-[#eaecf0] font-medium text-[#344054]">
                  Send queue ({leads.length})
                </div>
                <div className="overflow-x-auto max-h-64 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#f2f4f7]/60 text-[#667085] border-b border-[#eaecf0] text-[11px]">
                      <tr>
                        <th className="py-2 px-3 font-medium">Lead</th>
                        <th className="py-2 px-3 font-medium">Status</th>
                        <th className="py-2 px-3 font-medium">Step</th>
                        <th className="py-2 px-3 font-medium">Last sent</th>
                        <th className="py-2 px-3 font-medium">Next follow-up</th>
                        <th className="py-2 px-3 font-medium">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#eaecf0]/60">
                      {leads.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-6 text-center text-[#98a2b3]">
                            No leads enrolled yet.
                          </td>
                        </tr>
                      ) : (
                        leads.map((cl, idx) => (
                          <tr key={`${cl.id}-${idx}`}>
                            <td className="py-2 px-3">
                              <div className="text-[#182230] font-medium">
                                {cl.lead_name || cl.lead_id}
                              </div>
                              <div className="font-mono text-[11px] text-[#667085]">
                                {cl.lead_email}
                              </div>
                            </td>
                            <td className="py-2 px-3">
                              <span
                                className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-medium ${leadStatusStyle(
                                  cl.status
                                )}`}
                              >
                                {cl.status}
                              </span>
                            </td>
                            <td className="py-2 px-3 font-mono text-[#475467]">
                              Step {cl.current_step || 0}
                            </td>
                            <td className="py-2 px-3 text-[#667085]">{cl.last_sent_at ? new Date(cl.last_sent_at).toLocaleString() : '—'}</td>
                            <td className="py-2 px-3 text-[#667085]">{cl.next_send_at ? new Date(cl.next_send_at).toLocaleString() : '—'}</td>
                            <td className="py-2 px-3 text-[#98a2b3]">
                              {cl.skip_reason || cl.last_error || cl.inbox_email || '—'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rounded-lg border border-[#eaecf0] bg-[#f9fafb] overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-[#eaecf0] font-medium text-[#344054]">
                  Activity ({events.length})
                </div>
                <div className="max-h-64 overflow-y-auto divide-y divide-[#eaecf0]/60">
                  {events.length === 0 ? (
                    <div className="p-4 text-center text-[#98a2b3]">No sends, replies, bounces, or skips yet.</div>
                  ) : events.map((event) => (
                    <div key={event.id} className="px-3.5 py-2">
                      <div className="font-medium text-[#182230]">{event.event_type} · step {event.step_number || 1} · {event.lead_email || event.lead_name}</div>
                      <div className="text-[11px] text-[#667085]">
                        {event.created_at ? new Date(event.created_at).toLocaleString() : ''}
                        {event.inbox_email ? ` · ${event.inbox_email}` : ''}
                        {event.note ? ` · ${event.note}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
