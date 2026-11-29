'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Upload,
  CloudUpload,
  CheckCircle2,
  Clock,
  Search,
  Plus,
  Trash2,
  Pencil,
  Check,
  X,
  FileSpreadsheet,
  ClipboardPaste,
  Download,
  RefreshCw,
  Copy,
  Send,
} from 'lucide-react';
import ImportFileModal from './ImportFileModal';
import BulkPasteModal from './BulkPasteModal';
import { VERIFICATION_OPTIONS, leadsToCsv } from '@/lib/spreadsheet';

const STORAGE_KEY = 'outreach_staging_leads_v1';

function formatShortTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export default function LeadsView({ onNotify, sheetsStatus, onRefreshSheetsStatus }) {
  const [leads, setLeads] = useState([]);
  const [hasHydrated, setHasHydrated] = useState(false);

  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [filterSync, setFilterSync] = useState('ALL');
  const [selectedIds, setSelectedIds] = useState(() => new Set());

  const [name, setName] = useState('');
  const [business, setBusiness] = useState('');
  const [email, setEmail] = useState('');
  const [listName, setListName] = useState('');
  const [verification, setVerification] = useState('Valid');

  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState(null);

  const [showImportModal, setShowImportModal] = useState(false);
  const [droppedFile, setDroppedFile] = useState(null);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [isWindowDragging, setIsWindowDragging] = useState(false);
  const quickFileRef = useRef(null);

  const [isSyncing, setIsSyncing] = useState(false);
  const [isPulling, setIsPulling] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setLeads(
            parsed.map((item) => ({
              source: 'Manual',
              synced: false,
              syncedAt: null,
              list_name: '',
              ...item,
            }))
          );
        }
      } catch {
        setLeads([]);
      }
    }
    setHasHydrated(true);
  }, []);

  useEffect(() => {
    if (!hasHydrated) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(leads));
  }, [leads, hasHydrated]);

  useEffect(() => {
    let dragCounter = 0;
    const onDragEnter = (e) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        dragCounter += 1;
        setIsWindowDragging(true);
      }
    };
    const onDragOver = (e) => {
      if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
    };
    const onDragLeave = (e) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        dragCounter -= 1;
        if (dragCounter <= 0) {
          dragCounter = 0;
          setIsWindowDragging(false);
        }
      }
    };
    const onDrop = (e) => {
      e.preventDefault();
      dragCounter = 0;
      setIsWindowDragging(false);
      const file = e.dataTransfer?.files?.[0];
      if (file) {
        setDroppedFile(file);
        setShowImportModal(true);
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  const existingEmails = useMemo(
    () => new Set(leads.map((l) => (l.email || '').trim().toLowerCase()).filter(Boolean)),
    [leads]
  );

  const stats = useMemo(() => {
    const total = leads.length;
    const valid = leads.filter((l) => l.verification === 'Valid').length;
    const risky = leads.filter((l) => l.verification === 'Risky').length;
    const invalid = leads.filter((l) => l.verification === 'Invalid').length;
    const unverified = leads.filter((l) => l.verification === 'Unverified').length;
    const synced = leads.filter((l) => l.synced).length;
    const pending = total - synced;
    const validRate = total > 0 ? Math.round((valid / total) * 100) : 0;
    return { total, valid, risky, invalid, unverified, synced, pending, validRate };
  }, [leads]);

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      const matchesSearch =
        !q ||
        (l.name || '').toLowerCase().includes(q) ||
        (l.business || '').toLowerCase().includes(q) ||
        (l.email || '').toLowerCase().includes(q) ||
        (l.list_name || '').toLowerCase().includes(q);
      const matchesStatus = filterStatus === 'ALL' || l.verification === filterStatus;
      const matchesSync =
        filterSync === 'ALL' || (filterSync === 'SYNCED' ? Boolean(l.synced) : !l.synced);
      return matchesSearch && matchesStatus && matchesSync;
    });
  }, [leads, search, filterStatus, filterSync]);

  const handleAddLead = (e) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;

    const fullName = name.trim();
    const parts = fullName.split(/\s+/);
    const newLead = {
      id: crypto.randomUUID(),
      name: fullName,
      first_name: parts[0] || '',
      last_name: parts.length > 1 ? parts.slice(1).join(' ') : '',
      business: business.trim(),
      email: email.trim().toLowerCase(),
      list_name: listName.trim(),
      verification,
      source: 'Manual',
      synced: false,
      syncedAt: null,
    };

    setLeads((prev) => [newLead, ...prev]);
    setName('');
    setBusiness('');
    setEmail('');
  };

  const syncLeadsList = async (leadsToSync) => {
    if (!leadsToSync || leadsToSync.length === 0) return;
    setIsSyncing(true);
    try {
      const res = await fetch('/api/sheets/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leads: leadsToSync }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sync failed');

      const syncedSet = new Set(data.syncedIds || leadsToSync.map((l) => l.id));
      const syncedTimestamp = data.syncedAt || new Date().toISOString();

      setLeads((prev) =>
        prev.map((lead) =>
          syncedSet.has(lead.id) ? { ...lead, synced: true, syncedAt: syncedTimestamp } : lead
        )
      );

      const parts = [];
      if (data.addedRows > 0) parts.push(`${data.addedRows} added`);
      if (data.updatedRows > 0) parts.push(`${data.updatedRows} updated`);
      onNotify?.('ok', `Google Sheet synced (${parts.join(', ') || `${data.totalSynced} synced`}).`);
      onRefreshSheetsStatus?.();
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Error syncing leads.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handlePullFromSheets = async () => {
    setIsPulling(true);
    try {
      const res = await fetch('/api/leads');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to pull from Google Sheets');
      const remoteLeads = (data.leads || []).map((l) => ({
        ...l,
        synced: true,
        syncedAt: l.synced_at || null,
      }));
      setLeads((prev) => {
        const unsyncedLocal = prev.filter((p) => !p.synced);
        const remoteEmails = new Set(remoteLeads.map((r) => (r.email || '').toLowerCase()));
        const keptLocal = unsyncedLocal.filter(
          (u) => !remoteEmails.has((u.email || '').toLowerCase())
        );
        return [...keptLocal, ...remoteLeads];
      });
      onNotify?.('ok', `Loaded ${remoteLeads.length} leads from Google Sheets.`);
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Unable to pull leads');
    } finally {
      setIsPulling(false);
    }
  };

  const handleImportFileLeads = async (importedLeads, shouldSyncNow) => {
    setLeads((prev) => [...importedLeads, ...prev]);
    onNotify?.('ok', `Extracted ${importedLeads.length} leads into staging sheet.`);
    if (shouldSyncNow) {
      await syncLeadsList(importedLeads);
    }
  };

  const handleBulkPasteImport = (importedLeads) => {
    setLeads((prev) => [...importedLeads, ...prev]);
    onNotify?.('ok', `Added ${importedLeads.length} leads from CSV paste.`);
  };

  const handlePushAllOrPending = () => {
    const pendingLeads = leads.filter((l) => !l.synced);
    syncLeadsList(pendingLeads.length > 0 ? pendingLeads : leads);
  };

  const handlePushSelected = () => {
    const chosen = leads.filter((l) => selectedIds.has(l.id));
    if (chosen.length > 0) syncLeadsList(chosen);
  };

  const startEdit = (lead) => {
    setEditingId(lead.id);
    setEditDraft({ ...lead });
  };

  const saveEdit = () => {
    if (!editDraft) return;
    setLeads((prev) =>
      prev.map((l) => (l.id === editDraft.id ? { ...editDraft, synced: false } : l))
    );
    setEditingId(null);
    setEditDraft(null);
  };

  const handleDelete = (id) => {
    setLeads((prev) => prev.filter((l) => l.id !== id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const handleDeleteSelected = () => {
    if (selectedIds.size === 0) return;
    setLeads((prev) => prev.filter((l) => !selectedIds.has(l.id)));
    setSelectedIds(new Set());
  };

  const toggleSelectAllVisible = () => {
    const visibleIds = filteredLeads.map((l) => l.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) visibleIds.forEach((id) => next.delete(id));
      else visibleIds.forEach((id) => next.add(id));
      return next;
    });
  };

  const toggleRowSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCopyEmail = (lead) => {
    if (!lead.email) return;
    navigator.clipboard?.writeText(lead.email);
    setCopiedId(lead.id);
    setTimeout(() => setCopiedId((curr) => (curr === lead.id ? null : curr)), 1500);
  };

  const handleExportCsv = () => {
    if (filteredLeads.length === 0) return;
    const csv = leadsToCsv(filteredLeads);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `leads-export-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleClearSheet = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      setTimeout(() => setConfirmClear(false), 3000);
      return;
    }
    setLeads([]);
    setSelectedIds(new Set());
    setConfirmClear(false);
  };

  const badgeStyle = (status) => {
    switch (status) {
      case 'Valid':
        return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
      case 'Risky':
        return 'bg-amber-500/10 text-amber-400 border-amber-500/20';
      case 'Invalid':
        return 'bg-rose-500/10 text-rose-400 border-rose-500/20';
      default:
        return 'bg-zinc-500/10 text-zinc-400 border-zinc-700';
    }
  };

  const allVisibleSelected =
    filteredLeads.length > 0 && filteredLeads.every((l) => selectedIds.has(l.id));

  return (
    <div className="space-y-6">
      {isWindowDragging && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-6">
          <div className="max-w-md w-full rounded-2xl border-2 border-dashed border-blue-500 bg-[#111318] p-10 text-center">
            <FileSpreadsheet className="h-10 w-10 text-blue-400 mx-auto mb-3" />
            <h3 className="text-base font-semibold text-zinc-100">Drop CSV or Excel File</h3>
            <p className="mt-1 text-xs text-zinc-400">
              Release to extract rows and map columns into your staging sheet
            </p>
          </div>
        </div>
      )}

      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-zinc-100">Leads &amp; Sheet Sync</h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Upload CSV or Excel files, verify contact columns, and keep your Google Sheet in sync.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handlePullFromSheets}
            disabled={isPulling}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111318] px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isPulling ? 'animate-spin' : ''}`} />
            Pull from Sheet
          </button>
          <button
            onClick={() => {
              setDroppedFile(null);
              setShowImportModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-[#111318] px-3 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-800 transition"
          >
            <Upload className="h-3.5 w-3.5 text-blue-400" />
            Upload CSV / Excel
          </button>
          <button
            onClick={() => setShowBulkModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111318] px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition"
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
            Paste CSV
          </button>
          <button
            onClick={handlePushAllOrPending}
            disabled={isSyncing || leads.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40 transition"
          >
            {isSyncing ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CloudUpload className="h-3.5 w-3.5" />
            )}
            {isSyncing
              ? 'Syncing...'
              : stats.pending > 0
                ? `Push & Sync (${stats.pending})`
                : `Re-sync All (${leads.length})`}
          </button>
        </div>
      </div>

      {/* Compact Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-zinc-800/80 bg-[#111318] p-4">
          <div className="text-xs text-zinc-400">Staged Leads</div>
          <div className="mt-1 text-2xl font-semibold text-zinc-100 font-mono">{stats.total}</div>
        </div>
        <div className="rounded-xl border border-zinc-800/80 bg-[#111318] p-4">
          <div className="text-xs text-zinc-400">Verified Valid</div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-2xl font-semibold text-zinc-100 font-mono">{stats.valid}</span>
            <span className="text-[11px] text-emerald-400">{stats.validRate}%</span>
          </div>
        </div>
        <div className="rounded-xl border border-zinc-800/80 bg-[#111318] p-4">
          <div className="text-xs text-zinc-400">Pending Sync</div>
          <div className="mt-1 text-2xl font-semibold text-amber-400 font-mono">{stats.pending}</div>
        </div>
        <div className="rounded-xl border border-zinc-800/80 bg-[#111318] p-4">
          <div className="text-xs text-zinc-400">In Google Sheet</div>
          <div className="mt-1 text-2xl font-semibold text-zinc-100 font-mono">
            {sheetsStatus?.connected ? sheetsStatus.remoteRowCount : stats.synced}
          </div>
        </div>
      </div>

      {/* Dropzone + Quick Add */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div
          onClick={() => quickFileRef.current?.click()}
          className="lg:col-span-4 cursor-pointer rounded-xl border border-dashed border-zinc-700/80 bg-[#111318]/70 p-4 flex items-center gap-3.5 hover:border-blue-500/60 hover:bg-[#111318] transition"
        >
          <input
            ref={quickFileRef}
            type="file"
            accept=".csv,.xlsx,.xls,.tsv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                setDroppedFile(f);
                setShowImportModal(true);
                e.target.value = '';
              }
            }}
          />
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-[#0b0c0f] text-blue-400">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-zinc-100">Upload CSV or Excel</p>
            <p className="text-[11px] text-zinc-400 truncate">
              Click or drop .csv, .xlsx, .xls anywhere
            </p>
          </div>
        </div>

        <form
          onSubmit={handleAddLead}
          className="lg:col-span-8 rounded-xl border border-zinc-800/80 bg-[#111318] p-4 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center text-xs"
        >
          <input
            type="text"
            placeholder="Full Name *"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="sm:col-span-3 px-3 py-2 rounded-lg bg-[#0b0c0f] border border-zinc-800 text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
          />
          <input
            type="text"
            placeholder="Business"
            value={business}
            onChange={(e) => setBusiness(e.target.value)}
            className="sm:col-span-2 px-3 py-2 rounded-lg bg-[#0b0c0f] border border-zinc-800 text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
          />
          <input
            type="email"
            placeholder="Email *"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="sm:col-span-3 px-3 py-2 rounded-lg bg-[#0b0c0f] border border-zinc-800 text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
          />
          <input
            type="text"
            placeholder="List tag"
            value={listName}
            onChange={(e) => setListName(e.target.value)}
            className="sm:col-span-2 px-3 py-2 rounded-lg bg-[#0b0c0f] border border-zinc-800 text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
          />
          <select
            value={verification}
            onChange={(e) => setVerification(e.target.value)}
            className="sm:col-span-1 px-1.5 py-2 rounded-lg bg-[#0b0c0f] border border-zinc-800 text-zinc-200 focus:outline-none focus:border-blue-500"
          >
            {VERIFICATION_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
          <button
            type="submit"
            title="Add Lead"
            className="sm:col-span-1 inline-flex items-center justify-center px-3 py-2 rounded-lg bg-zinc-100 text-zinc-950 font-semibold hover:bg-white transition"
          >
            <Plus className="h-4 w-4" />
          </button>
        </form>
      </div>

      {/* Staging Sheet */}
      <div className="rounded-xl border border-zinc-800/80 bg-[#111318] overflow-hidden">
        <div className="p-3.5 border-b border-zinc-800/80 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
              <input
                type="text"
                placeholder="Search name, company, email, list..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-7 py-1.5 rounded-lg bg-[#0b0c0f] border border-zinc-800 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
              />
              {search && (
                <button
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#0b0c0f] p-0.5">
              {[
                { key: 'ALL', label: `All (${stats.total})` },
                { key: 'Valid', label: `Valid (${stats.valid})` },
                { key: 'Risky', label: `Risky (${stats.risky})` },
                { key: 'Invalid', label: `Invalid (${stats.invalid})` },
                { key: 'Unverified', label: `Unverified (${stats.unverified})` },
              ].map((tab) => (
                <button
                  key={tab.key}
                  onClick={() => setFilterStatus(tab.key)}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium transition ${
                    filterStatus === tab.key
                      ? 'bg-zinc-800 text-zinc-100'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#0b0c0f] p-0.5">
              {[
                { key: 'ALL', label: 'All' },
                { key: 'PENDING', label: `Pending (${stats.pending})` },
                { key: 'SYNCED', label: `Synced (${stats.synced})` },
              ].map((tab) => (
                <button
                  key={tab.key}
                  onClick={() => setFilterSync(tab.key)}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium transition ${
                    filterSync === tab.key
                      ? 'bg-blue-600/20 text-blue-300'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              onClick={handleExportCsv}
              disabled={filteredLeads.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#0b0c0f] px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Export
            </button>

            {leads.length > 0 && (
              <button
                onClick={handleClearSheet}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                  confirmClear
                    ? 'border-rose-500/40 bg-rose-950/60 text-rose-200'
                    : 'border-zinc-800 bg-[#0b0c0f] text-zinc-400 hover:text-rose-300'
                }`}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {confirmClear ? 'Confirm?' : 'Clear'}
              </button>
            )}
          </div>
        </div>

        {selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-blue-950/30 border-b border-blue-500/20 px-4 py-2 text-xs">
            <span className="text-blue-200 font-medium">{selectedIds.size} selected</span>
            <div className="flex items-center gap-2">
              <button
                onClick={handlePushSelected}
                disabled={isSyncing}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1 font-medium text-white hover:bg-blue-500"
              >
                <CloudUpload className="h-3.5 w-3.5" />
                Sync Selected
              </button>
              <button
                onClick={handleDeleteSelected}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-950/50 px-3 py-1 font-medium text-rose-300 hover:bg-rose-900/50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-900/60 text-zinc-400 border-b border-zinc-800/80 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 pl-4 pr-2 w-9">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    className="rounded border-zinc-700 accent-blue-500 cursor-pointer"
                  />
                </th>
                <th className="py-3 px-4 font-medium">Name</th>
                <th className="py-3 px-4 font-medium">Business</th>
                <th className="py-3 px-4 font-medium">Email</th>
                <th className="py-3 px-4 font-medium">List</th>
                <th className="py-3 px-4 font-medium">Verification</th>
                <th className="py-3 px-4 font-medium">Google Sheets</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {filteredLeads.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-14 text-center text-zinc-500">
                    {leads.length === 0
                      ? 'No leads staged yet. Upload a CSV/Excel file, paste CSV rows, or pull existing leads from your Google Sheet.'
                      : 'No leads match your current filters.'}
                  </td>
                </tr>
              ) : (
                filteredLeads.map((lead, idx) => {
                  const isEditing = editingId === lead.id && editDraft;
                  return (
                    <tr key={`${lead.id}-${idx}`} className="group hover:bg-zinc-900/40">
                      <td className="py-3 pl-4 pr-2">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(lead.id)}
                          onChange={() => toggleRowSelect(lead.id)}
                          className="rounded border-zinc-700 accent-blue-500 cursor-pointer"
                        />
                      </td>
                      <td className="py-3 px-4 font-medium text-zinc-100">
                        {isEditing ? (
                          <input
                            value={editDraft.name}
                            onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                            className="w-full px-2 py-1 bg-[#0b0c0f] border border-zinc-700 rounded text-zinc-100"
                          />
                        ) : (
                          lead.name
                        )}
                      </td>
                      <td className="py-3 px-4 text-zinc-300">
                        {isEditing ? (
                          <input
                            value={editDraft.business}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, business: e.target.value })
                            }
                            className="w-full px-2 py-1 bg-[#0b0c0f] border border-zinc-700 rounded text-zinc-100"
                          />
                        ) : (
                          lead.business || '—'
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-zinc-300">
                        {isEditing ? (
                          <input
                            value={editDraft.email}
                            onChange={(e) => setEditDraft({ ...editDraft, email: e.target.value })}
                            className="w-full px-2 py-1 bg-[#0b0c0f] border border-zinc-700 rounded text-zinc-100"
                          />
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <span className="truncate max-w-[200px]">{lead.email || '—'}</span>
                            {lead.email && (
                              <button
                                onClick={() => handleCopyEmail(lead)}
                                className="opacity-0 group-hover:opacity-100 text-zinc-500 hover:text-zinc-200"
                              >
                                {copiedId === lead.id ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-zinc-400">
                        {isEditing ? (
                          <input
                            value={editDraft.list_name || ''}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, list_name: e.target.value })
                            }
                            className="w-24 px-2 py-1 bg-[#0b0c0f] border border-zinc-700 rounded text-zinc-100"
                          />
                        ) : (
                          lead.list_name || '—'
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {isEditing ? (
                          <select
                            value={editDraft.verification}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, verification: e.target.value })
                            }
                            className="px-2 py-1 bg-[#0b0c0f] border border-zinc-700 rounded text-zinc-200"
                          >
                            {VERIFICATION_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span
                            className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badgeStyle(
                              lead.verification
                            )}`}
                          >
                            {lead.verification}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {lead.synced ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400 text-[11px]">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Synced{lead.syncedAt ? ` · ${formatShortTime(lead.syncedAt)}` : ''}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-400 text-[11px]">
                            <Clock className="h-3 w-3" />
                            Pending
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              onClick={saveEdit}
                              className="px-2 py-1 rounded bg-emerald-600 text-white"
                            >
                              Save
                            </button>
                            <button
                              onClick={() => setEditingId(null)}
                              className="px-2 py-1 rounded bg-zinc-800 text-zinc-300"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            {!lead.synced && (
                              <button
                                onClick={() => syncLeadsList([lead])}
                                disabled={isSyncing}
                                title="Push to Google Sheets"
                                className="p-1.5 rounded text-blue-400 hover:bg-blue-500/10"
                              >
                                <Send className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              onClick={() => startEdit(lead)}
                              className="p-1.5 rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={() => handleDelete(lead.id)}
                              className="p-1.5 rounded text-zinc-500 hover:bg-rose-950/60 hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ImportFileModal
        isOpen={showImportModal}
        onClose={() => {
          setShowImportModal(false);
          setDroppedFile(null);
        }}
        existingEmails={existingEmails}
        onImportLeads={handleImportFileLeads}
        initialFile={droppedFile}
      />

      <BulkPasteModal
        isOpen={showBulkModal}
        onClose={() => setShowBulkModal(false)}
        onImport={handleBulkPasteImport}
      />
    </div>
  );
}
