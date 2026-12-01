'use client';
import { useConfirm } from './ConfirmationProvider';
import { errorText, fetchWithTimeout as fetch } from '@/lib/api/client';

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
  History,
} from 'lucide-react';
import { dataChanged } from './useResource';
import ImportFileModal from './ImportFileModal';
import BulkPasteModal from './BulkPasteModal';
import EnrollmentReport from './EnrollmentReport';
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
  const confirm = useConfirm();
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
  const [verification, setVerification] = useState('Unverified');

  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState(null);

  const [showImportModal, setShowImportModal] = useState(false);
  const [droppedFile, setDroppedFile] = useState(null);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [isWindowDragging, setIsWindowDragging] = useState(false);
  const quickFileRef = useRef(null);

  const [isSyncing, setIsSyncing] = useState(false);
  const transferBusy = useRef(false);
  const [isPulling, setIsPulling] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [enrollCampaignId, setEnrollCampaignId] = useState('');
  const [enrollReport, setEnrollReport] = useState(null);
  const [timelineLead, setTimelineLead] = useState(null);
  const [timeline, setTimeline] = useState({ loading: false, events: [], enrollments: [], error: '' });
  const notifyRef = useRef(onNotify);
  useEffect(() => { notifyRef.current = onNotify; }, [onNotify]);

  const mapRemoteLead = (lead) => ({
    ...lead,
    synced: true,
    syncedAt: lead.synced_at || null,
    saveError: '',
  });

  const loadRemoteLeads = async () => {
    const [leadsRes, campaignsRes] = await Promise.all([fetch('/api/leads'), fetch('/api/campaigns')]);
    const leadsData = await leadsRes.json();
    const campaignsData = await campaignsRes.json().catch(() => ({ campaigns: [] }));
    if (!leadsRes.ok) throw new Error(leadsData.error || 'Failed to load leads');
    if (campaignsRes.ok) setCampaigns(campaignsData.campaigns || []);
    return (leadsData.leads || []).map(mapRemoteLead);
  };

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(async () => {
      let pending = [];
      try {
        const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
        if (Array.isArray(parsed)) pending = parsed.filter((lead) => lead?.email && !lead.synced);
      } catch { notifyRef.current?.('err', 'Saved leads could not be loaded.'); }
      try {
        if (pending.length && !cancelled) {
          const saveRes = await fetch('/api/sheets/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ leads: pending }),
          });
          const saveData = await saveRes.json();
          if (!saveRes.ok) throw new Error(saveData.error || 'Failed to save pending leads');
        }
        const remote = await loadRemoteLeads();
        if (cancelled) return;
        setLeads(remote);
        localStorage.setItem(STORAGE_KEY, '[]');
      } catch (err) {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : 'Unable to save leads';
        setLeads(pending.map((lead) => ({ ...lead, synced: false, saveError: message })));
        notifyRef.current?.('err', message);
      } finally {
        if (!cancelled) setHasHydrated(true);
      }
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!hasHydrated) return;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(leads.filter((lead) => !lead.synced))); }
    catch { onNotify?.('err', 'Browser storage is full or unavailable. Retry saving leads before leaving.'); }
  }, [leads, hasHydrated, onNotify]);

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

  const [leadPage, setLeadPage] = useState(1);
  const leadPageSize = 50;
  const leadPageCount = Math.max(1, Math.ceil(filteredLeads.length / leadPageSize));
  const currentLeadPage = Math.min(leadPage, leadPageCount);
  const pagedLeads = filteredLeads.slice((currentLeadPage - 1) * leadPageSize, currentLeadPage * leadPageSize);

  const rememberFailed = (rows, message) => {
    setLeads((prev) => {
      const saved = prev.filter((lead) => lead.synced && !rows.some((row) => row.id === lead.id || String(row.email || '').toLowerCase() === String(lead.email || '').toLowerCase()));
      const failed = rows.map((lead) => ({ ...lead, synced: false, saveError: message }));
      return [...failed, ...saved];
    });
  };

  const saveLeadsList = async (leadsToSync, { confirmSave = false } = {}) => {
    if (!leadsToSync || leadsToSync.length === 0 || isSyncing || isPulling) return false;
    if (transferBusy.current) return false;
    if (confirmSave && !await confirm({ title: 'Save leads to Google Sheets?', description: `Save ${leadsToSync.length} leads to Google Sheets? Existing contacts with the same email will be updated.`, confirmLabel: 'Save leads' })) return false;
    transferBusy.current = true;
    setIsSyncing(true);
    try {
      const res = await fetch('/api/sheets/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leads: leadsToSync }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(errorText(data, 'Save failed'));
      const remote = await loadRemoteLeads();
      setLeads((prev) => {
        const failed = prev.filter((lead) => !lead.synced && !leadsToSync.some((row) => row.id === lead.id));
        const failedEmails = new Set(failed.map((lead) => String(lead.email || '').toLowerCase()));
        return [...failed, ...remote.filter((lead) => !failedEmails.has(String(lead.email || '').toLowerCase()))];
      });
      const parts = [];
      if (data.addedRows > 0) parts.push(`${data.addedRows} added`);
      if (data.updatedRows > 0) parts.push(`${data.updatedRows} updated`);
      onNotify?.('ok', `Saved to Google Sheets (${parts.join(', ') || `${data.totalSynced} saved`}).`);
      dataChanged();
      await onRefreshSheetsStatus?.();
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error saving leads.';
      rememberFailed(leadsToSync, message);
      onNotify?.('err', message);
      return false;
    } finally {
      transferBusy.current = false;
      setIsSyncing(false);
    }
  };

  const handleAddLead = async (e) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;

    if (existingEmails.has(email.trim().toLowerCase())) { onNotify?.('err', 'This email is already in your leads.'); return; }
    if (!await confirm({ title: 'Save lead?', description: `Save ${email.trim()} to Google Sheets? It will not be emailed until you mark it Valid and add it to a campaign.`, confirmLabel: 'Save lead' })) return;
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
    const saved = await saveLeadsList([newLead]);
    if (saved) {
      setName('');
      setBusiness('');
      setEmail('');
    }
  };

  const handlePullFromSheets = async () => {
    if (isPulling || isSyncing || transferBusy.current) return;
    transferBusy.current = true;
    setIsPulling(true);
    try {
      const remote = await loadRemoteLeads();
      setLeads((prev) => {
        const unsyncedLocal = prev.filter((lead) => !lead.synced);
        const localEmails = new Set(unsyncedLocal.map((lead) => String(lead.email || '').toLowerCase()));
        return [...unsyncedLocal, ...remote.filter((lead) => !localEmails.has(String(lead.email || '').toLowerCase()))];
      });
      onNotify?.('ok', `Loaded ${remote.length} leads from Google Sheets.`);
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Unable to load leads');
    } finally {
      transferBusy.current = false;
      setIsPulling(false);
    }
  };

  const handleImportFileLeads = async (importedLeads) => {
    await saveLeadsList(importedLeads);
  };

  const handleBulkPasteImport = async (importedLeads) => {
    await saveLeadsList(importedLeads);
  };

  const handlePushAllOrPending = () => {
    const pendingLeads = leads.filter((lead) => !lead.synced);
    saveLeadsList(pendingLeads.length > 0 ? pendingLeads : leads, { confirmSave: true });
  };

  const handlePushSelected = () => {
    const chosen = leads.filter((lead) => selectedIds.has(lead.id));
    if (chosen.length > 0) saveLeadsList(chosen, { confirmSave: true });
  };

  const markSelected = async (verificationStatus) => {
    const chosen = leads.filter((lead) => selectedIds.has(lead.id)).map((lead) => ({ ...lead, verification: verificationStatus }));
    if (!chosen.length) return;
    if (!await confirm({ title: `Mark ${chosen.length} leads ${verificationStatus}?`, description: `This saves the ${verificationStatus} status to Google Sheets. Only Valid leads are emailed unless a campaign also allows Risky.`, confirmLabel: `Mark ${verificationStatus}` })) return;
    await saveLeadsList(chosen);
  };

  const handleEnrollSelected = async () => {
    const chosen = leads.filter((lead) => selectedIds.has(lead.id) && lead.synced);
    if (!enrollCampaignId) { onNotify?.('err', 'Choose a campaign first.'); return; }
    if (!chosen.length) { onNotify?.('err', 'Save the selected leads before adding them to a campaign.'); return; }
    const campaign = campaigns.find((item) => item.id === enrollCampaignId);
    if (!await confirm({ title: 'Add leads to campaign?', description: `Add ${chosen.length} saved leads to "${campaign?.name || 'this campaign'}"? Unverified and invalid addresses are skipped and listed.`, confirmLabel: 'Add to campaign' })) return;
    try {
      const res = await fetch(`/api/campaigns/${enrollCampaignId}/leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lead_ids: chosen.map((lead) => lead.id), verification_allowed: ['Valid', 'Risky'] }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(errorText(data, 'Failed to add leads'));
      setEnrollReport(data);
      dataChanged();
      onNotify?.('ok', `${data.added || 0} leads enrolled. ${data.skipped_total || 0} skipped.`);
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Unable to add leads');
    }
  };

  const openTimeline = async (lead) => {
    setTimelineLead(lead);
    setTimeline({ loading: true, events: [], enrollments: [], error: '' });
    try {
      const res = await fetch(`/api/activity?lead_id=${encodeURIComponent(lead.id)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(errorText(data, 'Failed to load activity'));
      setTimeline({ loading: false, events: data.events || [], enrollments: data.enrollments || [], error: '' });
    } catch (err) {
      setTimeline({ loading: false, events: [], enrollments: [], error: err instanceof Error ? err.message : 'Failed to load activity' });
    }
  };

  const startEdit = (lead) => {
    setEditingId(lead.id);
    setEditDraft({ ...lead });
  };

  const saveEdit = async () => {
    if (!editDraft) return;
    if (!await confirm({ title: 'Save lead changes?', description: 'Save this lead to Google Sheets now.', confirmLabel: 'Save changes' })) return;
    const saved = await saveLeadsList([editDraft]);
    if (saved) {
      setEditingId(null);
      setEditDraft(null);
    }
  };

  const handleDelete = async (id) => {
    if (!await confirm({ title: 'Remove staged lead?', description: 'This removes the lead from local staging only. Google Sheets data stays unchanged.', confirmLabel: 'Remove lead', danger: true })) return;
    setLeads((prev) => prev.filter((l) => l.id !== id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const handleDeleteSelected = async () => {
    if (selectedIds.size === 0) return;
    if (!await confirm({ title: 'Remove selected leads?', description: `Remove ${selectedIds.size} leads from local staging? Google Sheets data stays unchanged.`, confirmLabel: 'Remove selected', danger: true })) return;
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

  const handleClearSheet = async () => {
    if (!await confirm({ title: 'Clear staged leads?', description: `Remove all ${leads.length} staged leads, including unsynced edits? Google Sheets data stays unchanged.`, confirmLabel: 'Clear staging', danger: true })) return;
    setLeads([]);
    setSelectedIds(new Set());
  };

  const badgeStyle = (status) => {
    switch (status) {
      case 'Valid':
        return 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20';
      case 'Risky':
        return 'bg-amber-500/10 text-amber-600 border-amber-500/20';
      case 'Invalid':
        return 'bg-rose-500/10 text-rose-600 border-rose-500/20';
      default:
        return 'bg-[#d0d5dd]/10 text-[#667085] border-[#d0d5dd]';
    }
  };

  const allVisibleSelected =
    filteredLeads.length > 0 && filteredLeads.every((l) => selectedIds.has(l.id));

  return (
    <div aria-busy={isSyncing || isPulling || !hasHydrated} className="space-y-6">
      {isWindowDragging && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-6">
          <div className="max-w-md w-full rounded-2xl border-2 border-dashed border-blue-500 bg-[#ffffff] p-10 text-center">
            <FileSpreadsheet className="h-10 w-10 text-blue-600 mx-auto mb-3" />
            <h3 className="text-base font-semibold text-[#182230]">Drop CSV or Excel File</h3>
            <p className="mt-1 text-xs text-[#667085]">
              Release to extract rows and map columns into your staging sheet
            </p>
          </div>
        </div>
      )}

      {/* Page Header */}
      <div className="view-heading flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#182230]">Leads &amp; Sheet Sync</h2>
          <p className="text-xs text-[#667085] mt-0.5">
            Add a lead and it is saved to Google Sheets. Mark it Valid before a campaign can email it.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handlePullFromSheets}
            disabled={isSyncing || isPulling || !hasHydrated}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#eaecf0] bg-[#ffffff] px-3 py-2 text-xs font-medium text-[#475467] hover:bg-[#eaecf0] transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isPulling ? 'animate-spin' : ''}`} />
            Pull from Sheet
          </button>
          <button
            onClick={() => {
              setDroppedFile(null);
              setShowImportModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d0d5dd] bg-[#ffffff] px-3 py-2 text-xs font-medium text-[#182230] hover:bg-[#eaecf0] transition"
          >
            <Upload className="h-3.5 w-3.5 text-blue-600" />
            Upload CSV / Excel
          </button>
          <button
            onClick={() => setShowBulkModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#eaecf0] bg-[#ffffff] px-3 py-2 text-xs font-medium text-[#475467] hover:bg-[#eaecf0] transition"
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
              ? 'Saving...'
              : stats.pending > 0
                ? `Retry unsaved (${stats.pending})`
                : `Re-save all (${leads.length})`}
          </button>
        </div>
      </div>

      {/* Compact Metrics Row */}
      <div className="lead-metrics grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-[#eaecf0]/80 bg-[#ffffff] p-4">
          <div className="text-xs text-[#667085]">Staged Leads</div>
          <div className="mt-1 text-2xl font-semibold text-[#182230] font-mono">{stats.total}</div>
        </div>
        <div className="rounded-xl border border-[#eaecf0]/80 bg-[#ffffff] p-4">
          <div className="text-xs text-[#667085]">Verified Valid</div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-2xl font-semibold text-[#182230] font-mono">{stats.valid}</span>
            <span className="text-[11px] text-emerald-600">{stats.validRate}%</span>
          </div>
        </div>
        <div className="rounded-xl border border-[#eaecf0]/80 bg-[#ffffff] p-4">
          <div className="text-xs text-[#667085]">Not saved</div>
          <div className="mt-1 text-2xl font-semibold text-amber-600 font-mono">{stats.pending}</div>
        </div>
        <div className="rounded-xl border border-[#eaecf0]/80 bg-[#ffffff] p-4">
          <div className="text-xs text-[#667085]">In Google Sheet</div>
          <div className="mt-1 text-2xl font-semibold text-[#182230] font-mono">
            {sheetsStatus?.connected ? sheetsStatus.remoteRowCount : stats.synced}
          </div>
        </div>
      </div>

        {enrollReport && (
          <EnrollmentReport result={enrollReport} title="Last add to campaign" />
        )}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div
          onClick={() => quickFileRef.current?.click()}
          className="lg:col-span-4 cursor-pointer rounded-xl border border-dashed border-[#d0d5dd]/80 bg-[#ffffff]/70 p-4 flex items-center gap-3.5 hover:border-blue-500/60 hover:bg-[#ffffff] transition"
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
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#eaecf0] bg-[#f9fafb] text-blue-600">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#182230]">Upload CSV or Excel</p>
            <p className="text-[11px] text-[#667085] truncate">
              Click or drop .csv, .xlsx, .xls anywhere
            </p>
          </div>
        </div>

        <form onSubmit={handleAddLead} className="lead-quick-add lg:col-span-8">
          <div><label htmlFor="lead-name">Full name <span>*</span></label><input id="lead-name" placeholder="Alex Morgan" value={name} onChange={(e) => setName(e.target.value)} required /></div>
          <div><label htmlFor="lead-business">Company</label><input id="lead-business" placeholder="Company name" value={business} onChange={(e) => setBusiness(e.target.value)} /></div>
          <div><label htmlFor="lead-email">Email address <span>*</span></label><input id="lead-email" type="email" placeholder="alex@company.com" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
          <div><label htmlFor="lead-list">List tag</label><input id="lead-list" placeholder="e.g. SaaS founders" value={listName} onChange={(e) => setListName(e.target.value)} /></div>
          <div><label htmlFor="lead-verification">Verification</label><select id="lead-verification" value={verification} onChange={(e) => setVerification(e.target.value)}>{VERIFICATION_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}</select></div>
          <button type="submit" className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700"><Plus size={16} /> Add lead</button>
        </form>
      </div>

      {/* Staging Sheet */}
      <div className="data-panel overflow-hidden">
        <div className="p-3.5 border-b border-[#eaecf0]/80 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#98a2b3]" />
              <input
                type="text"
                placeholder="Search name, company, email, list..."
                aria-label="Search" value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-7 py-1.5 rounded-lg bg-[#f9fafb] border border-[#eaecf0] text-xs text-[#182230] placeholder:text-[#98a2b3] focus:outline-none focus:border-blue-500"
              />
              {search && (
                <button
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#98a2b3] hover:text-[#344054]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-[#eaecf0] bg-[#f9fafb] p-0.5">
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
                      ? 'bg-blue-600 text-white'
                      : 'text-[#667085] hover:text-[#344054]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg border border-[#eaecf0] bg-[#f9fafb] p-0.5">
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
                      ? 'bg-blue-600/20 text-blue-700'
                      : 'text-[#667085] hover:text-[#344054]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              onClick={handleExportCsv}
              disabled={filteredLeads.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#eaecf0] bg-[#f9fafb] px-2.5 py-1.5 text-xs text-[#475467] hover:bg-[#eaecf0] disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Export
            </button>

            {leads.length > 0 && (
              <button
                onClick={handleClearSheet}
                className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition border-[#eaecf0] bg-[#f9fafb] text-[#667085] hover:text-rose-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </button>
            )}
          </div>
        </div>

        {selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-blue-950/30 border-b border-blue-500/20 px-4 py-2 text-xs">
            <span className="text-blue-700 font-medium">{selectedIds.size} selected</span>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => markSelected('Valid')} className="rounded-lg bg-emerald-600 px-3 py-1 font-medium text-white">Mark Valid</button>
              <button type="button" onClick={() => markSelected('Risky')} className="rounded-lg bg-amber-500 px-3 py-1 font-medium text-white">Mark Risky</button>
              <select aria-label="Campaign" value={enrollCampaignId} onChange={(e) => setEnrollCampaignId(e.target.value)} className="rounded-lg border border-[#d0d5dd] bg-white px-2 py-1">
                <option value="">Add to campaign…</option>
                {campaigns.map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.name}</option>)}
              </select>
              <button type="button" onClick={handleEnrollSelected} className="rounded-lg bg-blue-600 px-3 py-1 font-medium text-white">Add</button>
              <button
                onClick={handlePushSelected}
                disabled={isSyncing || isPulling || !hasHydrated}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1 font-medium text-blue-700"
              >
                <CloudUpload className="h-3.5 w-3.5" />
                Save selected
              </button>
              <button
                onClick={handleDeleteSelected}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-100/50 px-3 py-1 font-medium text-rose-700 hover:bg-rose-900/50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#f2f4f7]/60 text-[#667085] border-b border-[#eaecf0]/80 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 pl-4 pr-2 w-9">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    className="rounded border-[#d0d5dd] accent-blue-500 cursor-pointer"
                  />
                </th>
                <th className="py-3 px-4 font-medium">Name</th>
                <th className="py-3 px-4 font-medium">Business</th>
                <th className="py-3 px-4 font-medium">Email</th>
                <th className="py-3 px-4 font-medium">List</th>
                <th className="py-3 px-4 font-medium">Verification</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium">Google Sheets</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eaecf0]/60">
              {filteredLeads.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-14 text-center text-[#98a2b3]">
                    {leads.length === 0
                      ? 'No leads staged yet. Upload a CSV/Excel file, paste CSV rows, or pull existing leads from your Google Sheet.'
                      : 'No leads match your current filters.'}
                  </td>
                </tr>
              ) : (
                pagedLeads.map((lead, idx) => {
                  const isEditing = editingId === lead.id && editDraft;
                  return (
                    <tr key={`${lead.id}-${idx}`} className="group hover:bg-[#f2f4f7]/40">
                      <td className="py-3 pl-4 pr-2">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(lead.id)}
                          onChange={() => toggleRowSelect(lead.id)}
                          className="rounded border-[#d0d5dd] accent-blue-500 cursor-pointer"
                        />
                      </td>
                      <td className="py-3 px-4 font-medium text-[#182230]">
                        {isEditing ? (
                          <input
                            value={editDraft.name}
                            onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                            className="w-full px-2 py-1 bg-[#f9fafb] border border-[#d0d5dd] rounded text-[#182230]"
                          />
                        ) : (
                          lead.name
                        )}
                      </td>
                      <td className="py-3 px-4 text-[#475467]">
                        {isEditing ? (
                          <input
                            value={editDraft.business}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, business: e.target.value })
                            }
                            className="w-full px-2 py-1 bg-[#f9fafb] border border-[#d0d5dd] rounded text-[#182230]"
                          />
                        ) : (
                          lead.business || '—'
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#475467]">
                        {isEditing ? (
                          <input
                            value={editDraft.email}
                            onChange={(e) => setEditDraft({ ...editDraft, email: e.target.value })}
                            className="w-full px-2 py-1 bg-[#f9fafb] border border-[#d0d5dd] rounded text-[#182230]"
                          />
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <span className="truncate max-w-[200px]">{lead.email || '—'}</span>
                            {lead.email && (
                              <button
                                onClick={() => handleCopyEmail(lead)}
                                className="opacity-0 group-hover:opacity-100 text-[#98a2b3] hover:text-[#344054]"
                              >
                                {copiedId === lead.id ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-[#667085]">
                        {isEditing ? (
                          <input
                            value={editDraft.list_name || ''}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, list_name: e.target.value })
                            }
                            className="w-24 px-2 py-1 bg-[#f9fafb] border border-[#d0d5dd] rounded text-[#182230]"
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
                            className="px-2 py-1 bg-[#f9fafb] border border-[#d0d5dd] rounded text-[#344054]"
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
                      <td className="py-3 px-4 text-[11px] capitalize text-[#344054]">{lead.outreach_status || 'new'}</td>
                      <td className="py-3 px-4">
                        {lead.synced ? (
                          <span className="inline-flex items-center gap-1 text-emerald-600 text-[11px]">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Saved{lead.syncedAt ? ` · ${formatShortTime(lead.syncedAt)}` : ''}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-600 text-[11px]" title={lead.saveError || 'Not saved'}>
                            <Clock className="h-3 w-3" />
                            {lead.saveError ? 'Save failed' : 'Not saved'}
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
                              className="px-2 py-1 rounded bg-[#eaecf0] text-[#475467]"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              onClick={() => openTimeline(lead)}
                              title="Activity"
                              className="p-1.5 rounded text-[#667085] hover:bg-[#eaecf0] hover:text-[#182230]"
                            >
                              <History className="h-3.5 w-3.5" />
                            </button>
                            {!lead.synced && (
                              <button
                                onClick={() => saveLeadsList([lead])}
                                disabled={isSyncing || isPulling || !hasHydrated}
                                title="Save to Google Sheets"
                                className="p-1.5 rounded text-blue-600 hover:bg-blue-500/10"
                              >
                                <Send className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              onClick={() => startEdit(lead)}
                              className="p-1.5 rounded text-[#667085] hover:bg-[#eaecf0] hover:text-[#182230]"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={() => handleDelete(lead.id)}
                              className="p-1.5 rounded text-[#98a2b3] hover:bg-rose-100/60 hover:text-rose-600"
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
        <div className="flex items-center justify-between px-4 py-3 text-xs text-[#667085]">
          <span>{filteredLeads.length} leads</span>
          <div className="flex items-center gap-2">
            <button type="button" disabled={currentLeadPage <= 1} onClick={() => setLeadPage((page) => Math.max(1, page - 1))} className="rounded border border-[#eaecf0] px-2 py-1 disabled:opacity-40">Previous</button>
            <span>Page {currentLeadPage} of {leadPageCount}</span>
            <button type="button" disabled={currentLeadPage >= leadPageCount} onClick={() => setLeadPage((page) => page + 1)} className="rounded border border-[#eaecf0] px-2 py-1 disabled:opacity-40">Next</button>
          </div>
        </div>
      </div>

      {timelineLead && (
        <div className="rounded-xl border border-[#eaecf0] bg-white p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[#182230]">{timelineLead.name || timelineLead.email}</h3>
              <p className="text-[11px] text-[#667085]">Every send, skip, reply, bounce, and unsubscribe for this lead.</p>
            </div>
            <button type="button" onClick={() => setTimelineLead(null)} className="text-xs text-[#667085]">Close</button>
          </div>
          {timeline.loading ? <p className="text-xs text-[#667085]">Loading activity…</p> : timeline.error ? <p className="text-xs text-rose-700">{timeline.error}</p> : (
            <>
              <div className="space-y-1 text-xs text-[#475467]">
                {timeline.enrollments.length === 0 ? <p>Not enrolled in a campaign yet.</p> : timeline.enrollments.map((row) => (
                  <p key={row.id}>{row.campaign_name || 'Campaign'} · step {row.current_step || 0} · {row.status}{row.next_send_at ? ` · next ${new Date(row.next_send_at).toLocaleString()}` : ''}{row.last_sent_at ? ` · last sent ${new Date(row.last_sent_at).toLocaleString()}` : ''}{row.skip_reason ? ` · ${row.skip_reason}` : ''}</p>
                ))}
              </div>
              <div className="divide-y divide-[#eaecf0]">
                {timeline.events.length === 0 ? <p className="text-xs text-[#98a2b3]">No events yet.</p> : timeline.events.map((event) => (
                  <div key={event.id} className="py-2 text-xs">
                    <div className="font-medium text-[#182230]">{event.event_type} · step {event.step_number || 1} · {event.campaign_name}</div>
                    <div className="text-[#667085]">{event.created_at ? new Date(event.created_at).toLocaleString() : ''}{event.inbox_email ? ` · ${event.inbox_email}` : ''}{event.note ? ` · ${event.note}` : ''}</div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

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
