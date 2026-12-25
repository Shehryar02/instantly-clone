'use client';

import React, { useMemo, useState } from 'react';
import { Download, Plus, RefreshCw, ShieldBan, Trash2 } from 'lucide-react';
import { useConfirm } from '@/components/ConfirmationProvider';
import { errorText, fetchWithTimeout as fetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';
import { useUrlParam } from '@/lib/url-state';
import { useNewRowIds } from '@/lib/motion';
import useResource, { dataChanged, useAction } from '@/components/useResource';
import { downloadSuppressionExcel } from '@/lib/spreadsheet';
import RequestError from '@/components/RequestError';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Tabs from '@/components/ui/Tabs';
import DataTable from '@/components/ui/DataTable';
import Modal from '@/components/ui/Modal';
import EmptyState from '@/components/ui/EmptyState';
import { Field, Input, Select } from '@/components/ui/FormControls';
import { SuppressionSkeleton, useDelayedLoading } from '@/components/ui/Skeleton';
import { runWithToast } from '@/components/ui/Toast';

const REASON_META = {
  warm_lead: { label: 'Warm Lead', tone: 'green' },
  bounced: { label: 'Bounced', tone: 'rose' },
  unsubscribed: { label: 'Unsubscribed', tone: 'amber' },
  negative_reply: { label: 'Negative Reply', tone: 'rose' },
  manual: { label: 'Manual', tone: 'neutral' },
};

export default function SuppressionView({ onNotify }) {
  const confirm = useConfirm();
  const { data: list, loading, isFetching, error, refresh: loadList } = useResource('/api/suppression', 'suppression_list', {
    queryKey: queryKeys.suppression(),
  });
  const showSkeleton = useDelayedLoading(loading && list.length === 0, 150);
  const newSuppressionIds = useNewRowIds(list, (item) => item.id, loading);
  const { pending, run } = useAction(onNotify);
  const [search, setSearch] = useState('');
  const [reasonFilter, setReasonFilter] = useUrlParam('reason', 'ALL', {
    allowedValues: ['ALL', 'warm_lead', 'bounced', 'unsubscribed', 'negative_reply', 'manual'],
  });
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [reason, setReason] = useState('manual');
  const [details, setDetails] = useState('');
  const [adding, setAdding] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);

  const handleAdd = async (e) => {
    e.preventDefault();
    const cleaned = email.trim().toLowerCase();
    if (!cleaned || !cleaned.includes('@')) {
      setEmailError('Enter a valid email address.');
      return;
    }
    if (list.some((item) => String(item.email || '').toLowerCase() === cleaned)) {
      setEmailError('This email address is already on the suppression list.');
      return;
    }
    setEmailError('');

    const approved = await confirm({
      title: 'Suppress this email?',
      description: `${cleaned} will be blocked from all future outreach campaigns and test sends.`,
      confirmLabel: 'Suppress email',
    });
    if (!approved) return;

    setAdding(true);
    return run('add-suppression', async () => {
      try {
        await runWithToast(
          'Adding to suppression list…',
          async () => {
            const res = await fetch('/api/suppression', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ email: cleaned, reason, details }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(errorText(data, 'Could not add email to suppression list.'));
            setEmail('');
            setDetails('');
            setShowAddModal(false);
            dataChanged();
            return data;
          },
          (data) =>
            data.already_suppressed
              ? `${cleaned} is already suppressed.`
              : `Added ${cleaned} to the suppression list.`
        );
      } finally {
        setAdding(false);
      }
    });
  };

  const handleRemove = async (item) => {
    const approved = await confirm({
      title: 'Remove from suppression?',
      description: `${item.email} will become eligible for future outreach again. Confirm that this recipient may be contacted.`,
      confirmLabel: 'Remove suppression',
      danger: true,
    });
    if (!approved) return;

    return run(`remove:${item.id}`, async () => {
      await runWithToast(
        'Removing entry…',
        async () => {
          const res = await fetch(`/api/suppression?id=${encodeURIComponent(item.id)}`, {
            method: 'DELETE',
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(errorText(data, 'Could not remove suppression entry.'));
          dataChanged();
        },
        `Removed ${item.email} from suppression.`
      );
    });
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

  const tabs = [
    { value: 'ALL', label: 'All', count: counts.ALL || 0 },
    { value: 'warm_lead', label: 'Warm Leads', count: counts.warm_lead || 0 },
    { value: 'bounced', label: 'Bounced', count: counts.bounced || 0 },
    { value: 'unsubscribed', label: 'Unsubscribed', count: counts.unsubscribed || 0 },
    { value: 'negative_reply', label: 'Negative Reply', count: counts.negative_reply || 0 },
    { value: 'manual', label: 'Manual', count: counts.manual || 0 },
  ];

  const columns = [
    {
      key: 'email',
      header: 'Email',
      className: 'min-w-[200px]',
      render: (item) => (
        <div className="min-w-0">
          <div className="font-semibold text-[#0f172a] [overflow-wrap:anywhere]">{item.email}</div>
          {item.lead_name || item.lead_business ? (
            <div className="text-[12px] text-[#475569]">
              {[item.lead_name, item.lead_business].filter(Boolean).join(' · ')}
            </div>
          ) : null}
        </div>
      ),
    },
    {
      key: 'reason',
      header: 'Category',
      render: (item) => {
        const meta = REASON_META[item.reason] || REASON_META.manual;
        return <Badge tone={meta.tone}>{meta.label}</Badge>;
      },
    },
    {
      key: 'details',
      header: 'Details',
      render: (item) => (
        <span className="block max-w-[180px] lg:max-w-[280px] truncate text-[13px] text-[#475569]" title={item.details || ''}>
          {item.details || '—'}
        </span>
      ),
    },
    {
      key: 'created_at',
      header: 'Added',
      align: 'right',
      render: (item) => (
        <span className="text-[12px] text-[#475569] whitespace-nowrap">
          {item.created_at ? new Date(item.created_at).toLocaleDateString() : '—'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (item) => (
        <Button
          size="sm"
          variant="ghost"
          disabled={Boolean(pending)}
          onClick={() => handleRemove(item)}
          aria-label={`Remove ${item.email}`}
          className="hover:!text-[#be123c] hover:!bg-[#fff1f2]"
        >
          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          Remove
        </Button>
      ),
    },
  ];

  const warmLeads = useMemo(() => list.filter((item) => item.reason === 'warm_lead'), [list]);

  return (
    <div className="space-y-6 min-w-0">
      <PageHeader
        title="Suppression"
        description="Addresses blocked across all campaigns, enrollments, and test sends."
        secondaryActions={
          <>
            <Button variant="secondary" onClick={loadList} loading={isFetching}>
              <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              Refresh
            </Button>
            <Button
              variant="secondary"
              disabled={warmLeads.length === 0}
              onClick={() => downloadSuppressionExcel(warmLeads)}
            >
              <Download className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              Export Warm Leads ({warmLeads.length})
            </Button>
            <Button
              variant="secondary"
              disabled={filtered.length === 0}
              onClick={() => downloadSuppressionExcel(filtered)}
            >
              <Download className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              Export Excel
            </Button>
          </>
        }
        primaryAction={
          <Button variant="primary" onClick={() => setShowAddModal(true)}>
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            Add to suppression
          </Button>
        }
      />

      <RequestError error={error} onRetry={loadList} />

      <Modal
        open={showAddModal}
        onOpenChange={(next) => {
          setShowAddModal(next);
          if (!next) setEmailError('');
        }}
        title="Add to suppression"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowAddModal(false)} disabled={adding}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleAdd} loading={adding}>
              Save
            </Button>
          </>
        }
      >
        <form onSubmit={handleAdd} className="space-y-4" noValidate>
          <Field label="Email address" htmlFor="suppress-email" error={emailError} required>
            <Input
              id="suppress-email"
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
          <Field label="Reason" htmlFor="suppress-reason">
            <Select id="suppress-reason" value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="manual">Manual block</option>
              <option value="unsubscribed">Unsubscribed</option>
              <option value="bounced">Bounced</option>
              <option value="negative_reply">Negative reply</option>
              <option value="warm_lead">Warm lead</option>
            </Select>
          </Field>
          <Field label="Note (optional)" htmlFor="suppress-details">
            <Input
              id="suppress-details"
              type="text"
              placeholder="Why this contact should not be emailed"
              value={details}
              onChange={(e) => setDetails(e.target.value)}
            />
          </Field>
        </form>
      </Modal>

      <Tabs items={tabs} value={reasonFilter} onChange={setReasonFilter} ariaLabel="Filter suppression by category" />

      {loading && list.length === 0 ? (
        showSkeleton ? <SuppressionSkeleton rows={5} /> : <div className="min-h-[280px]" aria-busy="true" />
      ) : (
        <div className="of-content-reveal">
        <DataTable
          rows={filtered}
          columns={columns}
          newRowIds={newSuppressionIds}
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search email, name, or note…"
          renderMobileCard={(item) => {
            const meta = REASON_META[item.reason] || REASON_META.manual;
            return (
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold text-[14px] text-[#0f172a] [overflow-wrap:anywhere]">{item.email}</div>
                  <Badge tone={meta.tone}>{meta.label}</Badge>
                </div>
                {item.details ? <p className="text-[13px] text-[#475569]">{item.details}</p> : null}
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[12px] text-[#64748b]">
                    {item.created_at ? new Date(item.created_at).toLocaleDateString() : ''}
                  </span>
                  <Button
                    size="sm"
                    variant="danger-outline"
                    disabled={Boolean(pending)}
                    onClick={() => handleRemove(item)}
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    Remove
                  </Button>
                </div>
              </div>
            );
          }}
          emptyState={
            <EmptyState
              bare
              icon={ShieldBan}
              title={list.length === 0 ? 'Suppression list is empty' : 'No matching suppressed addresses'}
              description="Unsubscribes, hard bounces, warm replies, and manual blocks will appear here."
            />
          }
        />
        </div>
      )}
    </div>
  );
}
