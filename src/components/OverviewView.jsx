'use client';

import React, { useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Circle,
  Mail,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
} from 'lucide-react';
import { requestJson } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';
import { useNewRowIds } from '@/lib/motion';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import EmptyState from '@/components/ui/EmptyState';
import SectionErrorBoundary from '@/components/ui/SectionErrorBoundary';
import { OverviewSkeleton, useDelayedLoading } from '@/components/ui/Skeleton';
import { CountUp, Sparkline } from '@/components/ui/MetricVisuals';
import RequestError from '@/components/RequestError';

function eventLabel(type) {
  switch (type) {
    case 'sent': return { label: 'Sent', tone: 'blue' };
    case 'replied': return { label: 'Replied', tone: 'green' };
    case 'ooo_replied': return { label: 'Out of office', tone: 'neutral' };
    case 'bounced': return { label: 'Bounced', tone: 'rose' };
    case 'soft_bounced': return { label: 'Soft bounced', tone: 'amber' };
    case 'unsubscribed': return { label: 'Unsubscribed', tone: 'amber' };
    case 'campaign_resumed': return { label: 'Resumed', tone: 'blue' };
    case 'failed': return { label: 'Failed', tone: 'rose' };
    default: return { label: type || 'Event', tone: 'neutral' };
  }
}

