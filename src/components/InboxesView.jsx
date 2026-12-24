'use client';

import React, { useState } from 'react';
import {
  CheckCircle2,
  Flame,
  Mail,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useConfirm } from '@/components/ConfirmationProvider';
import { errorText, fetchWithTimeout as fetch } from '@/lib/api/client';
import useResource, { dataChanged, useAction } from '@/components/useResource';
import RequestError from '@/components/RequestError';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Modal from '@/components/ui/Modal';
import EmptyState from '@/components/ui/EmptyState';
import { Field, Input, Select } from '@/components/ui/FormControls';
import { CardsSkeleton } from '@/components/ui/Skeleton';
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
  smtp_user: '',
  smtp_pass: '',
  imap_host: '',
  imap_port: 993,
  imap_user: '',
  imap_pass: '',
  client_id: '',
  client_secret: '',
  refresh_token: '',
};

export default function InboxesView({ onNotify }) {
  const confirm = useConfirm();
  const { data: inboxes, loading, error, refresh: loadInboxes } = useResource('/api/inboxes', 'inboxes');
  const { pending, run } = useAction(onNotify);
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState('');
  const [testingForm, setTestingForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState({});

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
          smtp_user: form.smtp_user.trim() || form.email.trim(),
          smtp_pass: form.smtp_pass,
          imap_host: form.imap_host.trim(),
          imap_port: Number(form.imap_port),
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
          return data;
        },
        (data) => `${inbox.email}: ${data.details || 'Connection verified.'}`
      );
    } finally {
      setTestingId('');
    }
  };

  const handleTestFormConnection = async () => {
    if (!validateForm()) return;
    setTestingForm(true);
    try {
      await runWithToast(
        `Testing ${form.email.trim()}…`,
        async () => {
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
          if (!res.ok) throw new Error(errorText(data, 'Connection test failed.'));
          return data;
        },
        (data) => `${form.email.trim()}: ${data.details || 'Connection verified.'}`
      );
    } finally {
      setTestingForm(false);
    }
  };

  const handleCreate = async (e) => {
    e?.preventDefault();
    if (!validateForm()) return;
    const approved = await confirm({
      title: 'Connect sender mailbox?',
      description: `Save ${form.email.trim()} as a sender inbox? Credentials will be encrypted at rest.`,
      confirmLabel: 'Connect inbox',
    });
    if (!approved) return;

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
        async () => {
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
          dataChanged();
        },
        `${inbox.email} is now ${nextStatus}.`
      );
    });
  };

  const handleDeleteInbox = async (inbox) => {
    const approved = await confirm({
      title: 'Delete sender inbox?',
      description: `Remove ${inbox.email} and its saved credentials? Campaigns using this inbox will stop sending from it.`,
      confirmLabel: 'Delete inbox',
      danger: true,
    });
    if (!approved) return;

    return run(`delete:${inbox.id}`, async () => {
      await runWithToast(
        'Deleting inbox…',
        async () => {
          const res = await fetch(`/api/inboxes?id=${encodeURIComponent(inbox.id)}`, {
            method: 'DELETE',
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(errorText(data, 'Could not delete mailbox.'));
          dataChanged();
        },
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
          <Button variant="secondary" onClick={loadInboxes} loading={loading}>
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
        <CardsSkeleton count={4} />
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
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {inboxes.map((inbox) => {
            const cap = Number(inbox.effective_daily_cap || inbox.daily_cap || 30);
            const sent = Number(inbox.sent_today || 0);
            const pct = Math.min(100, cap > 0 ? Math.round((sent / cap) * 100) : 0);
            const isActive = inbox.status === 'active';
            return (
              <article
                key={inbox.id}
                className="rounded-[12px] border border-[#e2e8f0] bg-white p-5 flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-[16px] font-semibold text-[#0f172a] break-all">{inbox.email}</h2>
                    <p className="mt-0.5 text-[13px] text-[#475569]">
                      {inbox.display_name ? `${inbox.display_name} · ` : ''}
                      {inbox.provider === 'gmail_oauth' ? 'Gmail OAuth2' : 'SMTP / IMAP'} · {inbox.timezone || 'UTC'}
                    </p>
                  </div>
                  <Badge tone={isActive ? 'green' : 'amber'}>{isActive ? 'Active' : 'Paused'}</Badge>
                </div>

                {inbox.pause_reason ? (
                  <p className="rounded-[8px] border border-[#fde68a] bg-[#fffbeb] px-3 py-2 text-[13px] text-[#92400e]">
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
                      className={`h-full rounded-full ${isActive ? 'bg-[#155eef]' : 'bg-[#d97706]'}`}
                      style={{ width: `${pct}%` }}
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
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#f1f5f9] pt-3">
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

      <Modal
        open={showModal}
        onOpenChange={(next) => {
          setShowModal(next);
          if (!next) setFieldErrors({});
        }}
        title="Connect sender inbox"
        description="Credentials are encrypted with AES-256-GCM before being saved."
        size="lg"
        dirty={isDirty}
        footer={
          <>
            <Button variant="secondary" onClick={handleTestFormConnection} loading={testingForm} disabled={saving}>
              Test connection
            </Button>
            <Button variant="secondary" onClick={() => setShowModal(false)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleCreate} loading={saving} disabled={testingForm}>
              Save inbox
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreate} className="space-y-5" noValidate>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field label="Email address" htmlFor="inbox-email" error={fieldErrors.email} required>
              <Input
                id="inbox-email"
                type="email"
                value={form.email}
                error={Boolean(fieldErrors.email)}
                placeholder="alex@yourdomain.com"
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </Field>
            <Field label="Display name" htmlFor="inbox-name">
              <Input
                id="inbox-name"
                value={form.display_name}
                placeholder="Alex Rivera"
                onChange={(e) => setForm({ ...form, display_name: e.target.value })}
              />
            </Field>
            <Field label="Provider" htmlFor="inbox-provider">
              <Select
                id="inbox-provider"
                value={form.provider}
                onChange={(e) => setForm({ ...form, provider: e.target.value })}
              >
                <option value="smtp_imap">SMTP + IMAP</option>
                <option value="gmail_oauth">Gmail OAuth2</option>
              </Select>
            </Field>
            <Field label="Timezone" htmlFor="inbox-tz">
              <Input
                id="inbox-tz"
                value={form.timezone}
                onChange={(e) => setForm({ ...form, timezone: e.target.value })}
              />
            </Field>
            <Field label="Daily send cap" htmlFor="inbox-daily">
              <Input
                id="inbox-daily"
                type="number"
                min={1}
                max={500}
                value={form.daily_cap}
                onChange={(e) => setForm({ ...form, daily_cap: e.target.value })}
              />
            </Field>
            <Field label="Hourly send cap" htmlFor="inbox-hourly">
              <Input
                id="inbox-hourly"
                type="number"
                min={1}
                max={100}
                value={form.hourly_cap}
                onChange={(e) => setForm({ ...form, hourly_cap: e.target.value })}
              />
            </Field>
          </div>

          {form.provider === 'smtp_imap' ? (
            <div className="grid grid-cols-1 gap-4 border-t border-[#e2e8f0] pt-5 md:grid-cols-2">
              <Field label="SMTP host" htmlFor="smtp-host" error={fieldErrors.smtp_host} required>
                <Input
                  id="smtp-host"
                  value={form.smtp_host}
                  error={Boolean(fieldErrors.smtp_host)}
                  placeholder="smtp.gmail.com"
                  onChange={(e) => setForm({ ...form, smtp_host: e.target.value })}
                />
              </Field>
              <Field label="SMTP port" htmlFor="smtp-port">
                <Input
                  id="smtp-port"
                  type="number"
                  value={form.smtp_port}
                  onChange={(e) => setForm({ ...form, smtp_port: e.target.value })}
                />
              </Field>
              <Field label="SMTP username" htmlFor="smtp-user" help="Defaults to your email address if left blank.">
                <Input
                  id="smtp-user"
                  value={form.smtp_user}
                  onChange={(e) => setForm({ ...form, smtp_user: e.target.value })}
                />
              </Field>
              <Field label="SMTP password / app password" htmlFor="smtp-pass" error={fieldErrors.smtp_pass} required>
                <Input
                  id="smtp-pass"
                  type="password"
                  value={form.smtp_pass}
                  error={Boolean(fieldErrors.smtp_pass)}
                  onChange={(e) => setForm({ ...form, smtp_pass: e.target.value })}
                />
              </Field>
              <Field label="IMAP host" htmlFor="imap-host" error={fieldErrors.imap_host} required>
                <Input
                  id="imap-host"
                  value={form.imap_host}
                  error={Boolean(fieldErrors.imap_host)}
                  placeholder="imap.gmail.com"
                  onChange={(e) => setForm({ ...form, imap_host: e.target.value })}
                />
              </Field>
              <Field label="IMAP port" htmlFor="imap-port">
                <Input
                  id="imap-port"
                  type="number"
                  value={form.imap_port}
                  onChange={(e) => setForm({ ...form, imap_port: e.target.value })}
                />
              </Field>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 border-t border-[#e2e8f0] pt-5 md:grid-cols-2">
              <Field label="OAuth Client ID (optional if set in server env)" htmlFor="oauth-cid">
                <Input
                  id="oauth-cid"
                  value={form.client_id}
                  onChange={(e) => setForm({ ...form, client_id: e.target.value })}
                />
              </Field>
              <Field label="OAuth Client Secret (optional)" htmlFor="oauth-csec">
                <Input
                  id="oauth-csec"
                  type="password"
                  value={form.client_secret}
                  onChange={(e) => setForm({ ...form, client_secret: e.target.value })}
                />
              </Field>
              <Field
                label="OAuth Refresh Token"
                htmlFor="oauth-rt"
                error={fieldErrors.refresh_token}
                required
                className="md:col-span-2"
              >
                <Input
                  id="oauth-rt"
                  type="password"
                  value={form.refresh_token}
                  error={Boolean(fieldErrors.refresh_token)}
                  onChange={(e) => setForm({ ...form, refresh_token: e.target.value })}
                />
              </Field>
            </div>
          )}

          <div className="rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc] p-4 space-y-3">
            <label className="flex items-center gap-2.5 text-[14px] font-semibold text-[#0f172a] cursor-pointer">
              <input
                type="checkbox"
                checked={form.warmup_enabled}
                onChange={(e) => setForm({ ...form, warmup_enabled: e.target.checked })}
                className="h-4 w-4 rounded border-[#cbd5e1]"
              />
              Enable gradual daily send-cap ramp
            </label>
            {form.warmup_enabled ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Starting daily cap" htmlFor="ramp-start">
                  <Input
                    id="ramp-start"
                    type="number"
                    min={1}
                    value={form.warmup_start_cap}
                    onChange={(e) => setForm({ ...form, warmup_start_cap: e.target.value })}
                  />
                </Field>
                <Field label="Daily increment" htmlFor="ramp-inc">
                  <Input
                    id="ramp-inc"
                    type="number"
                    min={1}
                    value={form.warmup_increment_per_day}
                    onChange={(e) => setForm({ ...form, warmup_increment_per_day: e.target.value })}
                  />
                </Field>
              </div>
            ) : null}
          </div>
        </form>
      </Modal>
    </div>
  );
}
