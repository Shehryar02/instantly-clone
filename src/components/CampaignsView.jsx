'use client';
import { useConfirm } from './ConfirmationProvider';
import { errorText, fetchWithTimeout as fetch } from '@/lib/api/client';
import useResource, { useAction, dataChanged } from './useResource';
import RequestError from './RequestError';

import React, { useState, useMemo } from 'react';
import {
  Plus,
  Play,
  Pause,
  Send,
  BarChart3,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import CampaignWizardModal from './CampaignWizardModal';
import CampaignAnalyticsModal from './CampaignAnalyticsModal';

function statusStyle(status) {
  switch (status) {
    case 'running':
      return 'bg-emerald-500/10 text-emerald-600 border-emerald-500/25';
    case 'scheduled':
      return 'bg-blue-500/10 text-blue-600 border-blue-500/25';
    case 'paused':
      return 'bg-orange-100 text-orange-600 border-transparent';
    case 'completed':
      return 'bg-[#d0d5dd]/15 text-[#475467] border-[#d0d5dd]/40';
    default:
      return 'bg-blue-100 text-blue-700 border-transparent';
  }
}

export default function CampaignsView({ onNotify, workerStale = false }) {
  const confirm = useConfirm();
  const [range, setRange] = useState('all');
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
  const { data: campaigns, loading, error, refresh: loadCampaigns } = useResource(campaignUrl, 'campaigns');
  const { pending, run } = useAction(onNotify);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const [wizardOpen, setWizardOpen] = useState(false);
  const [editingCampaignId, setEditingCampaignId] = useState(null);
  const [analyticsCampaignId, setAnalyticsCampaignId] = useState(null);

  const handleLifecycleAction = async (id, action) => {
    const name = campaigns.find((campaign) => campaign.id === id)?.name || 'this campaign';
    if (!await confirm({ title: `${action.charAt(0).toUpperCase() + action.slice(1)} campaign?`, description: action === 'stop' ? `Stop "${name}" permanently? Pending leads will not be emailed and this cannot be resumed.` : action === 'pause' ? `Pause "${name}"? Future emails will stop until you resume it.` : `This will ${action} "${name}". Emails may be sent automatically during its sending window.`, confirmLabel: `${action.charAt(0).toUpperCase() + action.slice(1)} campaign` })) return;
    return run('handleLifecycleAction', async () => {
    try {
      const res = await fetch(`/api/campaigns/${id}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(errorText(data, `Failed to ${action} campaign`));
      onNotify?.('ok', ({ launch: 'Campaign launched.', pause: 'Campaign paused.', resume: 'Campaign resumed.', stop: 'Campaign stopped.' })[action]);
      dataChanged();
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : `Unable to ${action} campaign`);
    }
    });
  };

  const handleDeleteCampaign = async (camp) => {
    if (!await confirm({ title: 'Delete campaign?', description: `Delete "${camp.name}" and its sequence and lead progress? This cannot be undone.`, confirmLabel: 'Delete campaign', danger: true })) return;
    return run('handleDeleteCampaign', async () => {
    try {
      const res = await fetch(`/api/campaigns/${camp.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(errorText(data, 'Failed to delete campaign'));
      onNotify?.('ok', `Deleted campaign "${camp.name}".`);
      dataChanged();
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Unable to delete campaign');
    }
    });
  };

  const openCreateWizard = () => {
    setEditingCampaignId(null);
    setWizardOpen(true);
  };

  const openEditWizard = (id) => {
    setEditingCampaignId(id);
    setWizardOpen(true);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return campaigns.filter((c) => {
      const matchesQ = !q || String(c.name || '').toLowerCase().includes(q);
      const matchesStatus = statusFilter === 'ALL' || c.status === statusFilter;
      return matchesQ && matchesStatus;
    });
  }, [campaigns, search, statusFilter]);

  const statusCounts = useMemo(() => {
    const counts = { ALL: campaigns.length };
    for (const campaign of campaigns) counts[campaign.status] = (counts[campaign.status] || 0) + 1;
    return counts;
  }, [campaigns]);

  const statuses = [
    ['ALL', 'All'],
    ['running', 'Running'],
    ['scheduled', 'Scheduled'],
    ['paused', 'Paused'],
    ['stopped', 'Stopped'],
    ['draft', 'Draft'],
    ['completed', 'Completed'],
  ];
  const ranges = [
    ['all', 'All time'],
    ['7d', '7 days'],
    ['30d', '30 days'],
    ['custom', 'Custom'],
  ];

  return (
    <div aria-busy={loading || Boolean(pending)} className="campaigns-view space-y-5">
      <RequestError error={error} onRetry={loadCampaigns} />
      {workerStale && (
        <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Mail will not go out until the worker is running. Start it with npm run worker, or use npm run dev:stack so the scheduler stays on.
        </div>
      )}
      {pending && <p role="status" className="text-xs text-blue-700">Saving changes…</p>}
      {/* Header */}
      <div className="view-heading flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#182230]">Campaigns</h2>
          <p className="text-xs text-[#667085] mt-0.5">
            Create outbound campaigns with target leads, follow-up sequences, and sending schedules.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            disabled={loading || Boolean(pending)}
            onClick={loadCampaigns}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#eaecf0] bg-[#ffffff] px-3 py-2 text-xs font-medium text-[#475467] hover:bg-[#eaecf0] transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={openCreateWizard}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition"
          >
            <Plus className="h-3.5 w-3.5" />
            New Campaign
          </button>
        </div>
      </div>

      {/* Campaign List Card */}
      <div className="data-panel overflow-hidden">
        {/* Filter Toolbar */}
        <div className="campaign-toolbar flex flex-col gap-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div className="campaign-search relative w-full lg:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#98a2b3]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search campaigns..."
                className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-[#eaecf0] bg-[#f9fafb] text-xs text-[#182230] placeholder:text-[#98a2b3] focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-col items-start gap-2 lg:items-end">
              <div className="filter-tabs range-tabs flex flex-wrap items-center" role="group" aria-label="Stats range">
                {ranges.map(([item, label]) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => {
                      setRange(item);
                      if (item === '7d' || item === '30d') {
                        const days = item === '7d' ? 7 : 30;
                        setFromIso(new Date(Date.now() - days * 86_400_000).toISOString());
                      } else setFromIso('');
                    }}
                    className={range === item ? 'bg-blue-600' : ''}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {range === 'custom' ? (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#667085]">
                  <label className="inline-flex items-center gap-1.5">
                    From
                    <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="rounded-md border border-[#eaecf0] bg-white px-2 py-1 text-[#344054]" />
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    To
                    <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="rounded-md border border-[#eaecf0] bg-white px-2 py-1 text-[#344054]" />
                  </label>
                </div>
              ) : null}
            </div>
          </div>

          <div className="filter-tabs flex flex-wrap items-center" role="tablist" aria-label="Campaign status">
            {statuses.map(([st, label]) => (
              <button
                key={st}
                type="button"
                role="tab"
                aria-selected={statusFilter === st}
                onClick={() => setStatusFilter(st)}
                className={statusFilter === st ? 'bg-blue-600' : ''}
              >
                {label}
                <span className="count">{statusCounts[st] || 0}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#eaecf0]/80 bg-[#f2f4f7]/50 text-[#667085] uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 font-medium">Campaign</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Sent</th>
                <th className="py-3 px-4 font-medium text-right">Replied</th>
                <th className="py-3 px-4 font-medium text-right">Bounced</th>
                <th className="py-3 px-4 font-medium text-right">Remaining</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eaecf0]/60">
              {loading && campaigns.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-[#98a2b3]">
                    Loading campaigns...
                  </td>
                </tr>
              ) : error && filtered.length === 0 ? (<tr><td colSpan={7} className="p-8 text-center text-[#667085]">Unable to load data. Use Retry above.</td></tr>) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-14 text-center">
                    <div className="mx-auto max-w-sm space-y-2">
                      <Send className="h-8 w-8 text-[#98a2b3] mx-auto" />
                      <p className="text-sm font-medium text-[#344054]">
                        {campaigns.length === 0 ? 'No campaigns yet' : 'No matching campaigns'}
                      </p>
                      <p className="text-xs text-[#98a2b3]">
                        {campaigns.length === 0
                          ? 'Click New Campaign to select leads, write your sequence, and configure your schedule.'
                          : 'Try adjusting your search or status filter.'}
                      </p>
                      {campaigns.length === 0 && (
                        <button
                          onClick={openCreateWizard}
                          className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          New Campaign
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((camp) => {
                  const a = camp.analytics || {};
                  return (
                    <tr key={camp.id} className="hover:bg-[#f2f4f7]/40">
                      <td className="py-3.5 px-4">
                        <button
                          disabled={Boolean(pending) || ['running', 'scheduled'].includes(camp.status)}
                          title={['running', 'scheduled'].includes(camp.status) ? 'Pause this campaign before editing' : 'Edit campaign'}
                          onClick={() => openEditWizard(camp.id)}
                          className="font-medium text-[#182230] hover:text-blue-600 text-left transition"
                        >
                          {camp.name}
                        </button>
                        <div className="text-[11px] text-[#98a2b3] mt-0.5">
                          {camp.timezone} · {camp.window_start}–{camp.window_end} ·{' '}
                          {a.total_leads ?? 0} leads
                        </div>
                        {camp.pause_reason && (
                          <div className="mt-1 text-[11px] text-amber-600">{camp.pause_reason}</div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`status-badge inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-medium capitalize ${statusStyle(
                            camp.status
                          )}`}
                        >
                          {camp.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-[#344054]">
                        {a.sent ?? 0}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-emerald-600">
                        {a.replied ?? 0}{' '}
                        <span className="text-[#98a2b3]">({a.reply_rate_pct ?? 0}%)</span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-rose-600">
                        {a.bounced ?? 0}{' '}
                        <span className="text-[#98a2b3]">({a.bounce_rate_pct ?? 0}%)</span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-[#475467]">
                        {a.leads_remaining ?? 0}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="row-actions inline-flex items-center gap-1.5">
                          {['running', 'scheduled'].includes(camp.status) ? (
                            <button
                              disabled={Boolean(pending) || loading}
                              onClick={() => handleLifecycleAction(camp.id, 'pause')}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#eaecf0] bg-[#f2f4f7] px-2.5 py-1 text-[11px] text-amber-700 hover:bg-[#eaecf0]"
                            >
                              <Pause className="h-3 w-3" /> Pause
                            </button>
                          ) : camp.status === 'paused' ? (
                            <button
                              disabled={Boolean(pending) || loading}
                              onClick={() => handleLifecycleAction(camp.id, 'resume')}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#eaecf0] bg-blue-600 px-2.5 py-1 text-[11px] text-white hover:bg-[#eaecf0]"
                            >
                              <Play className="h-3 w-3" /> Resume
                            </button>
                          ) : camp.status === 'draft' ? (
                            <button
                              disabled={Boolean(pending) || loading}
                              onClick={() => handleLifecycleAction(camp.id, 'launch')}
                              className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-500"
                            >
                              <Play className="h-3 w-3" /> Launch
                            </button>
                          ) : null}
                          {['running', 'scheduled', 'paused'].includes(camp.status) ? (
                            <button
                              disabled={Boolean(pending) || loading}
                              onClick={() => handleLifecycleAction(camp.id, 'stop')}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] text-rose-700"
                            >
                              Stop
                            </button>
                          ) : null}

                          <button
                            onClick={() => setAnalyticsCampaignId(camp.id)}
                            title="View analytics & lead progress"
                            className="inline-flex items-center gap-1 rounded-lg border border-[#eaecf0] bg-[#f2f4f7] px-2.5 py-1 text-[11px] text-[#475467] hover:bg-[#eaecf0]"
                          >
                            <BarChart3 className="h-3 w-3" /> Stats
                          </button>

                          <button
                            disabled={Boolean(pending) || ['running', 'scheduled'].includes(camp.status)}
                          title={['running', 'scheduled'].includes(camp.status) ? 'Pause this campaign before editing' : 'Edit campaign'}
                          onClick={() => openEditWizard(camp.id)}

                            className="inline-flex items-center gap-1 rounded-lg border border-[#eaecf0] bg-[#f2f4f7] px-2.5 py-1 text-[11px] text-[#344054] hover:bg-[#eaecf0]"
                          >
                            <Pencil className="h-3 w-3" /> Edit
                          </button>

                          <button
                            disabled={Boolean(pending) || loading}
                            onClick={() => handleDeleteCampaign(camp)}
                            title="Delete campaign"
                            className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition border-[#eaecf0] bg-[#f2f4f7] text-[#667085] hover:text-rose-600 hover:border-rose-900/50"
                          >
                            <Trash2 className="h-3 w-3" />

                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4-Step Guided Campaign Creation / Editing Modal */}
      {wizardOpen && <CampaignWizardModal
        isOpen={wizardOpen}
        onClose={() => setWizardOpen(false)}
        editingCampaignId={editingCampaignId}
        onCompleted={dataChanged}
        onNotify={onNotify}
      />}

      {/* Analytics & Lead Progress Modal */}
      {analyticsCampaignId && <CampaignAnalyticsModal
        isOpen={Boolean(analyticsCampaignId)}
        campaignId={analyticsCampaignId}
        onClose={() => setAnalyticsCampaignId(null)}
      />}
    </div>
  );
}
