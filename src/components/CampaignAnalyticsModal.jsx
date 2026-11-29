'use client';

import React, { useState, useEffect } from 'react';
import { X, BarChart3 } from 'lucide-react';

function leadStatusStyle(status) {
  switch (status) {
    case 'replied':
      return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25';
    case 'in_progress':
      return 'bg-blue-500/10 text-blue-400 border-blue-500/25';
    case 'pending':
      return 'bg-zinc-800 text-zinc-300 border-zinc-700';
    case 'completed':
      return 'bg-teal-500/10 text-teal-400 border-teal-500/25';
    case 'bounced':
    case 'unsubscribed':
      return 'bg-rose-500/10 text-rose-400 border-rose-500/25';
    case 'skipped':
    case 'paused':
      return 'bg-amber-500/10 text-amber-400 border-amber-500/25';
    default:
      return 'bg-zinc-800 text-zinc-400 border-zinc-700';
  }
}

export default function CampaignAnalyticsModal({ isOpen, campaignId, onClose }) {
  const [loading, setLoading] = useState(false);
  const [campaign, setCampaign] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [leads, setLeads] = useState([]);

  useEffect(() => {
    if (!isOpen || !campaignId) return;
    let cancelled = false;

    async function load() {
      setLoading(true);
      try {
        const [campRes, leadsRes] = await Promise.all([
          fetch(`/api/campaigns/${campaignId}`),
          fetch(`/api/campaigns/${campaignId}/leads`),
        ]);
        const [campData, leadsData] = await Promise.all([campRes.json(), leadsRes.json()]);
        if (cancelled) return;
        setCampaign(campData.campaign || null);
        setAnalytics(campData.analytics || null);
        setLeads(leadsData.campaign_leads || []);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [isOpen, campaignId]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-xl border border-zinc-800 bg-[#111318] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800/80 bg-[#0e1014]">
          <div className="flex items-center gap-2.5">
            <BarChart3 className="h-4 w-4 text-blue-400" />
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                {campaign?.name || 'Campaign Analytics'}
              </h3>
              <p className="text-[11px] text-zinc-400">
                Delivery performance, per-step replies, and per-lead sequence progress
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          {loading || !analytics ? (
            <div className="py-14 text-center text-zinc-400">Loading analytics...</div>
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
                    className="rounded-lg border border-zinc-800 bg-[#0b0c0f] p-3.5"
                  >
                    <div className="text-zinc-400">{c.label}</div>
                    <div className="mt-1 text-xl font-semibold text-zinc-100 font-mono">{c.val}</div>
                    <div className="mt-0.5 text-[11px] text-zinc-500">{c.sub}</div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-lg border border-zinc-800 bg-[#0b0c0f] overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-zinc-800 font-medium text-zinc-200">
                    Replies by Step
                  </div>
                  <div className="divide-y divide-zinc-800/60">
                    {Object.keys(analytics.per_step_replies || {}).length === 0 ? (
                      <div className="p-4 text-center text-zinc-500">No replies yet</div>
                    ) : (
                      Object.entries(analytics.per_step_replies).map(([step, count]) => (
                        <div key={step} className="px-3.5 py-2 flex justify-between">
                          <span className="text-zinc-300">Step {step}</span>
                          <span className="font-mono text-emerald-400">{count}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="rounded-lg border border-zinc-800 bg-[#0b0c0f] overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-zinc-800 font-medium text-zinc-200">
                    Sent by Inbox
                  </div>
                  <div className="divide-y divide-zinc-800/60">
                    {(analytics.per_inbox_sent || []).length === 0 ? (
                      <div className="p-4 text-center text-zinc-500">No sends yet</div>
                    ) : (
                      analytics.per_inbox_sent.map((row) => (
                        <div key={row.inbox_id} className="px-3.5 py-2 flex justify-between">
                          <span className="text-zinc-300 truncate">{row.email || row.inbox_id}</span>
                          <span className="font-mono text-zinc-100">{row.sent}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-zinc-800 bg-[#0b0c0f] overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-zinc-800 font-medium text-zinc-200">
                  Enrolled Leads ({leads.length})
                </div>
                <div className="overflow-x-auto max-h-64 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-zinc-900/60 text-zinc-400 border-b border-zinc-800 text-[11px]">
                      <tr>
                        <th className="py-2 px-3 font-medium">Lead</th>
                        <th className="py-2 px-3 font-medium">Status</th>
                        <th className="py-2 px-3 font-medium">Step</th>
                        <th className="py-2 px-3 font-medium">Inbox</th>
                        <th className="py-2 px-3 font-medium">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {leads.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-6 text-center text-zinc-500">
                            No leads enrolled yet.
                          </td>
                        </tr>
                      ) : (
                        leads.map((cl, idx) => (
                          <tr key={`${cl.id}-${idx}`}>
                            <td className="py-2 px-3">
                              <div className="text-zinc-100 font-medium">
                                {cl.lead_name || cl.lead_id}
                              </div>
                              <div className="font-mono text-[11px] text-zinc-400">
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
                            <td className="py-2 px-3 font-mono text-zinc-300">
                              Step {cl.current_step || 0}
                            </td>
                            <td className="py-2 px-3 text-zinc-400">{cl.inbox_email || '—'}</td>
                            <td className="py-2 px-3 text-zinc-500">
                              {cl.skip_reason || cl.last_error || '—'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
