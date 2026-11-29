'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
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
      return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25';
    case 'scheduled':
      return 'bg-blue-500/10 text-blue-400 border-blue-500/25';
    case 'paused':
      return 'bg-amber-500/10 text-amber-400 border-amber-500/25';
    case 'completed':
      return 'bg-zinc-500/15 text-zinc-300 border-zinc-600/40';
    default:
      return 'bg-zinc-800 text-zinc-400 border-zinc-700';
  }
}

export default function CampaignsView({ onNotify }) {
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const [wizardOpen, setWizardOpen] = useState(false);
  const [editingCampaignId, setEditingCampaignId] = useState(null);
  const [analyticsCampaignId, setAnalyticsCampaignId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const loadCampaigns = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/campaigns');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load campaigns');
      setCampaigns(data.campaigns || []);
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Unable to load campaigns');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadCampaigns();
  }, [loadCampaigns]);

  const handleLifecycleAction = async (id, action) => {
    try {
      const res = await fetch(`/api/campaigns/${id}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed to ${action} campaign`);
      onNotify?.('ok', `Campaign ${action}ed.`);
      loadCampaigns();
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : `Unable to ${action} campaign`);
    }
  };

  const handleDeleteCampaign = async (camp) => {
    if (confirmDeleteId !== camp.id) {
      setConfirmDeleteId(camp.id);
      setTimeout(() => setConfirmDeleteId((curr) => (curr === camp.id ? null : curr)), 3000);
      return;
    }
    try {
      const res = await fetch(`/api/campaigns/${camp.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete campaign');
      setConfirmDeleteId(null);
      onNotify?.('ok', `Deleted campaign "${camp.name}".`);
      loadCampaigns();
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Unable to delete campaign');
    }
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

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-zinc-100">Campaigns</h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Create outbound campaigns with target leads, follow-up sequences, and sending schedules.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={loadCampaigns}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111318] px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={openCreateWizard}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-white transition"
          >
            <Plus className="h-3.5 w-3.5" />
            New Campaign
          </button>
        </div>
      </div>

      {/* Campaign List Card */}
      <div className="rounded-xl border border-zinc-800/80 bg-[#111318] overflow-hidden">
        {/* Filter Toolbar */}
        <div className="p-3.5 border-b border-zinc-800/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search campaigns..."
              className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-zinc-800 bg-[#0b0c0f] text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#0b0c0f] p-0.5 overflow-x-auto">
            {['ALL', 'running', 'paused', 'draft', 'completed'].map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium capitalize transition ${
                  statusFilter === st
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {st === 'ALL' ? `All (${campaigns.length})` : st}
              </button>
            ))}
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800/80 bg-zinc-900/50 text-zinc-400 uppercase tracking-wider text-[11px]">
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
            <tbody className="divide-y divide-zinc-800/60">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-zinc-500">
                    Loading campaigns...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-14 text-center">
                    <div className="mx-auto max-w-sm space-y-2">
                      <Send className="h-8 w-8 text-zinc-600 mx-auto" />
                      <p className="text-sm font-medium text-zinc-200">
                        {campaigns.length === 0 ? 'No campaigns yet' : 'No matching campaigns'}
                      </p>
                      <p className="text-xs text-zinc-500">
                        {campaigns.length === 0
                          ? 'Click New Campaign to select leads, write your sequence, and configure your schedule.'
                          : 'Try adjusting your search or status filter.'}
                      </p>
                      {campaigns.length === 0 && (
                        <button
                          onClick={openCreateWizard}
                          className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-white transition"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          New Campaign
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((camp, idx) => {
                  const a = camp.analytics || {};
                  return (
                    <tr key={`${camp.id}-${idx}`} className="hover:bg-zinc-900/40">
                      <td className="py-3.5 px-4">
                        <button
                          onClick={() => openEditWizard(camp.id)}
                          className="font-medium text-zinc-100 hover:text-blue-400 text-left transition"
                        >
                          {camp.name}
                        </button>
                        <div className="text-[11px] text-zinc-500 mt-0.5">
                          {camp.timezone} · {camp.window_start}–{camp.window_end} ·{' '}
                          {a.total_leads ?? 0} leads
                        </div>
                        {camp.pause_reason && (
                          <div className="mt-1 text-[11px] text-amber-400">{camp.pause_reason}</div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-medium capitalize ${statusStyle(
                            camp.status
                          )}`}
                        >
                          {camp.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-zinc-200">
                        {a.sent ?? 0}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-emerald-400">
                        {a.replied ?? 0}{' '}
                        <span className="text-zinc-500">({a.reply_rate_pct ?? 0}%)</span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-rose-400">
                        {a.bounced ?? 0}{' '}
                        <span className="text-zinc-500">({a.bounce_rate_pct ?? 0}%)</span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-zinc-300">
                        {a.leads_remaining ?? 0}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {camp.status === 'running' ? (
                            <button
                              onClick={() => handleLifecycleAction(camp.id, 'pause')}
                              className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] text-amber-300 hover:bg-zinc-800"
                            >
                              <Pause className="h-3 w-3" /> Pause
                            </button>
                          ) : camp.status === 'paused' ? (
                            <button
                              onClick={() => handleLifecycleAction(camp.id, 'resume')}
                              className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] text-emerald-300 hover:bg-zinc-800"
                            >
                              <Play className="h-3 w-3" /> Resume
                            </button>
                          ) : camp.status === 'draft' ? (
                            <button
                              onClick={() => handleLifecycleAction(camp.id, 'launch')}
                              className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-500"
                            >
                              <Play className="h-3 w-3" /> Launch
                            </button>
                          ) : null}

                          <button
                            onClick={() => setAnalyticsCampaignId(camp.id)}
                            title="View analytics & lead progress"
                            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
                          >
                            <BarChart3 className="h-3 w-3" /> Stats
                          </button>

                          <button
                            onClick={() => openEditWizard(camp.id)}
                            title="Edit campaign in wizard"
                            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-zinc-800"
                          >
                            <Pencil className="h-3 w-3" /> Edit
                          </button>

                          <button
                            onClick={() => handleDeleteCampaign(camp)}
                            title="Delete campaign"
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                              confirmDeleteId === camp.id
                                ? 'border-rose-500/40 bg-rose-950/70 text-rose-200'
                                : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-rose-400 hover:border-rose-900/50'
                            }`}
                          >
                            <Trash2 className="h-3 w-3" />
                            {confirmDeleteId === camp.id ? 'Confirm?' : ''}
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
      <CampaignWizardModal
        isOpen={wizardOpen}
        onClose={() => setWizardOpen(false)}
        editingCampaignId={editingCampaignId}
        onCompleted={loadCampaigns}
        onNotify={onNotify}
      />

      {/* Analytics & Lead Progress Modal */}
      <CampaignAnalyticsModal
        isOpen={Boolean(analyticsCampaignId)}
        campaignId={analyticsCampaignId}
        onClose={() => setAnalyticsCampaignId(null)}
      />
    </div>
  );
}