export default function OverviewView({ onNavigate, onCreateCampaign }) {
  const queryClient = useQueryClient();

  const overviewQuery = useQuery({
    queryKey: ['overview', 'summary'],
    queryFn: async () => {
      const [cData, iData, lData, aData] = await Promise.all([
        requestJson('/api/campaigns'),
        requestJson('/api/inboxes'),
        requestJson('/api/leads'),
        requestJson('/api/activity'),
      ]);
      return {
        campaigns: cData.campaigns || [],
        inboxes: iData.inboxes || [],
        leadsCount: (lData.leads || []).length,
        allEvents: aData.events || [],
      };
    },
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    placeholderData: (prev) => prev,
  });

  useEffect(() => {
    const onChange = () => {
      queryClient.invalidateQueries({ queryKey: ['overview'] });
    };
    window.addEventListener('outreach:data-changed', onChange);
    return () => window.removeEventListener('outreach:data-changed', onChange);
  }, [queryClient]);

  const isFirstLoad = overviewQuery.isPending && !overviewQuery.data;
  const showSkeleton = useDelayedLoading(isFirstLoad, 150);

  const campaigns = useMemo(() => overviewQuery.data?.campaigns || [], [overviewQuery.data]);
  const inboxes = useMemo(() => overviewQuery.data?.inboxes || [], [overviewQuery.data]);
  const leadsCount = overviewQuery.data?.leadsCount || 0;
  const allEvents = useMemo(() => overviewQuery.data?.allEvents || [], [overviewQuery.data]);
  const events = useMemo(() => allEvents.slice(0, 8), [allEvents]);
  const newEventIds = useNewRowIds(allEvents, (ev) => ev.id, isFirstLoad);
  const error = overviewQuery.error ? (overviewQuery.error.message || 'Unable to load workspace overview.') : '';

  const metrics = useMemo(() => {
    const sentToday = inboxes.reduce((sum, i) => sum + Number(i.sent_today || 0), 0);
    const replies = campaigns.reduce((sum, c) => sum + Number(c.analytics?.replied || 0), 0);
    const bounces = campaigns.reduce((sum, c) => sum + Number(c.analytics?.bounced || 0), 0);
    const activeCampaigns = campaigns.filter((c) => c.status === 'running').length;
    return { sentToday, replies, bounces, activeCampaigns };
  }, [campaigns, inboxes]);

  const checklist = useMemo(
    () => [
      {
        id: 'mailbox',
        title: 'Add a sender mailbox',
        done: inboxes.length > 0,
        actionLabel: 'Go to Inboxes',
        onClick: () => onNavigate('inboxes'),
      },
      {
        id: 'leads',
        title: 'Import leads',
        done: leadsCount > 0,
        actionLabel: 'Go to Leads',
        onClick: () => onNavigate('leads'),
      },
      {
        id: 'campaign',
        title: 'Create a campaign',
        done: campaigns.length > 0,
        actionLabel: 'New campaign',
        onClick: onCreateCampaign,
      },
      {
        id: 'launch',
        title: 'Launch a campaign',
        done: campaigns.some((c) => ['running', 'scheduled', 'completed'].includes(c.status)),
        actionLabel: 'View campaigns',
        onClick: () => onNavigate('campaigns'),
      },
    ],
    [inboxes.length, leadsCount, campaigns, onNavigate, onCreateCampaign]
  );

  const completedSteps = checklist.filter((s) => s.done).length;

  const sparklines = useMemo(() => {
    if (!allEvents.length) return { sent: [], replied: [], bounced: [] };
    const latestIso = allEvents.reduce(
      (max, ev) => (String(ev.created_at || '') > max ? String(ev.created_at || '') : max),
      ''
    );
    const anchorMs = latestIso ? Date.parse(latestIso) : 0;
    if (!anchorMs) return { sent: [], replied: [], bounced: [] };
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(anchorMs - (6 - i) * 86_400_000);
      return d.toISOString().slice(0, 10);
    });
    const bucket = (type) =>
      days.map((day) =>
        allEvents.filter((ev) => ev.event_type === type && String(ev.created_at || '').startsWith(day)).length
      );
    return { sent: bucket('sent'), replied: bucket('replied'), bounced: bucket('bounced') };
  }, [allEvents]);

  if (isFirstLoad) {
    return showSkeleton ? <OverviewSkeleton /> : <div className="min-h-[360px]" aria-busy="true" />;
  }

  return (
    <div className="of-content-reveal space-y-6 min-w-0">
      <PageHeader
        title="Overview"
        description="Live summary of your sending activity, mailbox health, and setup progress."
        secondaryActions={
          <Button
            variant="secondary"
            onClick={() => overviewQuery.refetch()}
            loading={overviewQuery.isFetching}
          >
            <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            Refresh
          </Button>
        }
        primaryAction={
          <Button variant="primary" onClick={onCreateCampaign}>
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            New Campaign
          </Button>
        }
      />

      <RequestError error={error} onRetry={() => overviewQuery.refetch()} />

      {/* 4 Real Metric Cards */}
      <SectionErrorBoundary sectionName="Metrics">
        <div className="of-stagger grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { label: 'Sent today', value: metrics.sentToday, icon: Send, spark: sparklines.sent, color: '#155eef' },
            { label: 'Replies', value: metrics.replies, icon: MessageSquare, spark: sparklines.replied, color: '#047857' },
            { label: 'Bounces', value: metrics.bounces, icon: AlertTriangle, spark: sparklines.bounced, color: '#be123c' },
            { label: 'Active campaigns', value: metrics.activeCampaigns, icon: Activity, spark: [], color: '#155eef' },
          ].map((stat) => {
            const Icon = stat.icon;
            return (
              <div key={stat.label} className="of-surface-card p-5">
                <div className="flex items-center justify-between text-[13px] font-medium text-[#475569]">
                  <span>{stat.label}</span>
                  <Icon className="h-4 w-4 text-[#64748b]" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <div className="mt-2 flex items-end justify-between gap-3">
                  <div className="font-[family-name:var(--font-heading)] text-[28px] font-bold tabular-nums tracking-tight text-[#0f172a]">
                    <CountUp value={stat.value} />
                  </div>
                  <Sparkline points={stat.spark} color={stat.color} />
                </div>
              </div>
            );
          })}
        </div>
      </SectionErrorBoundary>

      {/* Setup Checklist + Mailbox Health */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <SectionErrorBoundary sectionName="Setup checklist">
          <section className="lg:col-span-5 rounded-[12px] border border-[#e2e8f0] bg-white p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-[16px] font-semibold text-[#0f172a]">Setup checklist</h2>
                <p className="text-[13px] text-[#475569]">
                  {completedSteps} of {checklist.length} steps complete
                </p>
              </div>
              <Badge tone={completedSteps === checklist.length ? 'green' : 'blue'}>
                {completedSteps}/{checklist.length}
              </Badge>
            </div>

            <ul className="divide-y divide-[#f1f5f9]">
              {checklist.map((step) => (
                <li key={step.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {step.done ? (
                      <CheckCircle2 className="h-5 w-5 shrink-0 text-[#047857]" strokeWidth={1.75} aria-hidden="true" />
                    ) : (
                      <Circle className="h-5 w-5 shrink-0 text-[#cbd5e1]" strokeWidth={1.75} aria-hidden="true" />
                    )}
                    <span
                      className={`text-[14px] font-medium truncate ${
                        step.done ? 'text-[#64748b] line-through' : 'text-[#0f172a]'
                      }`}
                    >
                      {step.title}
                    </span>
                  </div>
                  {!step.done ? (
                    <button
                      type="button"
                      onClick={step.onClick}
                      className="inline-flex shrink-0 items-center gap-1 text-[13px] font-semibold text-[#155eef] hover:text-[#1048bc]"
                    >
                      {step.actionLabel}
                      <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        </SectionErrorBoundary>

        <SectionErrorBoundary sectionName="Mailbox health">
          <section className="lg:col-span-7 rounded-[12px] border border-[#e2e8f0] bg-white p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-[16px] font-semibold text-[#0f172a]">Mailbox health</h2>
                <p className="text-[13px] text-[#475569]">Daily send usage and status across connected inboxes</p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => onNavigate('inboxes')}>
                Manage
              </Button>
            </div>

            {inboxes.length === 0 ? (
              <EmptyState
                icon={Mail}
                title="No sender mailboxes connected"
                description="Connect an SMTP/IMAP or Gmail OAuth mailbox to start sending sequences."
                action={
                  <Button variant="primary" size="sm" onClick={() => onNavigate('inboxes')}>
                    Add mailbox
                  </Button>
                }
              />
            ) : (
              <ul className="divide-y divide-[#f1f5f9]">
                {inboxes.slice(0, 5).map((inbox) => {
                  const cap = Number(inbox.effective_daily_cap ?? inbox.daily_cap ?? 30);
                  const sent = Number(inbox.sent_today || 0);
                  const pct = Math.min(100, cap > 0 ? Math.round((sent / cap) * 100) : 0);
                  const isActive = inbox.status === 'active';
                  const isAuthError = inbox.status === 'auth_error';
                  return (
                    <li key={inbox.id} className="py-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[14px] font-semibold text-[#0f172a] truncate">{inbox.email}</div>
                          <div className="text-[12px] text-[#475569]">
                            {inbox.provider === 'gmail_oauth' ? 'Gmail OAuth2' : 'SMTP / IMAP'}
                            {inbox.pause_reason ? ` · ${inbox.pause_reason}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-[13px] font-medium tabular-nums text-[#334155]">
                            {sent} / {cap} today
                          </span>
                          <Badge tone={isActive ? 'green' : isAuthError ? 'rose' : 'neutral'}>
                            {isActive ? 'Active' : isAuthError ? 'Auth error' : 'Paused'}
                          </Badge>
                        </div>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#e2e8f0]">
                        <div
                          className={`h-full rounded-full transition-transform duration-[var(--of-dur-feedback)] ease-[var(--of-ease-out)] origin-left ${isActive ? 'bg-[#155eef]' : 'bg-[#64748b]'}`}
                          style={{ transform: `scaleX(${pct / 100})` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </SectionErrorBoundary>
      </div>

      {/* Recent Activity */}
      <SectionErrorBoundary sectionName="Recent activity">
        <section className="rounded-[12px] border border-[#e2e8f0] bg-white p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-semibold text-[#0f172a]">Recent activity</h2>
              <p className="text-[13px] text-[#475569]">Latest sends, replies, bounces, and unsubscribes</p>
            </div>
            <Button size="sm" variant="ghost" onClick={() => onNavigate('activity')}>
              View all
            </Button>
          </div>

          {events.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="No activity yet"
              description="When campaigns send emails or detect replies and bounces, events will appear here."
            />
          ) : (
            <ul className="divide-y divide-[#f1f5f9]">
              {events.map((ev) => {
                const badge = eventLabel(ev.event_type);
                const isNew = newEventIds.has(ev.id);
                return (
                  <li
                    key={ev.id}
                    className={`flex flex-wrap items-center justify-between gap-3 py-3 text-[13px] ${isNew ? 'of-row-enter' : ''}`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Badge tone={badge.tone}>{badge.label}</Badge>
                      <div className="min-w-0">
                        <span className="font-semibold text-[#0f172a]">{ev.lead_email || 'Unknown recipient'}</span>
                        {ev.campaign_name ? (
                          <span className="text-[#475569]"> · {ev.campaign_name}</span>
                        ) : null}
                        {ev.note ? (
                          <div className="text-[12px] text-[#64748b] truncate max-w-xl">{ev.note}</div>
                        ) : null}
                      </div>
                    </div>
                    <time className="text-[12px] text-[#64748b] tabular-nums shrink-0">
                      {ev.created_at ? new Date(ev.created_at).toLocaleString() : ''}
                    </time>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </SectionErrorBoundary>
    </div>
  );
}
