'use client';

import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Flame,
  Mail,
  Pause,
  Play,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useConfirm } from '@/components/ConfirmationProvider';
import { errorText, fetchWithTimeout as fetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';
import { useNewRowIds } from '@/lib/motion';
import useResource, { dataChanged, useAction } from '@/components/useResource';
import RequestError from '@/components/RequestError';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Modal from '@/components/ui/Modal';
import EmptyState from '@/components/ui/EmptyState';
import { Field, Input, Select } from '@/components/ui/FormControls';
import { CardsSkeleton, useDelayedLoading } from '@/components/ui/Skeleton';
import { runWithToast } from '@/components/ui/Toast';

const EMPTY_FORM = {
  email: '',
  display_name: '',
  provider: 'smtp_imap',
  daily_cap: 30,
  hourly_cap: 10,
  timezone: 'UTC',
  warmup_enabled: true,
  warmup_start_cap: 5,
  warmup_increment_per_day: 3,
  smtp_host: '',
  smtp_port: 587,
  smtp_security: 'starttls',
  smtp_user: '',
  smtp_pass: '',
  imap_host: '',
  imap_port: 993,
  imap_security: 'ssl_tls',
  imap_user: '',
  imap_pass: '',
  client_id: '',
  client_secret: '',
  refresh_token: '',
};

export default function InboxesView({ onNotify }) {
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const inboxesKey = queryKeys.inboxes();
  const { data: inboxes, loading, isFetching, error, refresh: loadInboxes } = useResource('/api/inboxes', 'inboxes', {
    queryKey: inboxesKey,
    refetchInterval: 30_000,
  });
  const showSkeleton = useDelayedLoading(loading && inboxes.length === 0, 150);
  const newInboxIds = useNewRowIds(inboxes, (i) => i.id, loading);
  const { pending, run } = useAction(onNotify);

  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState('');
  const [testingForm, setTestingForm] = useState(false);
  const [testResult, setTestResult] = useState({ status: 'idle', message: '', dns: null });
  const [dnsByInboxId, setDnsByInboxId] = useState({});
  const [showSmtpPass, setShowSmtpPass] = useState(false);
  const [showImapPass, setShowImapPass] = useState(false);
  const [showGmailAdvanced, setShowGmailAdvanced] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState({});

  // Edit inbox limits modal (480px)
  const [limitsInbox, setLimitsInbox] = useState(null);
  const [limitsForm, setLimitsForm] = useState({ daily_cap: 30, hourly_cap: 10, warmup_enabled: true });
  const [savingLimits, setSavingLimits] = useState(false);

  const updateForm = (patch) => {
    setForm((prev) => ({ ...prev, ...patch }));
    if (testResult.status !== 'idle') {
      setTestResult({ status: 'idle', message: '', dns: null });
    }
  };

  const toggleStatusMutation = useMutation({
    mutationFn: async ({ inbox, nextStatus }) => {
      const res = await fetch('/api/inboxes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: inbox.id,
          status: nextStatus,
          pause_reason: nextStatus === 'paused' ? 'Paused manually' : '',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(errorText(data, 'Could not update mailbox.'));
      return data;
    },
    onMutate: async ({ inbox, nextStatus }) => {
      await queryClient.cancelQueries({ queryKey: inboxesKey });
      const previous = queryClient.getQueryData(inboxesKey);
      queryClient.setQueryData(inboxesKey, (old) =>
        Array.isArray(old)
          ? old.map((item) =>
              item.id === inbox.id
                ? { ...item, status: nextStatus, pause_reason: nextStatus === 'paused' ? 'Paused manually' : '' }
                : item
            )
          : old
      );
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) queryClient.setQueryData(inboxesKey, ctx.previous);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['inboxes'] });
      queryClient.invalidateQueries({ queryKey: ['overview'] });
      dataChanged();
    },
  });

  const deleteInboxMutation = useMutation({
    mutationFn: async (inbox) => {
      const res = await fetch(`/api/inboxes?id=${encodeURIComponent(inbox.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(errorText(data, 'Could not delete mailbox.'));
      return data;
    },
    onMutate: async (inbox) => {
      await queryClient.cancelQueries({ queryKey: inboxesKey });
      const previous = queryClient.getQueryData(inboxesKey);
      queryClient.setQueryData(inboxesKey, (old) =>
        Array.isArray(old) ? old.filter((item) => item.id !== inbox.id) : old
      );
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous !== undefined) queryClient.setQueryData(inboxesKey, ctx.previous);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['inboxes'] });
      queryClient.invalidateQueries({ queryKey: ['overview'] });
      dataChanged();
    },
  });

  const isDirty =
    form.email.trim() !== '' ||
    form.display_name.trim() !== '' ||
    form.smtp_host.trim() !== '' ||
    form.refresh_token.trim() !== '';

  const buildCredentialsFromForm = () =>
    form.provider === 'gmail_oauth'
      ? {
          client_id: form.client_id.trim(),
          client_secret: form.client_secret.trim(),
          refresh_token: form.refresh_token.trim(),
        }
      : {
          smtp_host: form.smtp_host.trim(),
          smtp_port: Number(form.smtp_port),
          smtp_secure: form.smtp_security === 'ssl_tls',
          smtp_user: form.smtp_user.trim() || form.email.trim(),
          smtp_pass: form.smtp_pass,
          imap_host: form.imap_host.trim(),
          imap_port: Number(form.imap_port),
          imap_secure: form.imap_security === 'ssl_tls',
          imap_user: form.imap_user.trim() || form.email.trim(),
          imap_pass: form.imap_pass || form.smtp_pass,
        };

  const validateForm = () => {
    const errs = {};
    if (!form.email.trim() || !form.email.includes('@')) errs.email = 'Enter a valid mailbox email address.';
    if (form.provider === 'smtp_imap') {
      if (!form.smtp_host.trim()) errs.smtp_host = 'SMTP host is required.';
      if (!form.smtp_pass) errs.smtp_pass = 'SMTP password or app password is required.';
      if (!form.imap_host.trim()) errs.imap_host = 'IMAP host is required for reply detection.';
    } else {
      if (!form.refresh_token.trim()) errs.refresh_token = 'OAuth refresh token is required.';
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleTestSavedInbox = async (inbox) => {
    setTestingId(inbox.id);
    try {
      await runWithToast(
        `Testing ${inbox.email}…`,
        async () => {
          const res = await fetch('/api/inboxes/test', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: inbox.id }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(errorText(data, 'Connection test failed.'));
          if (data.dns) {
            setDnsByInboxId((prev) => ({ ...prev, [inbox.id]: data.dns }));
          }
          return data;
        },
        (data) =>
          data.dns?.warnings?.length
            ? `${inbox.email}: ${data.details || 'Connection verified.'} (${data.dns.warnings.length} DNS warning${data.dns.warnings.length === 1 ? '' : 's'} — advisory only)`
            : `${inbox.email}: ${data.details || 'Connection verified.'}`
      );
    } finally {
      setTestingId('');
    }
  };

  const handleTestFormConnection = async () => {
    if (!validateForm()) return;
    setTestingForm(true);
    setTestResult({ status: 'testing', message: 'Testing connection…', dns: null });
    try {
      const res = await fetch('/api/inboxes/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: form.email.trim(),
          provider: form.provider,
          credentials: buildCredentialsFromForm(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = errorText(data, 'Connection test failed.');
        setTestResult({ status: 'fail', message: msg, dns: null });
        onNotify?.('err', msg);
      } else {
        const msg = data.details || 'Connection verified.';
        setTestResult({ status: 'pass', message: msg, dns: data.dns || null });
        onNotify?.('ok', `${form.email.trim()}: ${msg}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Connection test failed.';
      setTestResult({ status: 'fail', message: msg, dns: null });
      onNotify?.('err', msg);
    } finally {
      setTestingForm(false);
    }
  };

  const handleCreate = async (e) => {
    e?.preventDefault();
    if (!validateForm() || testResult.status !== 'pass') return;

    setSaving(true);
    return run('create-inbox', async () => {
      try {
        await runWithToast(
          'Saving mailbox…',
          async () => {
            const res = await fetch('/api/inboxes', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                email: form.email.trim(),
                display_name: form.display_name.trim(),
                provider: form.provider,
                daily_cap: Number(form.daily_cap),
                hourly_cap: Number(form.hourly_cap || 10),
                timezone: form.timezone || 'UTC',
                warmup_enabled: form.warmup_enabled,
                warmup_start_cap: Number(form.warmup_start_cap),
                warmup_increment_per_day: Number(form.warmup_increment_per_day),
                credentials: buildCredentialsFromForm(),
              }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(errorText(data, 'Could not save mailbox.'));
            setForm(EMPTY_FORM);
            setFieldErrors({});
            setTestResult({ status: 'idle', message: '', dns: null });
            setShowModal(false);
            dataChanged();
            return data;
          },
          (data) => `Saved ${data.inbox?.email || form.email.trim()}.`
        );
      } finally {
        setSaving(false);
      }
    });
  };

  const openLimitsModal = (inbox) => {
    setLimitsInbox(inbox);
    setLimitsForm({
      daily_cap: Number(inbox.daily_cap || 30),
      hourly_cap: Number(inbox.hourly_cap || 10),
      warmup_enabled: Boolean(inbox.warmup_enabled),
    });
  };

  const handleSaveLimits = async (e) => {
    e.preventDefault();
    if (!limitsInbox) return;
    setSavingLimits(true);
    try {
      await runWithToast(
        'Updating limits…',
        async () => {
          const res = await fetch('/api/inboxes', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: limitsInbox.id,
              daily_cap: Number(limitsForm.daily_cap),
              hourly_cap: Number(limitsForm.hourly_cap),
              warmup_enabled: Boolean(limitsForm.warmup_enabled),
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(errorText(data, 'Could not update mailbox limits.'));
          setLimitsInbox(null);
          queryClient.invalidateQueries({ queryKey: ['inboxes'] });
          dataChanged();
        },
        `Updated limits for ${limitsInbox.email}.`
      );
    } finally {
      setSavingLimits(false);
    }
  };

  const handleToggleStatus = async (inbox) => {
    const nextStatus = inbox.status === 'active' ? 'paused' : 'active';
    const approved = await confirm({
      title: nextStatus === 'paused' ? 'Pause sender inbox?' : 'Activate sender inbox?',
      description:
        nextStatus === 'paused'
          ? `${inbox.email} will stop sending and reply polling until reactivated.`
          : `${inbox.email} will resume sending for assigned campaigns.`,
      confirmLabel: nextStatus === 'paused' ? 'Pause inbox' : 'Activate inbox',
    });
    if (!approved) return;

    return run(`toggle:${inbox.id}`, async () => {
      await runWithToast(
        nextStatus === 'paused' ? 'Pausing inbox…' : 'Activating inbox…',
        () => toggleStatusMutation.mutateAsync({ inbox, nextStatus }),
        `${inbox.email} is now ${nextStatus}.`
      );
    });
  };

  const handleDeleteInbox = async (inbox) => {
    const approved = await confirm({
      title: 'Delete sender inbox?',
      description: `Remove ${inbox.email} and its encrypted credentials permanently. Campaigns using it will stop sending.`,
      confirmLabel: 'Delete inbox',
      danger: true,
      requireConfirmText: inbox.email,
    });
    if (!approved) return;

    return run(`delete:${inbox.id}`, async () => {
      await runWithToast(
        'Deleting inbox…',
        () => deleteInboxMutation.mutateAsync(inbox),
        `Deleted ${inbox.email}.`
      );
    });
  };

  return (
    <div className="space-y-6 min-w-0">
      <PageHeader
        title="Inboxes"
        description="Connect SMTP/IMAP or Gmail OAuth2 mailboxes, test connections, and manage daily sending limits."
        secondaryActions={
          <Button variant="secondary" onClick={loadInboxes} loading={isFetching}>
            <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            Refresh
          </Button>
        }
        primaryAction={
          <Button variant="primary" onClick={() => setShowModal(true)}>
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            Connect Inbox
          </Button>
        }
      />

      <RequestError error={error} onRetry={loadInboxes} />

      {loading && inboxes.length === 0 ? (
        showSkeleton ? <CardsSkeleton count={4} /> : <div className="min-h-[280px]" aria-busy="true" />
      ) : inboxes.length === 0 ? (
        <EmptyState
          icon={Mail}
          title="No sender mailboxes connected"
          description="Add your first SMTP/IMAP or Gmail OAuth2 inbox to send cold email sequences and poll for replies."
          action={
            <Button variant="primary" onClick={() => setShowModal(true)}>
              <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              Connect Inbox
            </Button>
          }
        />
      ) : (
        <div className="of-content-reveal grid grid-cols-1 gap-4 lg:grid-cols-2">
          {inboxes.map((inbox) => {
            const cap = Number(inbox.effective_daily_cap || inbox.daily_cap || 30);
            const sent = Number(inbox.sent_today || 0);
            const pct = Math.min(100, cap > 0 ? Math.round((sent / cap) * 100) : 0);
            const isActive = inbox.status === 'active';
            const isAuthError = inbox.status === 'auth_error';
            const isNew = newInboxIds.has(inbox.id);
            return (
              <article
                key={inbox.id}
                className={`of-surface-card p-5 flex flex-col justify-between gap-4 ${isNew ? 'of-row-enter' : ''}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-[15px] sm:text-[16px] font-semibold text-[#0f172a] [overflow-wrap:anywhere]">{inbox.email}</h2>
                    <p className="mt-0.5 text-[13px] text-[#475569]">
                      {inbox.display_name ? `${inbox.display_name} · ` : ''}
                      {inbox.provider === 'gmail_oauth' ? 'Gmail OAuth2' : 'SMTP / IMAP'} · {inbox.timezone || 'UTC'}
                    </p>
                  </div>
                  <Badge tone={isActive ? 'green' : isAuthError ? 'rose' : 'neutral'}>
                    {isActive ? 'Active' : isAuthError ? 'Auth error' : 'Paused'}
                  </Badge>
                </div>

                {inbox.pause_reason ? (
                  <p
                    className={`rounded-[8px] border px-3 py-2 text-[13px] ${
                      isAuthError
                        ? 'border-[#fecdd3] bg-[#fff1f2] text-[#9f1239]'
                        : 'border-[#fde68a] bg-[#fffbeb] text-[#92400e]'
                    }`}
                  >
                    {inbox.pause_reason}
                  </p>
                ) : null}

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="text-[#475569]">
                      Daily usage
                      {inbox.warmup_enabled ? (
                        <span className="ml-2 inline-flex items-center gap-1 text-[#155eef] font-medium">
                          <Flame className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          Gradual ramp
                        </span>
                      ) : null}
                    </span>
                    <span className="font-semibold tabular-nums text-[#0f172a]">
                      {sent} / {cap}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#e2e8f0]">
                    <div
                      className={`h-full rounded-full transition-transform duration-[var(--of-dur-feedback)] ease-[var(--of-ease-out)] origin-left ${isActive ? 'bg-[#155eef]' : 'bg-[#64748b]'}`}
                      style={{ transform: `scaleX(${pct / 100})` }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#64748b]">
                    <span>Hourly: {inbox.sent_this_hour || 0} / {inbox.hourly_cap || 10}</span>
                    <span>
                      {inbox.last_polled_at
                        ? `Last polled ${new Date(inbox.last_polled_at).toLocaleTimeString()}`
                        : 'Not polled yet'}
                    </span>
                  </div>
                  {dnsByInboxId[inbox.id] ? (
                    <div
                      className={`mt-2 rounded-[8px] border px-3 py-2 text-[12px] ${
                        dnsByInboxId[inbox.id].warnings?.length
                          ? 'border-[#fde68a] bg-[#fffbeb] text-[#92400e]'
                          : 'border-[#a7f3d0] bg-[#ecfdf5] text-[#065f46]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2 font-medium">
                        <span>DNS ({dnsByInboxId[inbox.id].domain}):</span>
                        <span>MX {dnsByInboxId[inbox.id].mx?.status === 'ok' ? '✓' : '⚠'}</span>
                        <span>SPF {dnsByInboxId[inbox.id].spf?.status === 'ok' ? '✓' : '⚠'}</span>
                        <span>DMARC {dnsByInboxId[inbox.id].dmarc?.status === 'ok' ? '✓' : '⚠'}</span>
                      </div>
                      {dnsByInboxId[inbox.id].warnings?.length ? (
                        <ul className="mt-1 list-disc space-y-0.5 pl-4">
                          {dnsByInboxId[inbox.id].warnings.map((warn) => (
                            <li key={warn}>{warn}</li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#f1f5f9] pt-3">
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={testingId === inbox.id}
                      disabled={Boolean(pending) || Boolean(testingId)}
                      onClick={() => handleTestSavedInbox(inbox)}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      Test connection
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={Boolean(pending)}
                      onClick={() => openLimitsModal(inbox)}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      Edit limits
                    </Button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={Boolean(pending)}
                      onClick={() => handleToggleStatus(inbox)}
                    >
                      {isActive ? (
                        <>
                          <Pause className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          Pause
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          Activate
                        </>
                      )}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={Boolean(pending)}
                      onClick={() => handleDeleteInbox(inbox)}
                      aria-label={`Delete ${inbox.email}`}
                      className="hover:!text-[#be123c] hover:!bg-[#fff1f2]"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Connect Inbox Modal (600px) */}
      <Modal
        open={showModal}
        onOpenChange={(next) => {
          setShowModal(next);
          if (!next) {
            setFieldErrors({});
            setTestResult({ status: 'idle', message: '', dns: null });
          }
        }}
        title="Connect inbox"
        size="inbox"
        dirty={isDirty}
        discardTitle="Discard mailbox setup?"
        discardDescription="The mailbox details you entered have not been saved."
        footerClassName="justify-between"
        footer={
          <>
            <div className="flex flex-wrap items-center gap-2.5">
              <Button variant="secondary" onClick={handleTestFormConnection} loading={testingForm} disabled={saving}>
                Test connection
              </Button>
              {testResult.status === 'pass' ? (
                <span className="of-feedback-in inline-flex items-center gap-1 text-[12px] font-semibold text-[#047857]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  Passed
                </span>
              ) : testResult.status === 'fail' ? (
                <span className="of-feedback-in inline-flex items-center gap-1 text-[12px] font-semibold text-[#be123c] max-w-[200px] truncate" title={testResult.message}>
                  <XCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  Failed
                </span>
              ) : null}
            </div>
            <Button
              variant="primary"
              onClick={handleCreate}
              loading={saving}
              disabled={testingForm || testResult.status !== 'pass'}
              title={testResult.status !== 'pass' ? 'Run a passing connection test first' : undefined}
            >
              Save inbox
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreate} className="space-y-6" noValidate>
          {/* Segmented Control */}
          <div className="grid grid-cols-2 rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc] p-1">
            {[
              { value: 'smtp_imap', label: 'SMTP / IMAP' },
              { value: 'gmail_oauth', label: 'Gmail' },
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => updateForm({ provider: opt.value })}
                className={`min-h-[38px] rounded-[8px] text-[13px] font-semibold transition-colors ${
                  form.provider === opt.value
                    ? 'bg-white text-[#0f172a] shadow-2xs'
                    : 'text-[#475569] hover:text-[#0f172a]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Email address" htmlFor="inbox-email" error={fieldErrors.email} required>
              <Input
                id="inbox-email"
                type="email"
                value={form.email}
                error={Boolean(fieldErrors.email)}
                placeholder="alex@yourdomain.com"
                onChange={(e) => updateForm({ email: e.target.value })}
              />
            </Field>
            <Field label="Display name" htmlFor="inbox-name">
              <Input
                id="inbox-name"
                value={form.display_name}
                placeholder="Alex Rivera"
                onChange={(e) => updateForm({ display_name: e.target.value })}
              />
            </Field>
          </div>

          {form.provider === 'smtp_imap' ? (
            <>
              {/* Sending (SMTP) */}
              <div className="space-y-3 border-t border-[#e2e8f0] pt-5">
                <h3 className="text-[13px] font-semibold uppercase tracking-wider text-[#475569]">
                  Sending (SMTP)
                </h3>
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-6">
                  <Field label="Host" htmlFor="smtp-host" error={fieldErrors.smtp_host} required className="sm:col-span-3">
                    <Input
                      id="smtp-host"
                      value={form.smtp_host}
                      error={Boolean(fieldErrors.smtp_host)}
                      placeholder="smtp.gmail.com"
                      onChange={(e) => updateForm({ smtp_host: e.target.value })}
                    />
                  </Field>
                  <Field label="Port" htmlFor="smtp-port" className="sm:col-span-1">
                    <Input
                      id="smtp-port"
                      type="number"
                      value={form.smtp_port}
                      onChange={(e) => updateForm({ smtp_port: e.target.value })}
                    />
                  </Field>
                  <Field label="Security" htmlFor="smtp-sec" className="sm:col-span-2">
                    <Select
                      id="smtp-sec"
                      value={form.smtp_security}
                      onChange={(e) => {
                        const sec = e.target.value;
                        updateForm({ smtp_security: sec, smtp_port: sec === 'ssl_tls' ? 465 : 587 });
                      }}
                    >
                      <option value="starttls">STARTTLS</option>
                      <option value="ssl_tls">SSL / TLS</option>
                    </Select>
                  </Field>
                  <Field label="Username" htmlFor="smtp-user" className="sm:col-span-3">
                    <Input
                      id="smtp-user"
                      value={form.smtp_user}
                      placeholder="Same as email"
                      onChange={(e) => updateForm({ smtp_user: e.target.value })}
                    />
                  </Field>
                  <Field label="Password" htmlFor="smtp-pass" error={fieldErrors.smtp_pass} required className="sm:col-span-3">
                    <div className="relative">
                      <Input
                        id="smtp-pass"
                        type={showSmtpPass ? 'text' : 'password'}
                        value={form.smtp_pass}
                        error={Boolean(fieldErrors.smtp_pass)}
                        className="pr-10"
                        onChange={(e) => updateForm({ smtp_pass: e.target.value })}
                      />
                      <button
                        type="button"
                        onClick={() => setShowSmtpPass((v) => !v)}
                        aria-label={showSmtpPass ? 'Hide SMTP password' : 'Show SMTP password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748b] hover:text-[#0f172a]"
                      >
                        {showSmtpPass ? <EyeOff className="h-4 w-4" strokeWidth={1.75} /> : <Eye className="h-4 w-4" strokeWidth={1.75} />}
                      </button>
                    </div>
                  </Field>
                </div>
              </div>

              {/* Receiving (IMAP) */}
              <div className="space-y-3 border-t border-[#e2e8f0] pt-5">
                <h3 className="text-[13px] font-semibold uppercase tracking-wider text-[#475569]">
                  Receiving (IMAP)
                </h3>
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-6">
                  <Field label="Host" htmlFor="imap-host" error={fieldErrors.imap_host} required className="sm:col-span-3">
                    <Input
                      id="imap-host"
                      value={form.imap_host}
                      error={Boolean(fieldErrors.imap_host)}
                      placeholder="imap.gmail.com"
                      onChange={(e) => updateForm({ imap_host: e.target.value })}
                    />
                  </Field>
                  <Field label="Port" htmlFor="imap-port" className="sm:col-span-1">
                    <Input
                      id="imap-port"
                      type="number"
                      value={form.imap_port}
                      onChange={(e) => updateForm({ imap_port: e.target.value })}
                    />
                  </Field>
                  <Field label="Security" htmlFor="imap-sec" className="sm:col-span-2">
                    <Select
                      id="imap-sec"
                      value={form.imap_security}
                      onChange={(e) => {
                        const sec = e.target.value;
                        updateForm({ imap_security: sec, imap_port: sec === 'ssl_tls' ? 993 : 143 });
                      }}
                    >
                      <option value="ssl_tls">SSL / TLS</option>
                      <option value="starttls">STARTTLS</option>
                    </Select>
                  </Field>
                  <Field label="Username" htmlFor="imap-user" className="sm:col-span-3">
                    <Input
                      id="imap-user"
                      value={form.imap_user}
                      placeholder="Same as SMTP"
                      onChange={(e) => updateForm({ imap_user: e.target.value })}
                    />
                  </Field>
                  <Field label="Password" htmlFor="imap-pass" className="sm:col-span-3">
                    <div className="relative">
                      <Input
                        id="imap-pass"
                        type={showImapPass ? 'text' : 'password'}
                        value={form.imap_pass}
                        placeholder="Same as SMTP"
                        className="pr-10"
                        onChange={(e) => updateForm({ imap_pass: e.target.value })}
                      />
                      <button
                        type="button"
                        onClick={() => setShowImapPass((v) => !v)}
                        aria-label={showImapPass ? 'Hide IMAP password' : 'Show IMAP password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748b] hover:text-[#0f172a]"
                      >
                        {showImapPass ? <EyeOff className="h-4 w-4" strokeWidth={1.75} /> : <Eye className="h-4 w-4" strokeWidth={1.75} />}
                      </button>
                    </div>
                  </Field>
                </div>
              </div>
            </>
          ) : (
            /* Gmail OAuth2 */
            <div className="space-y-4 border-t border-[#e2e8f0] pt-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[14px] font-semibold text-[#0f172a]">Google Workspace / Gmail OAuth2</div>
                  <p className="text-[12px] text-[#475569]">
                    Status:{' '}
                    <span className="font-semibold text-[#0f172a]">
                      {form.refresh_token.trim() ? 'Refresh token provided — ready to test' : 'Not connected yet'}
                    </span>
                  </p>
                </div>
                <Button
                  variant="secondary"
                  onClick={() => setShowGmailAdvanced((v) => !v)}
                >
                  Connect with Google
                </Button>
              </div>

              {(showGmailAdvanced || form.refresh_token || fieldErrors.refresh_token) ? (
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <Field
                    label="OAuth Refresh Token"
                    htmlFor="oauth-rt"
                    error={fieldErrors.refresh_token}
                    required
                    className="sm:col-span-2"
                  >
                    <Input
                      id="oauth-rt"
                      type="password"
                      value={form.refresh_token}
                      error={Boolean(fieldErrors.refresh_token)}
                      onChange={(e) => updateForm({ refresh_token: e.target.value })}
                    />
                  </Field>
                  <Field label="Client ID (optional)" htmlFor="oauth-cid">
                    <Input
                      id="oauth-cid"
                      value={form.client_id}
                      onChange={(e) => updateForm({ client_id: e.target.value })}
                    />
                  </Field>
                  <Field label="Client Secret (optional)" htmlFor="oauth-csec">
                    <Input
                      id="oauth-csec"
                      type="password"
                      value={form.client_secret}
                      onChange={(e) => updateForm({ client_secret: e.target.value })}
                    />
                  </Field>
                </div>
              ) : null}
            </div>
          )}

          {/* Sending Limits */}
          <div className="space-y-3.5 border-t border-[#e2e8f0] pt-5">
            <h3 className="text-[13px] font-semibold uppercase tracking-wider text-[#475569]">
              Sending limits
            </h3>
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
              <Field label="Daily cap" htmlFor="inbox-daily">
                <Input
                  id="inbox-daily"
                  type="number"
                  min={1}
                  max={500}
                  value={form.daily_cap}
                  onChange={(e) => updateForm({ daily_cap: e.target.value })}
                />
              </Field>
              <Field label="Hourly cap" htmlFor="inbox-hourly">
                <Input
                  id="inbox-hourly"
                  type="number"
                  min={1}
                  max={100}
                  value={form.hourly_cap}
                  onChange={(e) => updateForm({ hourly_cap: e.target.value })}
                />
              </Field>
              <Field label="Timezone" htmlFor="inbox-tz">
                <Input
                  id="inbox-tz"
                  value={form.timezone}
                  onChange={(e) => updateForm({ timezone: e.target.value })}
                />
              </Field>
            </div>
            <label className="inline-flex items-center gap-2.5 text-[14px] font-medium text-[#0f172a] cursor-pointer">
              <input
                type="checkbox"
                checked={form.warmup_enabled}
                onChange={(e) => updateForm({ warmup_enabled: e.target.checked })}
                className="h-4 w-4 rounded border-[#cbd5e1]"
              />
              Enable gradual daily send-cap ramp
            </label>
          </div>

          {testResult.status === 'pass' && testResult.dns?.warnings?.length ? (
            <div
              role="status"
              className="rounded-[10px] border border-[#fde68a] bg-[#fffbeb] p-3.5 text-[12px] text-[#92400e] space-y-1.5"
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                Deliverability DNS warnings (advisory only — you can still save this inbox)
              </div>
              <ul className="list-disc space-y-1 pl-4">
                {testResult.dns.warnings.map((warn) => (
                  <li key={warn}>{warn}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </form>
      </Modal>

      {/* Edit Inbox Limits Modal (480px, bottom sheet on mobile) */}
      <Modal
        open={Boolean(limitsInbox)}
        onOpenChange={(next) => {
          if (!next) setLimitsInbox(null);
        }}
        title="Edit inbox limits"
        description={limitsInbox?.email}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setLimitsInbox(null)} disabled={savingLimits}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleSaveLimits} loading={savingLimits}>
              Save
            </Button>
          </>
        }
      >
        <form onSubmit={handleSaveLimits} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Daily send cap" htmlFor="edit-daily-cap">
              <Input
                id="edit-daily-cap"
                type="number"
                min={1}
                max={500}
                value={limitsForm.daily_cap}
                onChange={(e) => setLimitsForm({ ...limitsForm, daily_cap: e.target.value })}
              />
            </Field>
            <Field label="Hourly send cap" htmlFor="edit-hourly-cap">
              <Input
                id="edit-hourly-cap"
                type="number"
                min={1}
                max={100}
                value={limitsForm.hourly_cap}
                onChange={(e) => setLimitsForm({ ...limitsForm, hourly_cap: e.target.value })}
              />
            </Field>
          </div>
          <label className="inline-flex items-center gap-2.5 text-[14px] font-medium text-[#0f172a] cursor-pointer">
            <input
              type="checkbox"
              checked={limitsForm.warmup_enabled}
              onChange={(e) => setLimitsForm({ ...limitsForm, warmup_enabled: e.target.checked })}
              className="h-4 w-4 rounded border-[#cbd5e1]"
            />
            Enable gradual daily send-cap ramp
          </label>
        </form>
      </Modal>
    </div>
  );
}
