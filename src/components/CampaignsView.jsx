'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Eye,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Send,
  Square,
  Trash2,
} from 'lucide-react';
import { useConfirm } from '@/components/ConfirmationProvider';
import { errorText, fetchWithTimeout as fetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';
import { useUrlParam } from '@/lib/url-state';
import { useNewRowIds } from '@/lib/motion';
import useResource, { dataChanged, useAction } from '@/components/useResource';
import RequestError from '@/components/RequestError';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Tabs from '@/components/ui/Tabs';
import DataTable from '@/components/ui/DataTable';
import EmptyState from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/FormControls';
import { CampaignsSkeleton, useDelayedLoading } from '@/components/ui/Skeleton';
import { runWithToast } from '@/components/ui/Toast';
import CampaignWizardModal from './CampaignWizardModal';
import CampaignAnalyticsModal from './CampaignAnalyticsModal';
import CampaignPreviewModal from './CampaignPreviewModal';

function statusBadge(status) {
  switch (status) {
    case 'running':
      return { label: 'Running', tone: 'green' };
    case 'scheduled':
      return { label: 'Scheduled', tone: 'amber' };
    case 'paused':
      return { label: 'Paused', tone: 'neutral' };
    case 'stopped':
      return { label: 'Stopped', tone: 'rose' };
    case 'completed':
      return { label: 'Completed', tone: 'blue' };
    default:
      return { label: 'Draft', tone: 'neutral' };
  }
}

export default function CampaignsView({
  onNotify,
  workerStale = false,
  outboundSendingEnabled = true,
  openCreateSignal = 0,
}) {
  const confirm = useConfirm();
  const [range, setRange] = useUrlParam('range', 'all', { allowedValues: ['all', '7d', '30d', 'custom'] });
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [fromIso, setFromIso] = useState('');

  const campaignUrl = useMemo(() => {
    const params = new URLSearchParams();
    if ((range === '7d' || range === '30d') && fromIso) params.set('from', fromIso);
    else if (range === 'custom') {
      if (fromDate) params.set('from', new Date(`${fromDate}T00:00:00`).toISOString());
      if (toDate) params.set('to', new Date(`${toDate}T23:59:59`).toISOString());
    }
    const query = params.toString();
    return query ? `/api/campaigns?${query}` : '/api/campaigns';
  }, [range, fromDate, toDate, fromIso]);

  const queryClient = useQueryClient();
  const campaignQueryKey = useMemo(() => queryKeys.campaigns(campaignUrl), [campaignUrl]);
  const { data: campaigns, loading, isFetching, error, refresh: loadCampaigns } = useResource(campaignUrl, 'campaigns', {
    queryKey: campaignQueryKey,
    refetchInterval: 30_000,
  });
  const showSkeleton = useDelayedLoading(loading && campaigns.length === 0, 150);
  const newCampaignIds = useNewRowIds(campaigns, (c) => c.id, loading);
  const { pending, run } = useAction(onNotify);

  const lifecycleMutation = useMutation({
    mutationFn: async ({ id, action }) => {
      const res = await fetch(`/api/campaigns/${id}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(errorText(data, `Failed to ${action} campaign.`));
      return data;
    },
    onMutate: async ({ id, action }) => {
      // Optimistic updates only for safe reversible actions (pause, resume)
      if (action !== 'pause' && action !== 'resume') return {};
      await queryClient.cancelQueries({ queryKey: campaignQueryKey });
      const previous = queryClient.getQueryData(campaignQueryKey);
      const nextStatus = action === 'pause' ? 'paused' : 'running';
      queryClient.setQueryData(campaignQueryKey, (old) =>
        Array.isArray(old) ? old.map((c) => (c.id === id ? { ...c, status: nextStatus } : c)) : old
      );
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) {
        queryClient.setQueryData(campaignQueryKey, ctx.previous);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['campaigns'] });
      queryClient.invalidateQueries({ queryKey: ['overview'] });
      dataChanged();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (camp) => {
      const res = await fetch(`/api/campaigns/${camp.id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(errorText(data, 'Failed to delete campaign.'));
      return data;
    },
    onMutate: async (camp) => {
      await queryClient.cancelQueries({ queryKey: campaignQueryKey });
      const previous = queryClient.getQueryData(campaignQueryKey);
      queryClient.setQueryData(campaignQueryKey, (old) =>
        Array.isArray(old) ? old.filter((c) => c.id !== camp.id) : old
      );
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) {
        queryClient.setQueryData(campaignQueryKey, ctx.previous);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['campaigns'] });
      queryClient.invalidateQueries({ queryKey: ['overview'] });
      dataChanged();
    },
  });
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useUrlParam('status', 'ALL', {
    allowedValues: ['ALL', 'running', 'scheduled', 'paused', 'stopped', 'draft', 'completed'],
  });
  const [wizardOpen, setWizardOpen] = useState(false);
  const [editingCampaignId, setEditingCampaignId] = useState(null);
  const [analyticsCampaignId, setAnalyticsCampaignId] = useState(null);
  const [previewCampaign, setPreviewCampaign] = useState(null);

  useEffect(() => {
    if (openCreateSignal > 0) {
      Promise.resolve().then(() => {
        setEditingCampaignId(null);
        setWizardOpen(true);
      });
    }
  }, [openCreateSignal]);

  const handleLifecycleAction = async (id, action) => {
    const name = campaigns.find((c) => c.id === id)?.name || 'this campaign';
    const approved = await confirm({
      title: `${action.charAt(0).toUpperCase() + action.slice(1)} campaign?`,
      description:
        action === 'stop'
          ? `Stop "${name}" permanently? Pending leads will not be emailed and this cannot be resumed.`
          : action === 'pause'
            ? `Pause "${name}"? Future emails will stop until you resume it.`
            : `This will ${action} "${name}". Emails may be sent automatically during its sending window.`,
      confirmLabel: `${action.charAt(0).toUpperCase() + action.slice(1)} campaign`,
      danger: action === 'stop',
    });
    if (!approved) return;

    return run(`lifecycle:${id}:${action}`, async () => {
      await runWithToast(
        `${action.charAt(0).toUpperCase() + action.slice(1)}ing campaign…`,
        () => lifecycleMutation.mutateAsync({ id, action }),
        ({
          launch: outboundSendingEnabled
            ? 'Campaign launched.'
            : 'Campaign set to running (safe mode: outbound sending is disabled on the server).',
          pause: 'Campaign paused.',
          resume: 'Campaign resumed.',
          stop: 'Campaign stopped.',
        })[action]
      );
    });
  };

  const handleDeleteCampaign = async (camp) => {
    const approved = await confirm({
      title: 'Delete campaign?',
      description: `Delete "${camp.name}" and its sequence and lead progress permanently. This cannot be undone.`,
      confirmLabel: 'Delete campaign',
      danger: true,
      requireConfirmText: camp.name,
    });
    if (!approved) return;

    return run(`delete:${camp.id}`, async () => {
      await runWithToast(
        'Deleting campaign…',
        () => deleteMutation.mutateAsync(camp),
        `Deleted "${camp.name}".`
      );
    });
  };

  const statusCounts = useMemo(() => {
    const counts = { ALL: campaigns.length };
    for (const c of campaigns) counts[c.status] = (counts[c.status] || 0) + 1;
    return counts;
  }, [campaigns]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return campaigns.filter((c) => {
      const matchesQ = !q || String(c.name || '').toLowerCase().includes(q);
      const matchesStatus = statusFilter === 'ALL' || c.status === statusFilter;
      return matchesQ && matchesStatus;
    });
  }, [campaigns, search, statusFilter]);

  const statusTabs = [
    { value: 'ALL', label: 'All', count: statusCounts.ALL || 0 },
    { value: 'running', label: 'Running', count: statusCounts.running || 0 },
    { value: 'scheduled', label: 'Scheduled', count: statusCounts.scheduled || 0 },
    { value: 'paused', label: 'Paused', count: statusCounts.paused || 0 },
    { value: 'stopped', label: 'Stopped', count: statusCounts.stopped || 0 },
    { value: 'draft', label: 'Draft', count: statusCounts.draft || 0 },
    { value: 'completed', label: 'Completed', count: statusCounts.completed || 0 },
  ];

  const rangeTabs = [
    { value: 'all', label: 'All time' },
    { value: '7d', label: '7 days' },
    { value: '30d', label: '30 days' },
    { value: 'custom', label: 'Custom' },
  ];

  const renderActions = (camp) => {
    const isBusy = Boolean(pending);
    return (
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        {camp.status === 'draft' ? (
          <Button size="sm" variant="primary" disabled={isBusy} onClick={() => handleLifecycleAction(camp.id, 'launch')}>
            <Play className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Launch
          </Button>
        ) : camp.status === 'running' || camp.status === 'scheduled' ? (
          <Button size="sm" variant="secondary" disabled={isBusy} onClick={() => handleLifecycleAction(camp.id, 'pause')}>
            <Pause className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Pause
          </Button>
        ) : camp.status === 'paused' ? (
          <Button size="sm" variant="primary" disabled={isBusy} onClick={() => handleLifecycleAction(camp.id, 'resume')}>
            <Play className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Resume
          </Button>
        ) : null}

        {['running', 'scheduled', 'paused'].includes(camp.status) ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={isBusy}
            onClick={() => handleLifecycleAction(camp.id, 'stop')}
            title="Stop permanently"
            aria-label={`Stop ${camp.name}`}
          >
            <Square className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          </Button>
        ) : null}

        <Button
          size="sm"
          variant="secondary"
          disabled={isBusy}
          onClick={() => setPreviewCampaign(camp)}
          title="Preview and test send"
          aria-label={`Preview ${camp.name}`}
        >
          <Eye className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          Preview
        </Button>

        <Button
          size="sm"
          variant="secondary"
          disabled={isBusy}
          onClick={() => setAnalyticsCampaignId(camp.id)}
        >
          <BarChart3 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          Stats
        </Button>

        <Button
          size="sm"
          variant="ghost"
          disabled={isBusy}
          onClick={() => {
            setEditingCampaignId(camp.id);
            setWizardOpen(true);
          }}
          aria-label={`Edit ${camp.name}`}
          title="Edit campaign"
        >
          <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        </Button>

        <Button
          size="sm"
          variant="ghost"
          disabled={isBusy}
          onClick={() => handleDeleteCampaign(camp)}
          aria-label={`Delete ${camp.name}`}
          title="Delete campaign"
          className="hover:!text-[#be123c] hover:!bg-[#fff1f2]"
        >
          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        </Button>
      </div>
    );
  };

  const columns = [
    {
      key: 'campaign',
      header: 'Campaign',
      render: (camp) => (
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => setAnalyticsCampaignId(camp.id)}
            className="text-left font-semibold text-[#0f172a] hover:text-[#155eef] transition-colors"
          >
            {camp.name}
          </button>
          <div className={`mt-0.5 text-[12px] ${camp.pause_reason ? 'text-[#b45309]' : 'text-[#475569]'}`}>
            {camp.pause_reason
              ? camp.pause_reason
              : `${camp.step_count || 1} step${(camp.step_count || 1) === 1 ? '' : 's'} · ${camp.timezone || 'UTC'}`}
            {Number(camp.analytics?.paused || 0) > 0 ? (
              <span className="ml-1.5 font-medium text-[#b45309]">
                · {camp.analytics.paused} paused lead{Number(camp.analytics.paused) === 1 ? '' : 's'}
              </span>
            ) : null}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (camp) => {
        const badge = statusBadge(camp.status);
        return <Badge tone={badge.tone}>{badge.label}</Badge>;
      },
    },
    {
      key: 'sent',
      header: 'Sent',
      align: 'right',
      render: (camp) => <span className="font-semibold text-[#0f172a]">{camp.analytics?.sent || 0}</span>,
    },
    {
      key: 'replied',
      header: 'Replies',
      align: 'right',
      render: (camp) => (
        <span>
          <span className="font-semibold text-[#0f172a]">{camp.analytics?.replied || 0}</span>
          <span className="ml-1 text-[12px] text-[#64748b]">({camp.analytics?.reply_rate_pct || 0}%)</span>
        </span>
      ),
    },
    {
      key: 'progress',
      header: 'Progress',
      align: 'right',
      render: (camp) => {
        const total = Number(camp.analytics?.total_leads || 0);
        const remaining = Number(camp.analytics?.leads_remaining || 0);
        const done = Math.max(0, total - remaining);
        return (
          <span className="text-[13px] text-[#334155]">
            {done} / {total}
          </span>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (camp) => renderActions(camp),
    },
  ];

  return (
    <div className="space-y-6 min-w-0">
      <PageHeader
        title="Campaigns"
        description="Create multi-step cold email sequences, monitor replies, and control sending schedules."
        secondaryActions={
          <Button variant="secondary" onClick={loadCampaigns} loading={isFetching}>
            <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            Refresh
          </Button>
        }
        primaryAction={
          <Button
            variant="primary"
            onClick={() => {
              setEditingCampaignId(null);
              setWizardOpen(true);
            }}
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            New Campaign
          </Button>
        }
      />

      <RequestError error={error} onRetry={loadCampaigns} />

      {workerStale ? (
        <div
          role="status"
          className="rounded-[12px] border border-[#fde68a] bg-[#fffbeb] px-4 py-3 text-[13px] text-[#92400e]"
        >
          Background worker is not reporting a recent heartbeat. Emails will not send until the worker service is running.
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs items={statusTabs} value={statusFilter} onChange={setStatusFilter} ariaLabel="Filter by status" />
        <div className="flex flex-wrap items-center gap-2">
          <Tabs
            items={rangeTabs}
            value={range}
            onChange={(item) => {
              setRange(item);
              if (item === '7d' || item === '30d') {
                const days = item === '7d' ? 7 : 30;
                setFromIso(new Date(Date.now() - days * 86_400_000).toISOString());
              } else {
                setFromIso('');
              }
            }}
            ariaLabel="Stats date range"
          />
          {range === 'custom' ? (
            <div className="flex flex-wrap items-center gap-2 text-[13px] text-[#334155]">
              <Input
                type="date"
                aria-label="From date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="!w-auto"
              />
              <Input
                type="date"
                aria-label="To date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="!w-auto"
              />
            </div>
          ) : null}
        </div>
      </div>

      {loading && campaigns.length === 0 ? (
        showSkeleton ? <CampaignsSkeleton /> : <div className="min-h-[280px]" aria-busy="true" />
      ) : (
        <div className="of-content-reveal">
        <DataTable
          rows={filtered}
          columns={columns}
          newRowIds={newCampaignIds}
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search campaigns…"
          renderMobileCard={(camp) => {
            const badge = statusBadge(camp.status);
            const total = Number(camp.analytics?.total_leads || 0);
            const remaining = Number(camp.analytics?.leads_remaining || 0);
            const done = Math.max(0, total - remaining);
            return (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => setAnalyticsCampaignId(camp.id)}
                      className="text-left text-[15px] font-semibold text-[#0f172a]"
                    >
                      {camp.name}
                    </button>
                    <div className="mt-0.5 text-[12px] text-[#475569]">
                      {camp.pause_reason || `${camp.step_count || 1} steps · ${camp.timezone || 'UTC'}`}
                    </div>
                  </div>
                  <Badge tone={badge.tone}>{badge.label}</Badge>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-[8px] bg-[#f8fafc] p-2.5 text-center">
                  <div>
                    <div className="text-[11px] text-[#64748b]">Sent</div>
                    <div className="text-[14px] font-semibold tabular-nums text-[#0f172a]">
                      {camp.analytics?.sent || 0}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#64748b]">Replies</div>
                    <div className="text-[14px] font-semibold tabular-nums text-[#0f172a]">
                      {camp.analytics?.replied || 0}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#64748b]">Progress</div>
                    <div className="text-[14px] font-semibold tabular-nums text-[#0f172a]">
                      {done}/{total}
                    </div>
                  </div>
                </div>

                {renderActions(camp)}
              </div>
            );
          }}
          emptyState={
            <EmptyState
              bare
              icon={Send}
              title={campaigns.length === 0 ? 'No campaigns yet' : 'No matching campaigns'}
              description={
                campaigns.length === 0
                  ? 'Create your first campaign to enroll leads, write follow-ups, and set a sending schedule.'
                  : 'Try clearing your search or selecting another status filter.'
              }
              action={
                campaigns.length === 0 ? (
                  <Button
                    variant="primary"
                    onClick={() => {
                      setEditingCampaignId(null);
                      setWizardOpen(true);
                    }}
                  >
                    <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    New Campaign
                  </Button>
                ) : null
              }
            />
          }
        />
        </div>
      )}

      <CampaignWizardModal
        isOpen={wizardOpen}
        editingCampaignId={editingCampaignId}
        outboundSendingEnabled={outboundSendingEnabled}
        onClose={() => setWizardOpen(false)}
        onCompleted={() => {
          setWizardOpen(false);
          dataChanged();
        }}
        onNotify={onNotify}
      />

      <CampaignAnalyticsModal
        isOpen={Boolean(analyticsCampaignId)}
        campaignId={analyticsCampaignId}
        onClose={() => setAnalyticsCampaignId(null)}
      />

      <CampaignPreviewModal
        isOpen={Boolean(previewCampaign)}
        campaign={previewCampaign}
        onClose={() => setPreviewCampaign(null)}
      />
    </div>
  );
}
