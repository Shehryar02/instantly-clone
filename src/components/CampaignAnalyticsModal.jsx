'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { errorText, fetchWithTimeout as fetch } from '@/lib/api/client';
import RequestError from './RequestError';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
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
  const [loading, setLoading] = useState(true);
  const showSkeleton = useDelayedLoading(loading, 150);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [range, setRange] = useState('all');
  const [campaign, setCampaign] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [steps, setSteps] = useState([]);
  const [events, setEvents] = useState([]);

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

  const statusInfo = campaignStatusTone(campaign?.status);
  const hasAnyData = Boolean(analytics && (analytics.sent > 0 || events.length > 0 || (analytics.per_inbox_sent?.length || 0) > 0));

  return (
    <Modal
      open={isOpen}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={campaign?.name || 'Campaign analytics'}
      headerRight={campaign ? <Badge tone={statusInfo.tone}>{statusInfo.label}</Badge> : null}
      headerContent={
        <div className="inline-flex rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] p-0.5">
          {[
            { value: 'all', label: 'All time' },
            { value: '7d', label: '7 days' },
            { value: '30d', label: '30 days' },
          ].map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setRange(opt.value)}
              className={`rounded-[6px] px-3 py-1 text-[12px] font-semibold transition-colors ${
                range === opt.value ? 'bg-white text-[#0f172a] shadow-2xs' : 'text-[#475569] hover:text-[#0f172a]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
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
          <>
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
          </>
        )}
      </div>
    </Modal>
  );
}
