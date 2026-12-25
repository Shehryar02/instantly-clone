'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  History,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Users,
} from 'lucide-react';
import { useConfirm } from '@/components/ConfirmationProvider';
import { errorText, fetchWithTimeout as fetch } from '@/lib/api/client';
import { useUrlParam } from '@/lib/url-state';
import { useNewRowIds } from '@/lib/motion';
import { VERIFICATION_OPTIONS, leadsToCsv } from '@/lib/spreadsheet';
import { dataChanged } from '@/components/useResource';
import RequestError from '@/components/RequestError';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Tabs from '@/components/ui/Tabs';
import DataTable from '@/components/ui/DataTable';
import Drawer from '@/components/ui/Drawer';
import EmptyState from '@/components/ui/EmptyState';
import { Field, Input, Select } from '@/components/ui/FormControls';
import { LeadsSkeleton, useDelayedLoading } from '@/components/ui/Skeleton';
import { runWithToast } from '@/components/ui/Toast';
import ImportFileModal from './ImportFileModal';
import BulkPasteModal from './BulkPasteModal';

function verificationTone(status) {
  switch (String(status || '').toLowerCase()) {
    case 'valid': return 'green';
    case 'risky': return 'amber';
    case 'invalid': return 'rose';
    default: return 'neutral';
  }
}

