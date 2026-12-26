'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BarChart3, RotateCcw } from 'lucide-react';
import { errorText, fetchWithTimeout as fetch } from '@/lib/api/client';
import { useConfirm } from '@/components/ConfirmationProvider';
import { dataChanged } from '@/components/useResource';
import { notify } from '@/components/ui/Toast';
import RequestError from './RequestError';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Tabs from '@/components/ui/Tabs';
import EmptyState from '@/components/ui/EmptyState';
import { AnalyticsSkeleton, useDelayedLoading } from '@/components/ui/Skeleton';

function campaignStatusTone(status) {
  switch (status) {
    case 'running': return { label: 'Running', tone: 'green' };
    case 'scheduled': return { label: 'Scheduled', tone: 'amber' };
    case 'paused': return { label: 'Paused', tone: 'neutral' };
    case 'stopped': return { label: 'Stopped', tone: 'rose' };
    case 'completed': return { label: 'Completed', tone: 'blue' };
    default: return { label: 'Draft', tone: 'neutral' };
  }
}

function SendsRepliesChart({ series }) {
  const width = 760;
  const height = 160;
  const padX = 28;
  const padY = 18;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const maxVal = Math.max(1, ...series.flatMap((d) => [d.sent, d.replied]));

  const toPoints = (key) =>
    series
      .map((d, idx) => {
        const x = padX + (series.length === 1 ? innerW / 2 : (idx / (series.length - 1)) * innerW);
        const y = padY + innerH - (d[key] / maxVal) * innerH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[12px] text-[#475569]">
        <span className="font-semibold text-[#0f172a]">Sends &amp; replies over time</span>
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#155eef]" />
            Sent
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#047857]" />
            Replies
          </span>
        </div>
      </div>
      <div className="w-full overflow-hidden rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc] p-3">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-[150px] w-full" role="img" aria-label="Sends and replies over time">
          {[0, 0.5, 1].map((t) => {
            const y = padY + innerH * t;
            return <line key={t} x1={padX} y1={y} x2={width - padX} y2={y} stroke="#e2e8f0" strokeWidth="1" />;
          })}
          <polyline fill="none" stroke="#155eef" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" points={toPoints('sent')} />
          <polyline fill="none" stroke="#047857" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" points={toPoints('replied')} />
        </svg>
        <div className="mt-1 flex justify-between px-4 text-[11px] text-[#64748b] tabular-nums">
          <span>{series[0]?.day}</span>
          <span>{series[Math.floor(series.length / 2)]?.day}</span>
          <span>{series[series.length - 1]?.day}</span>
        </div>
      </div>
    </div>
  );
}

export default function CampaignAnalyticsModal({ isOpen, campaignId, onClose }) {
  const confirm = useConfirm();
  const [loading, setLoading] = useState(true);
  const showSkeleton = useDelayedLoading(loading, 150);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [range, setRange] = useState('all');
  const [campaign, setCampaign] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [steps, setSteps] = useState([]);
  const [events, setEvents] = useState([]);
  const [enrollments, setEnrollments] = useState([]);
  const [retryingPaused, setRetryingPaused] = useState(false);
  const [retrySummary, setRetrySummary] = useState(null);

  useEffect(() => {
    if (!isOpen || !campaignId) return;
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError('');
      try {
        const [campRes, activityRes] = await Promise.all([
          fetch(`/api/campaigns/${campaignId}`),
          fetch(`/api/activity?campaign_id=${encodeURIComponent(campaignId)}`),
        ]);
        const [campData, activityData] = await Promise.all([
          campRes.json().catch(() => ({})),
          activityRes.json().catch(() => ({})),
        ]);
        if (!campRes.ok || !activityRes.ok) {
          throw new Error(
            errorText(campData, '') || errorText(activityData, 'Unable to load campaign analytics.')
          );
        }
        if (cancelled) return;
        setCampaign(campData.campaign || null);
        setAnalytics(campData.analytics || null);
        setSteps(campData.steps || []);
        setEvents(activityData.events || []);
        setEnrollments(activityData.enrollments || []);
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

  const filteredEvents = useMemo(() => {
    if (range === 'all' || events.length === 0) return events;
    const latestIso = events.reduce(
      (max, ev) => (String(ev.created_at || '') > max ? String(ev.created_at || '') : max),
      ''
    );
    const anchorMs = latestIso ? Date.parse(latestIso) : 0;
    if (!anchorMs) return events;
    const days = range === '7d' ? 7 : 30;
    const cutoff = anchorMs - days * 86_400_000;
    return events.filter((ev) => {
      const ts = Date.parse(ev.created_at || '');
      return !Number.isNaN(ts) && ts >= cutoff;
    });
  }, [events, range]);

  const timeSeries = useMemo(() => {
    if (filteredEvents.length === 0) return [];
    const byDay = new Map();
    for (const ev of filteredEvents) {
      const day = String(ev.created_at || '').slice(0, 10);
      if (!day) continue;
      if (!byDay.has(day)) byDay.set(day, { day, sent: 0, replied: 0 });
      const row = byDay.get(day);
      if (ev.event_type === 'sent') row.sent += 1;
      if (ev.event_type === 'replied') row.replied += 1;
    }
    return Array.from(byDay.values()).sort((a, b) => a.day.localeCompare(b.day));
  }, [filteredEvents]);

  const perStepRows = useMemo(() => {
    const map = new Map();
    for (const s of steps) {
      map.set(Number(s.step_number), {
        step_number: Number(s.step_number),
        subject: s.subject || (s.step_number === 1 ? '(No subject)' : 'Same-thread follow-up'),
        sent: 0,
        replied: 0,
        bounced: 0,
      });
    }
    for (const ev of filteredEvents) {
      const num = Number(ev.step_number || 1);
      if (!map.has(num)) {
        map.set(num, { step_number: num, subject: `Step ${num}`, sent: 0, replied: 0, bounced: 0 });
      }
      const row = map.get(num);
      if (ev.event_type === 'sent') row.sent += 1;
      if (ev.event_type === 'replied') row.replied += 1;
      if (ev.event_type === 'bounced') row.bounced += 1;
    }
    return Array.from(map.values()).sort((a, b) => a.step_number - b.step_number);
  }, [steps, filteredEvents]);

  const pausedEnrollments = useMemo(
    () => enrollments.filter((en) => en.status === 'paused'),
    [enrollments]
  );

  const handleRetryPausedLeads = async (campaignLeadIds = null) => {
    const count = campaignLeadIds ? campaignLeadIds.length : pausedEnrollments.length;
    if (count === 0 || !campaignId) return;

    const approved = await confirm({
      title: campaignLeadIds ? 'Retry this paused lead?' : `Retry ${count} paused lead${count === 1 ? '' : 's'}?`,
      description:
        'Eligible paused leads will be re-queued for sending. Any lead with a claimed, accepted, uncertain, or already-committed delivery journal (or on the Suppression List) is automatically refused so duplicate emails cannot be sent.',
      confirmLabel: 'Retry paused leads',
    });
    if (!approved) return;

    setRetryingPaused(true);
    setRetrySummary(null);
    try {
      const res = await fetch(`/api/campaigns/${campaignId}/retry-paused`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(campaignLeadIds ? { campaign_lead_ids: campaignLeadIds } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok && res.status !== 409) {
        throw new Error(errorText(data, 'Failed to retry paused leads.'));
      }
      const retriedCount = Number(data.retried_count || 0);
      const refusedCount = Number(data.refused_count || 0);
      const refused = Array.isArray(data.refused) ? data.refused : [];
      setRetrySummary({ retriedCount, refusedCount, refused });

      if (retriedCount > 0 && refusedCount === 0) {
        notify('ok', `Re-queued ${retriedCount} paused lead${retriedCount === 1 ? '' : 's'} for delivery.`);
      } else if (retriedCount > 0 && refusedCount > 0) {
        notify(
          'warn',
          `Re-queued ${retriedCount} lead${retriedCount === 1 ? '' : 's'}, but refused ${refusedCount} to prevent duplicate or suppressed sends.`
        );
      } else {
        notify(
          'warn',
          errorText(data, `Refused ${refusedCount} paused lead${refusedCount === 1 ? '' : 's'} to prevent duplicate sends.`)
        );
      }

      setRetry((n) => n + 1);
      dataChanged();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to retry paused leads.');
    } finally {
      setRetryingPaused(false);
    }
  };

  const statusInfo = campaignStatusTone(campaign?.status);
  const hasAnyData = Boolean(
    analytics &&
      (analytics.sent > 0 ||
        analytics.paused > 0 ||
        pausedEnrollments.length > 0 ||
        events.length > 0 ||
        (analytics.per_inbox_sent?.length || 0) > 0)
  );

  return (
    <Modal
      open={isOpen}
      onOpenChange={(next) => {
        if (!next) {
          setRetrySummary(null);
          onClose();
        }
      }}
      title={campaign?.name || 'Campaign analytics'}
      headerRight={campaign ? <Badge tone={statusInfo.tone}>{statusInfo.label}</Badge> : null}
      headerContent={
        <Tabs
          items={[
            { value: 'all', label: 'All time' },
            { value: '7d', label: '7 days' },
            { value: '30d', label: '30 days' },
          ]}
          value={range}
          onChange={setRange}
          ariaLabel="Analytics date range"
        />
      }
      size="lg"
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
          showSkeleton ? <AnalyticsSkeleton /> : <div className="min-h-[260px]" aria-busy="true" />
        ) : !hasAnyData ? (
          <EmptyState
            icon={BarChart3}
            title="No delivery data yet"
            description="Launch this campaign to start tracking sends, replies, bounces, and per-step performance."
          />
        ) : (
          <div className="of-content-reveal space-y-6">
            {/* Row of 4 Stat Tiles */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: 'Sent', value: analytics.sent || 0, sub: `${analytics.leads_remaining || 0} remaining` },
                { label: 'Replies', value: analytics.replied || 0, sub: `${analytics.reply_rate_pct || 0}% reply rate` },
                { label: 'Bounces', value: analytics.bounced || 0, sub: `${analytics.bounce_rate_pct || 0}% bounce rate` },
                { label: 'Unsubscribed', value: analytics.unsubscribed || 0, sub: `${analytics.ooo_replied || 0} out of office` },
              ].map((tile) => (
                <div key={tile.label} className="rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc] p-4">
                  <div className="text-[12px] font-medium text-[#475569]">{tile.label}</div>
                  <div className="mt-1 font-[family-name:var(--font-heading)] text-[24px] font-bold tabular-nums text-[#0f172a]">
                    {tile.value}
                  </div>
                  <div className="mt-0.5 text-[12px] text-[#64748b]">{tile.sub}</div>
                </div>
              ))}
            </div>

            {/* Line Chart of Sends & Replies Over Time */}
            {timeSeries.length > 0 ? <SendsRepliesChart series={timeSeries} /> : null}

            {/* Paused Leads Recovery Panel (ENG-14) */}
            {(pausedEnrollments.length > 0 || retrySummary) ? (
              <div className="space-y-3 rounded-[10px] border border-[#fde68a] bg-[#fffbeb] p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#b45309]" strokeWidth={1.75} aria-hidden="true" />
                    <div className="min-w-0">
                      <h3 className="text-[14px] font-semibold text-[#92400e]">
                        Paused leads ({pausedEnrollments.length})
                      </h3>
                      <p className="mt-0.5 text-[12px] text-[#78350f]">
                        Leads paused after temporary delivery errors or policy rejections can be safely retried once the issue is fixed. Leads with uncertain, claimed, accepted, or committed journals are refused automatically to prevent duplicates.
                      </p>
                    </div>
                  </div>
                  {pausedEnrollments.length > 0 && campaign?.status !== 'stopped' ? (
                    <Button
                      size="sm"
                      variant="primary"
                      loading={retryingPaused}
                      onClick={() => handleRetryPausedLeads()}
                    >
                      <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      Retry paused leads
                    </Button>
                  ) : null}
                </div>

                {retrySummary ? (
                  <div
                    role="status"
                    className={`rounded-[8px] border px-3 py-2.5 text-[12px] ${
                      retrySummary.refusedCount > 0
                        ? 'border-[#fecdd3] bg-[#fff1f2] text-[#9f1239]'
                        : 'border-[#a7f3d0] bg-[#ecfdf5] text-[#065f46]'
                    }`}
                  >
                    <div className="font-semibold">
                      Retried: {retrySummary.retriedCount} · Refused for safety: {retrySummary.refusedCount}
                    </div>
                    {retrySummary.refused.length > 0 ? (
                      <ul className="mt-1.5 list-disc space-y-1 pl-4">
                        {retrySummary.refused.slice(0, 6).map((item) => (
                          <li key={item.campaign_lead_id}>
                            <span className="font-medium">{item.lead_email || item.campaign_lead_id}:</span>{' '}
                            {item.reason}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : null}

                {pausedEnrollments.length > 0 ? (
                  <div className="overflow-x-auto rounded-[8px] border border-[#fde68a] bg-white">
                    <table className="w-full text-left border-collapse text-[12px]">
                      <thead>
                        <tr className="border-b border-[#fef3c7] bg-[#fffbeb]/60 font-semibold text-[#78350f]">
                          <th className="px-3 py-2">Lead</th>
                          <th className="px-3 py-2">Next step</th>
                          <th className="px-3 py-2">Reason</th>
                          {campaign?.status !== 'stopped' ? <th className="px-3 py-2 text-right">Action</th> : null}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f1f5f9]">
                        {pausedEnrollments.slice(0, 25).map((en) => (
                          <tr key={en.id}>
                            <td className="px-3 py-2 font-medium text-[#0f172a] whitespace-nowrap">
                              {en.lead_email || en.lead_id}
                            </td>
                            <td className="px-3 py-2 text-[#475569] whitespace-nowrap">
                              Step {Number(en.current_step || 0) + 1}
                            </td>
                            <td className="px-3 py-2 text-[#475569] max-w-[340px]">
                              {en.last_error || 'Paused after delivery failure.'}
                            </td>
                            {campaign?.status !== 'stopped' ? (
                              <td className="px-3 py-2 text-right whitespace-nowrap">
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={retryingPaused}
                                  onClick={() => handleRetryPausedLeads([en.id])}
                                >
                                  Retry
                                </Button>
                              </td>
                            ) : null}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Per-Mailbox Table */}
            <div className="space-y-2">
              <h3 className="text-[14px] font-semibold text-[#0f172a]">Performance by mailbox</h3>
              {(analytics.per_inbox_sent?.length || 0) === 0 ? (
                <p className="text-[13px] text-[#64748b]">No mailbox sends recorded yet.</p>
              ) : (
                <div className="overflow-x-auto rounded-[10px] border border-[#e2e8f0]">
                  <table className="w-full text-left border-collapse text-[13px]">
                    <thead>
                      <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[12px] font-semibold text-[#475569]">
                        <th className="px-4 py-2.5">Sender mailbox</th>
                        <th className="px-4 py-2.5 text-right">Emails sent</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f1f5f9]">
                      {analytics.per_inbox_sent.map((row) => (
                        <tr key={row.inbox_id}>
                          <td className="px-4 py-2.5 font-medium text-[#0f172a]">{row.email}</td>
                          <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-[#0f172a]">
                            {row.sent}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Per-Step Table */}
            <div className="space-y-2">
              <h3 className="text-[14px] font-semibold text-[#0f172a]">Performance by step</h3>
              <div className="overflow-x-auto rounded-[10px] border border-[#e2e8f0]">
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[12px] font-semibold text-[#475569]">
                      <th className="px-4 py-2.5">Step</th>
                      <th className="px-4 py-2.5">Subject</th>
                      <th className="px-4 py-2.5 text-right">Sent</th>
                      <th className="px-4 py-2.5 text-right">Replies</th>
                      <th className="px-4 py-2.5 text-right">Bounces</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f1f5f9]">
                    {perStepRows.map((row) => (
                      <tr key={row.step_number}>
                        <td className="px-4 py-2.5 font-semibold text-[#0f172a]">
                          {row.step_number === 1 ? 'Email 1' : `Follow-up ${row.step_number - 1}`}
                        </td>
                        <td className="px-4 py-2.5 text-[#334155] truncate max-w-[300px]">{row.subject}</td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-[#0f172a]">{row.sent}</td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-[#047857]">{row.replied}</td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-[#be123c]">{row.bounced}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
