'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import EmptyState from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import RequestError from '@/components/RequestError';

function eventLabel(type) {
  switch (type) {
    case 'sent': return { label: 'Sent', tone: 'blue' };
    case 'replied': return { label: 'Replied', tone: 'green' };
    case 'ooo_replied': return { label: 'Out of office', tone: 'neutral' };
    case 'bounced': return { label: 'Bounced', tone: 'rose' };
    case 'unsubscribed': return { label: 'Unsubscribed', tone: 'amber' };
    case 'failed': return { label: 'Failed', tone: 'rose' };
    default: return { label: type || 'Event', tone: 'neutral' };
  }
}

export default function OverviewView({ onNavigate, onCreateCampaign }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [campaigns, setCampaigns] = useState([]);
  const [inboxes, setInboxes] = useState([]);
  const [leadsCount, setLeadsCount] = useState(0);
  const [events, setEvents] = useState([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [cData, iData, lData, aData] = await Promise.all([
        requestJson('/api/campaigns'),
        requestJson('/api/inboxes'),
        requestJson('/api/leads'),
        requestJson('/api/activity'),
      ]);
      setCampaigns(cData.campaigns || []);
      setInboxes(iData.inboxes || []);
      setLeadsCount((lData.leads || []).length);
      setEvents((aData.events || []).slice(0, 8));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load workspace overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => { if (active) loadAll(); });
    const onChange = () => loadAll();
    window.addEventListener('outreach:data-changed', onChange);
    return () => {
      active = false;
      window.removeEventListener('outreach:data-changed', onChange);
    };
  }, [loadAll]);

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

  return (
    <div className="space-y-6 min-w-0">
      <PageHeader
        title="Overview"
        description="Live summary of your sending activity, mailbox health, and setup progress."
        secondaryActions={
          <Button variant="secondary" onClick={loadAll} loading={loading}>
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

      <RequestError error={error} onRetry={loadAll} />

      {/* 4 Real Metric Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: 'Sent today', value: metrics.sentToday, icon: Send },
          { label: 'Replies', value: metrics.replies, icon: MessageSquare },
          { label: 'Bounces', value: metrics.bounces, icon: AlertTriangle },
          { label: 'Active campaigns', value: metrics.activeCampaigns, icon: Activity },
        ].map((stat) => {
          const Icon = stat.icon;
          return (
            <div key={stat.label} className="rounded-[12px] border border-[#e2e8f0] bg-white p-5">
              <div className="flex items-center justify-between text-[13px] font-medium text-[#475569]">
                <span>{stat.label}</span>
                <Icon className="h-4 w-4 text-[#64748b]" strokeWidth={1.75} aria-hidden="true" />
              </div>
              {loading ? (
                <Skeleton className="mt-3 h-8 w-20" />
              ) : (
                <div className="mt-2 font-[family-name:var(--font-heading)] text-[28px] font-bold tabular-nums tracking-tight text-[#0f172a]">
                  {stat.value}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Setup Checklist + Mailbox Health */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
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

          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : inboxes.length === 0 ? (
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
                const cap = Number(inbox.daily_cap || 30);
                const sent = Number(inbox.sent_today || 0);
                const pct = Math.min(100, cap > 0 ? Math.round((sent / cap) * 100) : 0);
                const isActive = inbox.status === 'active';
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
                        <Badge tone={isActive ? 'green' : 'amber'}>
                          {isActive ? 'Active' : 'Paused'}
                        </Badge>
                      </div>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#e2e8f0]">
                      <div
                        className={`h-full rounded-full ${isActive ? 'bg-[#155eef]' : 'bg-[#d97706]'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Recent Activity */}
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

        {loading ? (
          <div className="space-y-2.5">
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
          </div>
        ) : events.length === 0 ? (
          <EmptyState
            icon={Activity}
            title="No activity yet"
            description="When campaigns send emails or detect replies and bounces, events will appear here."
          />
        ) : (
          <ul className="divide-y divide-[#f1f5f9]">
            {events.map((ev) => {
              const badge = eventLabel(ev.event_type);
              return (
                <li key={ev.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-[13px]">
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
    </div>
  );
}