export default function LeadsView({ onNotify }) {
  const confirm = useConfirm();
  const [leads, setLeads] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const showSkeleton = useDelayedLoading(loading && leads.length === 0, 150);
  const newLeadIds = useNewRowIds(leads, (l) => l.id, loading);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useUrlParam('verification', 'ALL', {
    allowedValues: ['ALL', ...VERIFICATION_OPTIONS],
  });
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [enrollCampaignId, setEnrollCampaignId] = useState('');
  const [enrolling, setEnrolling] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  // Quick-add form
  const [name, setName] = useState('');
  const [business, setBusiness] = useState('');
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [listName, setListName] = useState('');
  const [verification, setVerification] = useState('Unverified');
  const [adding, setAdding] = useState(false);

  // Modals
  const [showImportModal, setShowImportModal] = useState(false);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [timelineLead, setTimelineLead] = useState(null);
  const [timeline, setTimeline] = useState({ loading: false, events: [], error: '' });

  const loadRemoteLeads = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [leadsRes, campaignsRes] = await Promise.all([
        fetch('/api/leads'),
        fetch('/api/campaigns'),
      ]);
      const [leadsData, campaignsData] = await Promise.all([
        leadsRes.json().catch(() => ({})),
        campaignsRes.json().catch(() => ({})),
      ]);
      if (!leadsRes.ok) {
        throw new Error(errorText(leadsData, 'Could not load leads.'));
      }
      setLeads(leadsData.leads || []);
      if (campaignsRes.ok) setCampaigns(campaignsData.campaigns || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load leads.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => { if (active) loadRemoteLeads(); });
    const onChange = () => loadRemoteLeads();
    window.addEventListener('outreach:data-changed', onChange);
    return () => {
      active = false;
      window.removeEventListener('outreach:data-changed', onChange);
    };
  }, [loadRemoteLeads]);

  const existingEmails = useMemo(
    () => new Set(leads.map((l) => String(l.email || '').toLowerCase())),
    [leads]
  );

  const saveLeadsBatch = async (newLeads, label = 'Saving leads…') => {
    await runWithToast(
      label,
      async () => {
        const res = await fetch('/api/leads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ leads: newLeads }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(errorText(data, 'Could not save leads.'));
        dataChanged();
        return data;
      },
      `Saved ${newLeads.length} lead${newLeads.length === 1 ? '' : 's'}.`
    );
  };

  const handleQuickAdd = async (e) => {
    e.preventDefault();
    const cleaned = email.trim().toLowerCase();
    if (!cleaned || !cleaned.includes('@')) {
      setEmailError('Enter a valid email address.');
      return;
    }
    if (existingEmails.has(cleaned)) {
      setEmailError('This email address is already in your leads list.');
      return;
    }
    setEmailError('');
    setAdding(true);
    try {
      await saveLeadsBatch(
        [
          {
            id: crypto.randomUUID(),
            name: name.trim(),
            business: business.trim(),
            email: cleaned,
            list_name: listName.trim(),
            verification,
            source: 'Manual',
          },
        ],
        'Adding lead…'
      );
      setName('');
      setBusiness('');
      setEmail('');
      setListName('');
    } finally {
      setAdding(false);
    }
  };

  const handleDeleteLead = async (lead) => {
    const approved = await confirm({
      title: 'Delete lead?',
      description: `Remove ${lead.email} from your workspace? This cannot be undone.`,
      confirmLabel: 'Delete lead',
      danger: true,
    });
    if (!approved) return;

    await runWithToast(
      'Deleting lead…',
      async () => {
        const res = await fetch(`/api/leads?id=${encodeURIComponent(lead.id)}`, {
          method: 'DELETE',
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(errorText(data, 'Could not delete lead.'));
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(lead.id);
          return next;
        });
        dataChanged();
      },
      `Deleted ${lead.email}.`
    );
  };

  const handleEnrollSelected = async () => {
    if (!enrollCampaignId || selectedIds.size === 0) return;
    setEnrolling(true);
    try {
      await runWithToast(
        'Enrolling selected leads…',
        async () => {
          const res = await fetch(`/api/campaigns/${enrollCampaignId}/leads`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ lead_ids: Array.from(selectedIds) }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(errorText(data, 'Could not enroll leads.'));
          setSelectedIds(new Set());
          dataChanged();
          return data;
        },
        (data) => `Enrolled ${data.enrolled_count || 0} lead(s); skipped ${data.skipped_count || 0}.`
      );
    } finally {
      setEnrolling(false);
    }
  };

  const openTimeline = async (lead) => {
    setTimelineLead(lead);
    setTimeline({ loading: true, events: [], error: '' });
    try {
      const res = await fetch(`/api/activity?lead_id=${encodeURIComponent(lead.id)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(errorText(data, 'Could not load activity.'));
      setTimeline({ loading: false, events: data.events || [], error: '' });
    } catch (err) {
      setTimeline({
        loading: false,
        events: [],
        error: err instanceof Error ? err.message : 'Could not load activity.',
      });
    }
  };

  const statusCounts = useMemo(() => {
    const map = { ALL: leads.length };
    for (const l of leads) {
      const st = l.verification || 'Unverified';
      map[st] = (map[st] || 0) + 1;
    }
    return map;
  }, [leads]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (filterStatus !== 'ALL' && (l.verification || 'Unverified') !== filterStatus) return false;
      if (!q) return true;
      return (
        String(l.name || '').toLowerCase().includes(q) ||
        String(l.business || '').toLowerCase().includes(q) ||
        String(l.email || '').toLowerCase().includes(q) ||
        String(l.list_name || '').toLowerCase().includes(q)
      );
    });
  }, [leads, search, filterStatus]);

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    const count = selectedIds.size;
    const approved = await confirm({
      title: `Delete ${count} selected lead${count === 1 ? '' : 's'}?`,
      description: 'Leads with send history or in launched campaigns will be kept to preserve analytics. Add contacts to Suppression to stop emailing them.',
      confirmLabel: `Delete ${count} lead${count === 1 ? '' : 's'}`,
      danger: true,
    });
    if (!approved) return;

    setBulkDeleting(true);
    try {
      await runWithToast(
        `Deleting ${count} lead${count === 1 ? '' : 's'}…`,
        async () => {
          const res = await fetch('/api/leads', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: Array.from(selectedIds) }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(errorText(data, 'Could not delete selected leads.'));
          const deletedSet = new Set(data.deleted_ids || []);
          setSelectedIds((prev) => {
            const next = new Set(prev);
            for (const id of deletedSet) next.delete(id);
            return next;
          });
          dataChanged();
          return data;
        },
        (data) => {
          const del = Number(data?.deleted_count ?? count);
          const blk = Number(data?.blocked_count ?? 0);
          if (blk > 0) {
            return `Deleted ${del} lead${del === 1 ? '' : 's'}; ${blk} blocked (have send history or belong to a launched campaign — add to Suppression to stop emailing).`;
          }
          return `Deleted ${del} lead${del === 1 ? '' : 's'}.`;
        }
      );
    } finally {
      setBulkDeleting(false);
    }
  };

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleExportCsv = () => {
    const csv = leadsToCsv(filtered);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'outreachflow-leads.csv';
    a.click();
    URL.revokeObjectURL(url);
    onNotify?.('ok', `Exported ${filtered.length} lead(s) to CSV.`);
  };

  const tabs = [
    { value: 'ALL', label: 'All', count: statusCounts.ALL || 0 },
    ...VERIFICATION_OPTIONS.map((opt) => ({
      value: opt,
      label: opt,
      count: statusCounts[opt] || 0,
    })),
  ];

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((l) => selectedIds.has(l.id));

  const toggleSelectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const l of filtered) next.delete(l.id);
      } else {
        for (const l of filtered) next.add(l.id);
      }
      return next;
    });
  };

  const columns = [
    {
      key: 'select',
      header: (
        <input
          type="checkbox"
          aria-label="Select all leads"
          checked={allFilteredSelected}
          onChange={toggleSelectAllFiltered}
          className="h-4 w-4 rounded border-[#cbd5e1]"
        />
      ),
      render: (lead) => (
        <input
          type="checkbox"
          aria-label={`Select ${lead.email}`}
          checked={selectedIds.has(lead.id)}
          onChange={() => toggleSelect(lead.id)}
          className="h-4 w-4 rounded border-[#cbd5e1]"
        />
      ),
    },
    {
      key: 'lead',
      header: 'Lead',
      className: 'min-w-[180px]',
      render: (lead) => (
        <div className="min-w-0">
          <div className="font-semibold text-[#0f172a]">{lead.name || '—'}</div>
          <div className="text-[12px] text-[#475569] [overflow-wrap:anywhere]">{lead.email}</div>
        </div>
      ),
    },
    {
      key: 'business',
      header: 'Company',
      render: (lead) => <span className="text-[#334155]">{lead.business || '—'}</span>,
    },
    {
      key: 'list',
      header: 'List',
      render: (lead) => <span className="text-[13px] text-[#475569]">{lead.list_name || '—'}</span>,
    },
    {
      key: 'status',
      header: 'Verification',
      render: (lead) => (
        <Badge tone={verificationTone(lead.verification)}>
          {lead.verification || 'Unverified'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (lead) => (
        <div className="flex items-center justify-end gap-1">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => openTimeline(lead)}
            aria-label={`View activity for ${lead.email}`}
            title="Activity timeline"
          >
            <History className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => handleDeleteLead(lead)}
            aria-label={`Delete ${lead.email}`}
            title="Delete lead"
            className="hover:!text-[#be123c] hover:!bg-[#fff1f2]"
          >
            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6 min-w-0">
      <PageHeader
        title="Leads"
        description="Import CSV or Excel lists, deduplicate addresses, and enroll verified contacts into campaigns."
        secondaryActions={
          <>
            <Button variant="secondary" onClick={loadRemoteLeads} loading={loading}>
              <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              Refresh
            </Button>
            <Button variant="secondary" onClick={() => setShowBulkModal(true)}>
              <ClipboardPaste className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              Bulk Paste
            </Button>
            <Button variant="secondary" disabled={filtered.length === 0} onClick={handleExportCsv}>
              <Download className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              Export CSV
            </Button>
          </>
        }
        primaryAction={
          <Button variant="primary" onClick={() => setShowImportModal(true)}>
            <FileSpreadsheet className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            Import CSV / Excel
          </Button>
        }
      />

      <RequestError error={error} onRetry={loadRemoteLeads} />

      {/* Quick-Add Lead Form */}
      <form
        onSubmit={handleQuickAdd}
        className="rounded-[12px] border border-[#e2e8f0] bg-white p-5 space-y-4"
        noValidate
      >
        <div className="text-[15px] font-semibold text-[#0f172a]">Add a lead</div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-5">
          <Field label="Email" htmlFor="lead-email" error={emailError} required>
            <Input
              id="lead-email"
              type="email"
              placeholder="name@company.com"
              value={email}
              error={Boolean(emailError)}
              onChange={(e) => {
                setEmail(e.target.value);
                if (emailError) setEmailError('');
              }}
            />
          </Field>
          <Field label="Name" htmlFor="lead-name">
            <Input id="lead-name" placeholder="Maya Chen" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Company" htmlFor="lead-biz">
            <Input id="lead-biz" placeholder="Northwind Logistics" value={business} onChange={(e) => setBusiness(e.target.value)} />
          </Field>
          <Field label="List" htmlFor="lead-list">
            <Input id="lead-list" placeholder="Q1 Prospects" value={listName} onChange={(e) => setListName(e.target.value)} />
          </Field>
          <Field label="Verification" htmlFor="lead-ver">
            <Select id="lead-ver" value={verification} onChange={(e) => setVerification(e.target.value)}>
              {VERIFICATION_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="flex justify-end">
          <Button type="submit" variant="primary" loading={adding}>
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            Add lead
          </Button>
        </div>
      </form>

      {/* Bulk Enroll Bar */}
      {selectedIds.size > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#c7d7fe] bg-[#eff4ff] px-4 py-3">
          <span className="text-[14px] font-semibold text-[#155eef]">
            {selectedIds.size} lead{selectedIds.size === 1 ? '' : 's'} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Choose campaign"
              value={enrollCampaignId}
              onChange={(e) => setEnrollCampaignId(e.target.value)}
              className="!w-auto min-w-[200px]"
            >
              <option value="">Select campaign…</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
            <Button
              variant="primary"
              size="sm"
              disabled={!enrollCampaignId || bulkDeleting}
              loading={enrolling}
              onClick={handleEnrollSelected}
            >
              <Send className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Enroll
            </Button>
            <Button
              variant="danger-outline"
              size="sm"
              disabled={enrolling}
              loading={bulkDeleting}
              onClick={handleBulkDelete}
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Delete selected
            </Button>
          </div>
        </div>
      ) : null}

      <Tabs items={tabs} value={filterStatus} onChange={setFilterStatus} ariaLabel="Filter leads by verification" />

      {loading && leads.length === 0 ? (
        showSkeleton ? <LeadsSkeleton rows={6} /> : <div className="min-h-[280px]" aria-busy="true" />
      ) : (
        <div className="of-content-reveal">
        <DataTable
          rows={filtered}
          columns={columns}
          newRowIds={newLeadIds}
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search name, email, company, or list…"
          renderMobileCard={(lead) => (
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <label className="flex items-start gap-2.5 min-w-0 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedIds.has(lead.id)}
                    onChange={() => toggleSelect(lead.id)}
                    className="mt-1 h-4 w-4 rounded border-[#cbd5e1]"
                  />
                  <div className="min-w-0">
                    <div className="text-[14px] font-semibold text-[#0f172a]">{lead.name || 'Unnamed'}</div>
                    <div className="text-[13px] text-[#475569] [overflow-wrap:anywhere]">{lead.email}</div>
                  </div>
                </label>
                <Badge tone={verificationTone(lead.verification)}>
                  {lead.verification || 'Unverified'}
                </Badge>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#64748b]">
                <span>{[lead.business, lead.list_name].filter(Boolean).join(' · ') || 'No list'}</span>
                <div className="flex items-center gap-1">
                  <Button size="sm" variant="secondary" onClick={() => openTimeline(lead)}>
                    Activity
                  </Button>
                  <Button size="sm" variant="danger-outline" onClick={() => handleDeleteLead(lead)}>
                    Delete
                  </Button>
                </div>
              </div>
            </div>
          )}
          emptyState={
            <EmptyState
              bare
              icon={Users}
              title={leads.length === 0 ? 'No leads yet' : 'No matching leads'}
              description="Import a CSV/Excel spreadsheet, paste contacts in bulk, or add a lead above."
              action={
                leads.length === 0 ? (
                  <Button variant="primary" onClick={() => setShowImportModal(true)}>
                    <FileSpreadsheet className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    Import CSV / Excel
                  </Button>
                ) : null
              }
            />
          }
        />
        </div>
      )}

      <ImportFileModal
        isOpen={showImportModal}
        onClose={() => setShowImportModal(false)}
        existingEmails={existingEmails}
        onImportLeads={(imported) => saveLeadsBatch(imported, 'Importing leads…')}
      />

      <BulkPasteModal
        isOpen={showBulkModal}
        onClose={() => setShowBulkModal(false)}
        onImport={(imported) => saveLeadsBatch(imported, 'Saving pasted leads…')}
      />

      {/* Lead History Right Side Drawer (420px desktop, full width mobile) */}
      <Drawer
        open={Boolean(timelineLead)}
        onOpenChange={(next) => {
          if (!next) setTimelineLead(null);
        }}
        side="right"
        title={timelineLead?.name || 'Lead history'}
        description={timelineLead?.email || ''}
        footer={
          <Button variant="secondary" onClick={() => setTimelineLead(null)}>
            Close
          </Button>
        }
      >
        <div className="p-5">
          {timeline.error ? (
            <RequestError error={timeline.error} />
          ) : timeline.loading ? (
            <LeadsSkeleton rows={3} />
          ) : timeline.events.length === 0 ? (
            <EmptyState
              icon={History}
              title="No activity recorded"
              description="Sends, replies, bounces, and suppression events for this contact will appear here."
            />
          ) : (
            <ol className="relative ml-2 border-l border-[#e2e8f0] space-y-5 pl-5">
              {timeline.events.map((ev) => (
                <li key={ev.id} className="relative space-y-1">
                  <span
                    className={`absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white ${
                      ev.event_type === 'replied'
                        ? 'bg-[#047857]'
                        : ev.event_type === 'bounced' || ev.event_type === 'failed'
                          ? 'bg-[#be123c]'
                          : ev.event_type === 'unsubscribed'
                            ? 'bg-[#d97706]'
                            : 'bg-[#155eef]'
                    }`}
                  />
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone={ev.event_type === 'replied' ? 'green' : ev.event_type === 'bounced' ? 'rose' : 'blue'}>
                      {ev.event_type}
                    </Badge>
                    <time className="text-[11px] text-[#64748b] tabular-nums">
                      {ev.created_at ? new Date(ev.created_at).toLocaleString() : ''}
                    </time>
                  </div>
                  <div className="text-[13px] font-semibold text-[#0f172a]">
                    {ev.campaign_name || 'Campaign event'}
                    {ev.step_number ? ` · Step ${ev.step_number}` : ''}
                  </div>
                  {ev.note ? <p className="text-[12px] text-[#475569]">{ev.note}</p> : null}
                </li>
              ))}
            </ol>
          )}
        </div>
      </Drawer>
    </div>
  );
}
