'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { ShieldBan, Plus, RefreshCw, Search, Download, Trash2, Flame } from 'lucide-react';
import { downloadSuppressionExcel } from '@/lib/spreadsheet';

const FILTER_TABS = [
  { key: 'ALL', label: 'All' },
  { key: 'warm_lead', label: 'Warm Leads' },
  { key: 'bounced', label: 'Bounced' },
  { key: 'unsubscribed', label: 'Unsubscribed' },
  { key: 'negative_reply', label: 'Negative Reply' },
  { key: 'manual', label: 'Manual' },
];

export default function SuppressionView({ onNotify }) {
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [reasonFilter, setReasonFilter] = useState('ALL');
  const [email, setEmail] = useState('');
  const [reason, setReason] = useState('manual');
  const [details, setDetails] = useState('');
  const [adding, setAdding] = useState(false);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/suppression');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load suppression list');
      setList(data.suppression_list || []);
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Unable to load suppression list');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!email.trim()) return;
    setAdding(true);
    try {
      const res = await fetch('/api/suppression', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, reason, details }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add email');
      onNotify?.(
        'ok',
        data.already_suppressed ? `${email} is already suppressed.` : `Added ${email} to suppression list.`
      );
      setEmail('');
      setDetails('');
      loadList();
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Error adding suppression entry');
    } finally {
      setAdding(false);
    }
  };

  const handleRemove = async (item) => {
    try {
      const res = await fetch(`/api/suppression?id=${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to remove entry');
      onNotify?.('ok', `Removed ${item.email} from suppression list.`);
      loadList();
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Error removing entry');
    }
  };

  const counts = useMemo(() => {
    const map = { ALL: list.length };
    for (const item of list) {
      const r = item.reason || 'manual';
      map[r] = (map[r] || 0) + 1;
    }
    return map;
  }, [list]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return list.filter((item) => {
      if (reasonFilter !== 'ALL' && item.reason !== reasonFilter) return false;
      if (!q) return true;
      return (
        String(item.email || '').toLowerCase().includes(q) ||
        String(item.lead_name || '').toLowerCase().includes(q) ||
        String(item.lead_business || '').toLowerCase().includes(q) ||
        String(item.reason || '').toLowerCase().includes(q) ||
        String(item.details || '').toLowerCase().includes(q)
      );
    });
  }, [list, search, reasonFilter]);

  const warmLeads = useMemo(() => list.filter((item) => item.reason === 'warm_lead'), [list]);

  const handleExportFilteredExcel = () => {
    if (filtered.length === 0) return;
    const date = new Date().toISOString().slice(0, 10);
    const prefix = reasonFilter === 'ALL' ? 'suppression-leads' : `${reasonFilter}-leads`;
    downloadSuppressionExcel(filtered, {
      filename: `${prefix}-${date}.xlsx`,
      splitWarmSheet: reasonFilter === 'ALL',
    });
  };

  const handleExportWarmExcel = () => {
    if (warmLeads.length === 0) return;
    const date = new Date().toISOString().slice(0, 10);
    downloadSuppressionExcel(warmLeads, {
      filename: `warm-leads-${date}.xlsx`,
      splitWarmSheet: false,
    });
  };

  const reasonBadge = (r) => {
    switch (r) {
      case 'warm_lead':
        return {
          cls: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25',
          label: 'Warm Lead',
        };
      case 'bounced':
        return {
          cls: 'bg-rose-500/10 text-rose-400 border-rose-500/20',
          label: 'Bounced',
        };
      case 'unsubscribed':
        return {
          cls: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
          label: 'Unsubscribed',
        };
      case 'negative_reply':
        return {
          cls: 'bg-orange-500/10 text-orange-400 border-orange-500/20',
          label: 'Negative Reply',
        };
      default:
        return {
          cls: 'bg-zinc-500/10 text-zinc-300 border-zinc-700',
          label: r || 'Manual',
        };
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-zinc-100">Suppression &amp; Warm Leads</h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Leads who reply are automatically removed from follow-ups, moved here as Warm Leads, and blocked from future cold campaigns.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={loadList}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111318] px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={handleExportWarmExcel}
            disabled={warmLeads.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-40 transition"
          >
            <Flame className="h-3.5 w-3.5" />
            Export Warm Leads (.xlsx)
          </button>
          <button
            onClick={handleExportFilteredExcel}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-40 transition"
          >
            <Download className="h-3.5 w-3.5" />
            Export Excel (.xlsx)
          </button>
        </div>
      </div>

      {/* Add Entry Bar */}
      <form
        onSubmit={handleAdd}
        className="rounded-xl border border-zinc-800/80 bg-[#111318] p-4 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center text-xs"
      >
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email address to suppress *"
          className="sm:col-span-4 rounded-lg border border-zinc-800 bg-[#0b0c0f] px-3 py-2 text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
        />
        <select
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="sm:col-span-2 rounded-lg border border-zinc-800 bg-[#0b0c0f] px-2.5 py-2 text-zinc-200 focus:border-blue-500 focus:outline-none"
        >
          <option value="manual">Manual</option>
          <option value="warm_lead">Warm Lead</option>
          <option value="unsubscribed">Unsubscribed</option>
          <option value="bounced">Bounced</option>
          <option value="negative_reply">Negative Reply</option>
        </select>
        <input
          type="text"
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="Optional note or reply summary"
          className="sm:col-span-4 rounded-lg border border-zinc-800 bg-[#0b0c0f] px-3 py-2 text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={adding}
          className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-2 font-semibold text-zinc-950 hover:bg-white disabled:opacity-50 transition"
        >
          <Plus className="h-3.5 w-3.5" />
          Add
        </button>
      </form>

      {/* List Table */}
      <div className="rounded-xl border border-zinc-800/80 bg-[#111318] overflow-hidden">
        <div className="p-3.5 border-b border-zinc-800/80 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search email, name, company, reply..."
              className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-zinc-800 bg-[#0b0c0f] text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#0b0c0f] p-0.5 overflow-x-auto">
            {FILTER_TABS.map((tab) => (
              <button
                key={tab.key}
                onClick={() => setReasonFilter(tab.key)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition ${
                  reasonFilter === tab.key
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {tab.label} ({counts[tab.key] || 0})
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800/80 bg-zinc-900/50 text-zinc-400 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 font-medium">Lead &amp; Email</th>
                <th className="py-3 px-4 font-medium">Category</th>
                <th className="py-3 px-4 font-medium">Campaign</th>
                <th className="py-3 px-4 font-medium">Details / Reply</th>
                <th className="py-3 px-4 font-medium">Added</th>
                <th className="py-3 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-zinc-500">
                    Loading suppression list...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center">
                    <ShieldBan className="h-7 w-7 text-zinc-600 mx-auto mb-2" />
                    <p className="text-sm font-medium text-zinc-300">No leads in this view</p>
                  </td>
                </tr>
              ) : (
                filtered.map((item, idx) => {
                  const badge = reasonBadge(item.reason);
                  return (
                    <tr key={`${item.id}-${idx}`} className="hover:bg-zinc-900/40">
                      <td className="py-3 px-4">
                        <div className="font-mono text-zinc-100">{item.email}</div>
                        {(item.lead_name || item.lead_business) && (
                          <div className="text-[11px] text-zinc-400 mt-0.5">
                            {item.lead_name}
                            {item.lead_name && item.lead_business ? ' · ' : ''}
                            {item.lead_business}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-zinc-300">
                        {item.campaign_name || item.source_campaign_id || '—'}
                      </td>
                      <td className="py-3 px-4 text-zinc-400 max-w-xs truncate" title={item.details}>
                        {item.details || '—'}
                      </td>
                      <td className="py-3 px-4 text-zinc-500">
                        {item.created_at ? new Date(item.created_at).toLocaleDateString() : '—'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={() => handleRemove(item)}
                          title="Remove from suppression list"
                          className="p-1.5 rounded text-zinc-500 hover:bg-rose-950/60 hover:text-rose-400 transition"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
