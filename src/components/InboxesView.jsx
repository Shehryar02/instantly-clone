'use client';
import { useConfirm } from './ConfirmationProvider';
import { errorText, fetchWithTimeout as fetch } from '@/lib/api/client';
import useResource, { useAction, dataChanged } from './useResource';
import RequestError from './RequestError';

import React, { useState } from 'react';
import {
  Mail,
  Plus,
  RefreshCw,
  Pause,
  Play,
  AlertTriangle,
  Flame,
  X,
  CheckCircle2,
  Trash2,
} from 'lucide-react';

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
  // SMTP / IMAP
  smtp_host: '',
  smtp_port: 587,
  smtp_user: '',
  smtp_pass: '',
  imap_host: '',
  imap_port: 993,
  imap_user: '',
  imap_pass: '',
  // Gmail OAuth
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

  const handleTestSavedInbox = async (inbox) => {
    setTestingId(inbox.id);
    try {
      const res = await fetch('/api/inboxes/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: inbox.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(errorText(data, 'Connection test failed'));
      onNotify?.('ok', `${inbox.email}: ${data.details || 'Connection verified'}`);
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Connection test failed');
    } finally {
      setTestingId('');
    }
  };

  const handleTestFormConnection = async () => {
    if (!form.email.trim()) {
      onNotify?.('err', 'Enter an email address before testing connection.');
      return;
    }
    setTestingForm(true);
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
      const data = await res.json();
      if (!res.ok) throw new Error(errorText(data, 'Connection test failed'));
      onNotify?.('ok', `${form.email.trim()}: ${data.details || 'Connection verified'}`);
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Connection test failed');
    } finally {
      setTestingForm(false);
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!await confirm({ title: 'Connect sender inbox?', description: `Save ${form.email} as a sender inbox? It can be used to send campaign emails.`, confirmLabel: 'Connect inbox' })) return;
    setSaving(true);
    return run('handleCreate', async () => {
    try {
      const credentials =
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

      const res = await fetch('/api/inboxes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: form.email,
          display_name: form.display_name,
          provider: form.provider,
          daily_cap: Number(form.daily_cap),
          hourly_cap: Number(form.hourly_cap || 10),
          timezone: form.timezone || 'UTC',
          warmup_enabled: form.warmup_enabled,
          warmup_start_cap: Number(form.warmup_start_cap),
          warmup_increment_per_day: Number(form.warmup_increment_per_day),
          credentials,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(errorText(data, 'Failed to add inbox'));

      onNotify?.('ok', `Saved inbox ${data.inbox.email}. Credentials will be checked when sending or polling.`);
      setForm(EMPTY_FORM);
      setShowModal(false);
      dataChanged();
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Error adding inbox');
    } finally {
      setSaving(false);
    }
    });
  };

  const handleToggleStatus = async (inbox) => {
    const nextStatus = inbox.status === 'active' ? 'paused' : 'active';
    if (!await confirm({ title: nextStatus === 'paused' ? 'Pause sender inbox?' : 'Activate sender inbox?', description: `${inbox.email} will be ${nextStatus}. ${nextStatus === 'active' ? 'Campaign sending can resume from this inbox.' : 'Sending and reply polling will stop for this inbox.'}`, confirmLabel: nextStatus === 'active' ? 'Activate inbox' : 'Pause inbox' })) return;
    return run('handleToggleStatus', async () => {
    try {
      const res = await fetch('/api/inboxes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: inbox.id,
          status: nextStatus,
          pause_reason: nextStatus === 'paused' ? 'Paused manually' : '',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(errorText(data, 'Failed to update inbox'));
      onNotify?.('ok', `${inbox.email} is now ${nextStatus}.`);
      dataChanged();
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Unable to update inbox');
    }
    });
  };

  const handleDeleteInbox = async (inbox) => {
    if (!await confirm({ title: 'Delete sender inbox?', description: `Remove ${inbox.email} and its saved credentials? Campaigns using it may stop sending.`, confirmLabel: 'Delete inbox', danger: true })) return;
    return run('handleDeleteInbox', async () => {
    try {
      const res = await fetch(`/api/inboxes?id=${encodeURIComponent(inbox.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(errorText(data, 'Failed to delete inbox'));
      onNotify?.('ok', `Deleted inbox ${inbox.email}.`);
      dataChanged();
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Unable to delete inbox');
    }
    });
  };

  const statusBadge = (status) => {
    if (status === 'active') {
      return 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20';
    }
    if (status === 'auth_error') {
      return 'bg-rose-500/10 text-rose-600 border-rose-500/20';
    }
    return 'bg-amber-500/10 text-amber-600 border-amber-500/20';
  };

  return (
    <div aria-busy={loading || Boolean(pending)} className="space-y-6">
      <RequestError error={error} onRetry={loadInboxes} />
      {pending && <p role="status" className="text-xs text-blue-700">Saving changes…</p>}
      {/* Header */}
      <div className="view-heading flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#182230]">Sender Inboxes</h2>
          <p className="text-xs text-[#667085] mt-0.5">
            Connect SMTP/IMAP or Gmail OAuth accounts, configure daily sending caps, and monitor warm-up ramps.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            disabled={loading || Boolean(pending)}
            onClick={loadInboxes}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#eaecf0] bg-[#ffffff] px-3 py-2 text-xs font-medium text-[#475467] hover:bg-[#eaecf0] transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={() => setShowModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition"
          >
            <Plus className="h-3.5 w-3.5" />
            Connect Inbox
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="data-panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#eaecf0]/80 bg-[#f2f4f7]/50 text-[#667085] uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 font-medium">Account</th>
                <th className="py-3 px-4 font-medium">Provider</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium">Sent Today</th>
                <th className="py-3 px-4 font-medium">Warm-up</th>
                <th className="py-3 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eaecf0]/60">
              {loading && inboxes.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-[#98a2b3]">
                    Loading sender inboxes...
                  </td>
                </tr>
              ) : error && inboxes.length === 0 ? (<tr><td colSpan={6} className="p-8 text-center text-[#667085]">Unable to load inboxes. Use Retry above.</td></tr>) : inboxes.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-14 text-center">
                    <div className="mx-auto max-w-sm space-y-2">
                      <Mail className="h-8 w-8 text-[#98a2b3] mx-auto" />
                      <p className="text-sm font-medium text-[#344054]">No sender inboxes connected</p>
                      <p className="text-xs text-[#98a2b3]">
                        Add an SMTP/IMAP mailbox or Gmail OAuth account before launching campaigns.
                      </p>
                      <button
                        onClick={() => setShowModal(true)}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Connect First Inbox
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                inboxes.map((inbox) => {
                  const cap = Number(inbox.daily_cap || 30);
                  const sent = Number(inbox.sent_today || 0);
                  const pct = cap > 0 ? Math.min(100, Math.round((sent / cap) * 100)) : 0;

                  return (
                    <tr key={inbox.id} className="hover:bg-[#f2f4f7]/40">
                      <td className="py-3.5 px-4">
                        <div className="font-medium text-[#182230]">{inbox.email}</div>
                        {inbox.display_name && (
                          <div className="text-[11px] text-[#98a2b3]">{inbox.display_name}</div>
                        )}
                        {inbox.pause_reason && (
                          <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-rose-600">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            <span>{inbox.pause_reason}</span>
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="rounded-md border border-[#eaecf0] bg-[#f5f7ff] px-2 py-0.5 text-[11px] text-[#475467]">
                          {inbox.provider === 'gmail_oauth' ? 'Gmail API' : 'SMTP / IMAP'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusBadge(
                            inbox.status
                          )}`}
                        >
                          {inbox.status === 'active' && <CheckCircle2 className="h-3 w-3" />}
                          {inbox.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[#344054]">
                            {sent} / {cap}
                          </span>
                          <div className="w-20 h-1.5 rounded-full bg-[#eaecf0] overflow-hidden">
                            <div
                              className="h-full bg-blue-500 rounded-full"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        {inbox.warmup_enabled ? (
                          <span className="inline-flex items-center gap-1 text-amber-600">
                            <Flame className="h-3.5 w-3.5" />
                            Start {inbox.warmup_start_cap}/d (+{inbox.warmup_increment_per_day}/d)
                          </span>
                        ) : (
                          <span className="text-[#98a2b3]">Disabled</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            disabled={Boolean(pending) || loading || testingId === inbox.id}
                            onClick={() => handleTestSavedInbox(inbox)}
                            title="Test SMTP/IMAP or Gmail connection"
                            className="inline-flex items-center gap-1 rounded-lg border border-[#eaecf0] bg-[#ffffff] px-2.5 py-1.5 text-[11px] font-medium text-[#344054] hover:bg-[#eaecf0] disabled:opacity-50 transition"
                          >
                            {testingId === inbox.id ? <RefreshCw className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />}
                            {testingId === inbox.id ? 'Testing...' : 'Test connection'}
                          </button>
                          <button
                            disabled={Boolean(pending) || loading}
                            onClick={() => handleToggleStatus(inbox)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#eaecf0] bg-[#f2f4f7] px-2.5 py-1.5 text-[11px] font-medium text-[#344054] hover:bg-[#eaecf0] transition"
                          >
                            {inbox.status === 'active' ? (
                              <>
                                <Pause className="h-3 w-3" /> Pause
                              </>
                            ) : (
                              <>
                                <Play className="h-3 w-3" /> Activate
                              </>
                            )}
                          </button>
                          <button
                            disabled={Boolean(pending) || loading}
                            onClick={() => handleDeleteInbox(inbox)}
                            title="Delete inbox"
                            className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition border-[#eaecf0] bg-[#f2f4f7] text-[#667085] hover:text-rose-600 hover:border-rose-900/50"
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

      {/* Connect Inbox Modal */}
      {showModal && (
        <div role="dialog" aria-modal="true" aria-label="Connect sender inbox" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 backdrop-blur-sm p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl border border-[#eaecf0] bg-[#ffffff] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#eaecf0]">
              <div>
                <h3 className="text-sm font-semibold text-[#182230]">Connect Sender Inbox</h3>
                <p className="text-xs text-[#667085]">
                  Connect a mailbox to send campaigns and manage replies.
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-lg text-[#667085] hover:bg-[#eaecf0] hover:text-[#182230]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#667085] mb-1">From Email *</label>
                  <input
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="alex@tryacme.com"
                    className="w-full rounded-lg border border-[#eaecf0] bg-[#f9fafb] px-3 py-2 text-[#182230] focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[#667085] mb-1">Display Name</label>
                  <input
                    type="text"
                    value={form.display_name}
                    onChange={(e) => setForm({ ...form, display_name: e.target.value })}
                    placeholder="Alex from Acme"
                    className="w-full rounded-lg border border-[#eaecf0] bg-[#f9fafb] px-3 py-2 text-[#182230] focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#667085] mb-1">Transport Provider</label>
                  <select
                    value={form.provider}
                    onChange={(e) => setForm({ ...form, provider: e.target.value })}
                    className="w-full rounded-lg border border-[#eaecf0] bg-[#f9fafb] px-3 py-2 text-[#182230] focus:border-blue-500 focus:outline-none"
                  >
                    <option value="smtp_imap">SMTP + IMAP (Standard / App Password)</option>
                    <option value="gmail_oauth">Gmail API (OAuth2 Refresh Token)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[#667085] mb-1">Max Daily Cap</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={form.daily_cap}
                    onChange={(e) => setForm({ ...form, daily_cap: e.target.value })}
                    className="w-full rounded-lg border border-[#eaecf0] bg-[#f9fafb] px-3 py-2 text-[#182230] focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[#667085] mb-1">Hourly cap</label>
                  <input type="number" min={1} value={form.hourly_cap || 10} onChange={(e) => setForm({ ...form, hourly_cap: e.target.value })} className="w-full rounded-lg border border-[#eaecf0] bg-[#f9fafb] px-3 py-2 text-[#182230] focus:border-blue-500 focus:outline-none" />
                </div>
                <div>
                  <label className="block text-[#667085] mb-1">Inbox timezone</label>
                  <input value={form.timezone || 'UTC'} onChange={(e) => setForm({ ...form, timezone: e.target.value })} placeholder="UTC" className="w-full rounded-lg border border-[#eaecf0] bg-[#f9fafb] px-3 py-2 text-[#182230] focus:border-blue-500 focus:outline-none" />
                </div>
              </div>

              {form.provider === 'smtp_imap' ? (
                <div className="rounded-lg border border-[#eaecf0]/80 bg-[#f9fafb] p-4 space-y-3">
                  <div className="font-medium text-[#475467]">SMTP &amp; IMAP Settings</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[#98a2b3] mb-1">SMTP Host *</label>
                      <input
                        required
                        value={form.smtp_host}
                        onChange={(e) => setForm({ ...form, smtp_host: e.target.value })}
                        placeholder="smtp.gmail.com"
                        className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-3 py-2 text-[#182230] focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[#98a2b3] mb-1">SMTP Port</label>
                      <input
                        type="number"
                        value={form.smtp_port}
                        onChange={(e) => setForm({ ...form, smtp_port: e.target.value })}
                        className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-3 py-2 text-[#182230] focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[#98a2b3] mb-1">SMTP Username</label>
                      <input
                        value={form.smtp_user}
                        onChange={(e) => setForm({ ...form, smtp_user: e.target.value })}
                        placeholder="Defaults to From Email"
                        className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-3 py-2 text-[#182230] focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[#98a2b3] mb-1">SMTP Password / App Password *</label>
                      <input
                        type="password"
                        required
                        value={form.smtp_pass}
                        onChange={(e) => setForm({ ...form, smtp_pass: e.target.value })}
                        className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-3 py-2 text-[#182230] focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    <div className="sm:col-span-2">
                      <label className="block text-[#98a2b3] mb-1">IMAP Host (Reply &amp; Bounce Poll) *</label>
                      <input
                        required
                        value={form.imap_host}
                        onChange={(e) => setForm({ ...form, imap_host: e.target.value })}
                        placeholder="imap.gmail.com"
                        className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-3 py-2 text-[#182230] focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[#98a2b3] mb-1">IMAP Port</label>
                      <input
                        type="number"
                        value={form.imap_port}
                        onChange={(e) => setForm({ ...form, imap_port: e.target.value })}
                        className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-3 py-2 text-[#182230] focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-[#eaecf0]/80 bg-[#f9fafb] p-4 space-y-3">
                  <div className="font-medium text-[#475467]">Gmail OAuth2 Credentials</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[#98a2b3] mb-1">OAuth Client ID (optional if in .env)</label>
                      <input
                        value={form.client_id}
                        onChange={(e) => setForm({ ...form, client_id: e.target.value })}
                        className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-3 py-2 text-[#182230] focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[#98a2b3] mb-1">OAuth Client Secret</label>
                      <input
                        type="password"
                        value={form.client_secret}
                        onChange={(e) => setForm({ ...form, client_secret: e.target.value })}
                        className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-3 py-2 text-[#182230] focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[#98a2b3] mb-1">Refresh Token *</label>
                    <input
                      type="password"
                      required
                      value={form.refresh_token}
                      onChange={(e) => setForm({ ...form, refresh_token: e.target.value })}
                      className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-3 py-2 text-[#182230] focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {/* Warmup Config */}
              <div className="rounded-lg border border-[#eaecf0]/80 bg-[#f9fafb] p-4 space-y-3">
                <label className="flex items-center gap-2 cursor-pointer text-[#344054] font-medium">
                  <input
                    type="checkbox"
                    checked={form.warmup_enabled}
                    onChange={(e) => setForm({ ...form, warmup_enabled: e.target.checked })}
                    className="rounded border-[#d0d5dd] accent-blue-500"
                  />
                  Enable Warm-up Ramp (gradually raise daily cap)
                </label>
                {form.warmup_enabled && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[#98a2b3] mb-1">Day 1 Cap</label>
                      <input
                        type="number"
                        min={1}
                        value={form.warmup_start_cap}
                        onChange={(e) => setForm({ ...form, warmup_start_cap: e.target.value })}
                        className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-3 py-2 text-[#182230] focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[#98a2b3] mb-1">Daily Increment</label>
                      <input
                        type="number"
                        min={1}
                        value={form.warmup_increment_per_day}
                        onChange={(e) =>
                          setForm({ ...form, warmup_increment_per_day: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#eaecf0] bg-[#ffffff] px-3 py-2 text-[#182230] focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 px-6 py-4 border-t border-[#eaecf0] bg-[#f2f4f7]/30">
              <button
                type="button"
                disabled={saving || testingForm}
                onClick={handleTestFormConnection}
                className="mr-auto rounded-lg border border-[#eaecf0] bg-[#ffffff] px-4 py-2 text-xs font-medium text-[#344054] hover:bg-[#eaecf0] disabled:opacity-50"
              >
                {testingForm ? 'Testing...' : 'Test connection'}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => setShowModal(false)}
                className="rounded-lg border border-[#eaecf0] bg-[#f2f4f7] px-4 py-2 text-xs font-medium text-[#475467] hover:bg-[#eaecf0]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || Boolean(pending)}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {saving ? 'Connecting...' : 'Save Inbox'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
