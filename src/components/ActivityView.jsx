'use client';

import React, { useMemo, useState } from 'react';
import { Activity, RefreshCw } from 'lucide-react';
import useResource from '@/components/useResource';
import { queryKeys } from '@/lib/query-keys';
import { useUrlParam } from '@/lib/url-state';
import { useNewRowIds } from '@/lib/motion';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Tabs from '@/components/ui/Tabs';
import DataTable from '@/components/ui/DataTable';
import EmptyState from '@/components/ui/EmptyState';
import { ActivitySkeleton, useDelayedLoading } from '@/components/ui/Skeleton';
import RequestError from '@/components/RequestError';

const EVENT_TONES = {
  sent: { label: 'Sent', tone: 'blue' },
  replied: { label: 'Replied', tone: 'green' },
  ooo_replied: { label: 'Out of office', tone: 'neutral' },
  bounced: { label: 'Bounced', tone: 'rose' },
  soft_bounced: { label: 'Soft bounced', tone: 'amber' },
  unsubscribed: { label: 'Unsubscribed', tone: 'amber' },
  campaign_resumed: { label: 'Resumed', tone: 'blue' },
  failed: { label: 'Failed', tone: 'rose' },
};

export default function ActivityView() {
  const { data: events, loading, isFetching, error, refresh } = useResource('/api/activity', 'events', {
    queryKey: queryKeys.activity(),
  });
  const showSkeleton = useDelayedLoading(loading && events.length === 0, 150);
  const newEventIds = useNewRowIds(events, (ev) => ev.id, loading);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useUrlParam('event', 'ALL', {
    allowedValues: ['ALL', 'sent', 'replied', 'bounced', 'unsubscribed', 'failed'],
  });

  const counts = useMemo(() => {
    const map = { ALL: events.length };
    for (const ev of events) {
      map[ev.event_type] = (map[ev.event_type] || 0) + 1;
    }
    return map;
  }, [events]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((ev) => {
      if (filter !== 'ALL' && ev.event_type !== filter) return false;
      if (!q) return true;
      return (
        String(ev.lead_email || '').toLowerCase().includes(q) ||
        String(ev.lead_name || '').toLowerCase().includes(q) ||
        String(ev.campaign_name || '').toLowerCase().includes(q) ||
        String(ev.inbox_email || '').toLowerCase().includes(q) ||
        String(ev.note || '').toLowerCase().includes(q)
      );
    });
  }, [events, filter, search]);

  const tabItems = [
    { value: 'ALL', label: 'All', count: counts.ALL || 0 },
    { value: 'sent', label: 'Sent', count: counts.sent || 0 },
    { value: 'replied', label: 'Replied', count: counts.replied || 0 },
    { value: 'bounced', label: 'Bounced', count: counts.bounced || 0 },
    { value: 'unsubscribed', label: 'Unsubscribed', count: counts.unsubscribed || 0 },
    { value: 'failed', label: 'Failed', count: counts.failed || 0 },
  ];

  const columns = [
    {
      key: 'event',
      header: 'Event',
      render: (ev) => {
        const info = EVENT_TONES[ev.event_type] || { label: ev.event_type, tone: 'neutral' };
        return <Badge tone={info.tone}>{info.label}</Badge>;
      },
    },
    {
      key: 'lead',
      header: 'Recipient',
      render: (ev) => (
        <div className="min-w-0">
          <div className="font-semibold text-[#0f172a]">{ev.lead_email || '—'}</div>
          {ev.lead_name ? <div className="text-[12px] text-[#475569]">{ev.lead_name}</div> : null}
        </div>
      ),
    },
    {
      key: 'campaign',
      header: 'Campaign',
      render: (ev) => (
        <div>
          <div className="font-medium text-[#0f172a]">{ev.campaign_name || '—'}</div>
          {ev.step_number ? <div className="text-[12px] text-[#475569]">Step {ev.step_number}</div> : null}
        </div>
      ),
    },
    {
      key: 'inbox',
      header: 'Sender inbox',
      render: (ev) => <span className="text-[13px] text-[#334155]">{ev.inbox_email || '—'}</span>,
    },
    {
      key: 'details',
      header: 'Details',
      render: (ev) => (
        <span className="block max-w-[260px] truncate text-[13px] text-[#475569]" title={ev.note || ''}>
          {ev.note || '—'}
        </span>
      ),
    },
    {
      key: 'time',
      header: 'Time',
      align: 'right',
      render: (ev) => (
        <span className="text-[12px] text-[#475569] whitespace-nowrap">
          {ev.created_at ? new Date(ev.created_at).toLocaleString() : '—'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6 min-w-0">
      <PageHeader
        title="Activity"
        description="Chronological log of the latest 200 sends, replies, bounces, and unsubscribes."
        primaryAction={
          <Button variant="secondary" onClick={refresh} loading={isFetching}>
            <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            Refresh
          </Button>
        }
      />

      <RequestError error={error} onRetry={refresh} />

      {loading && events.length === 0 ? (
        showSkeleton ? <ActivitySkeleton rows={6} /> : <div className="min-h-[280px]" aria-busy="true" />
      ) : (
        <div className="of-content-reveal">
        <DataTable
          rows={filtered}
          columns={columns}
          newRowIds={newEventIds}
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search email, campaign, or note…"
          toolbarExtra={
            <Tabs items={tabItems} value={filter} onChange={setFilter} ariaLabel="Filter activity by event type" />
          }
          renderMobileCard={(ev) => {
            const info = EVENT_TONES[ev.event_type] || { label: ev.event_type, tone: 'neutral' };
            return (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Badge tone={info.tone}>{info.label}</Badge>
                  <span className="text-[12px] text-[#64748b] tabular-nums">
                    {ev.created_at ? new Date(ev.created_at).toLocaleString() : ''}
                  </span>
                </div>
                <div className="text-[14px] font-semibold text-[#0f172a] break-all">
                  {ev.lead_email || 'Unknown recipient'}
                </div>
                <div className="text-[13px] text-[#475569]">
                  {ev.campaign_name || 'No campaign'}
                  {ev.step_number ? ` · Step ${ev.step_number}` : ''}
                </div>
                {ev.note ? <p className="text-[12px] text-[#64748b]">{ev.note}</p> : null}
              </div>
            );
          }}
          emptyState={
            <EmptyState
              bare
              icon={Activity}
              title={events.length === 0 ? 'No activity yet' : 'No matching activity'}
              description={
                events.length === 0
                  ? 'Activity will appear here once campaigns begin sending or polling inboxes.'
                  : 'Try clearing your search or switching event filters.'
              }
            />
          }
        />
        </div>
      )}
    </div>
  );
}
