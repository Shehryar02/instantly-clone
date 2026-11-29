'use client';

import React, { useState, useEffect, useCallback } from 'react';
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
  const [inboxes, setInboxes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const loadInboxes = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/inboxes');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load inboxes');
      setInboxes(data.inboxes || []);
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Unable to load inboxes');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadInboxes();
  }, [loadInboxes]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setSaving(true);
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
          warmup_enabled: form.warmup_enabled,
          warmup_start_cap: Number(form.warmup_start_cap),
          warmup_increment_per_day: Number(form.warmup_increment_per_day),
          credentials,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add inbox');

      onNotify?.('ok', `Connected inbox ${data.inbox.email}`);
      setForm(EMPTY_FORM);
      setShowModal(false);
      loadInboxes();
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Error adding inbox');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (inbox) => {
    const nextStatus = inbox.status === 'active' ? 'paused' : 'active';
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
      if (!res.ok) throw new Error(data.error || 'Failed to update inbox');
      onNotify?.('ok', `${inbox.email} is now ${nextStatus}.`);
      loadInboxes();
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Unable to update inbox');
    }
  };

  const handleDeleteInbox = async (inbox) => {
    if (confirmDeleteId !== inbox.id) {
      setConfirmDeleteId(inbox.id);
      setTimeout(() => setConfirmDeleteId((curr) => (curr === inbox.id ? null : curr)), 3000);
      return;
    }
    try {
      const res = await fetch(`/api/inboxes?id=${encodeURIComponent(inbox.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete inbox');
      setConfirmDeleteId(null);
      onNotify?.('ok', `Deleted inbox ${inbox.email}.`);
      loadInboxes();
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Unable to delete inbox');
    }
  };

  const statusBadge = (status) => {
    if (status === 'active') {
      return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
    }
    if (status === 'auth_error') {
      return 'bg-rose-500/10 text-rose-400 border-rose-500/20';
    }
    return 'bg-amber-500/10 text-amber-400 border-amber-500/20';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-zinc-100">Sender Inboxes</h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Connect SMTP/IMAP or Gmail OAuth accounts, configure daily sending caps, and monitor warm-up ramps.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={loadInboxes}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111318] px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={() => setShowModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-white transition"
          >
            <Plus className="h-3.5 w-3.5" />
            Connect Inbox
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-zinc-800/80 bg-[#111318] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800/80 bg-zinc-900/50 text-zinc-400 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 font-medium">Account</th>
                <th className="py-3 px-4 font-medium">Provider</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium">Sent Today</th>
                <th className="py-3 px-4 font-medium">Warm-up</th>
                <th className="py-3 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-zinc-500">
                    Loading sender inboxes...
                  </td>
                </tr>
              ) : inboxes.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-14 text-center">
                    <div className="mx-auto max-w-sm space-y-2">
                      <Mail className="h-8 w-8 text-zinc-600 mx-auto" />
                      <p className="text-sm font-medium text-zinc-200">No sender inboxes connected</p>
                      <p className="text-xs text-zinc-500">
                        Add an SMTP/IMAP mailbox or Gmail OAuth account before launching campaigns.
                      </p>
                      <button
                        onClick={() => setShowModal(true)}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-white transition"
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
                    <tr key={inbox.id} className="hover:bg-zinc-900/40">
                      <td className="py-3.5 px-4">
                        <div className="font-medium text-zinc-100">{inbox.email}</div>
                        {inbox.display_name && (
                          <div className="text-[11px] text-zinc-500">{inbox.display_name}</div>
                        )}
                        {inbox.pause_reason && (
                          <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-rose-400">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            <span>{inbox.pause_reason}</span>
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[11px] text-zinc-300">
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
                          <span className="font-mono text-zinc-200">
                            {sent} / {cap}
                          </span>
                          <div className="w-20 h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                            <div
                              className="h-full bg-blue-500 rounded-full"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        {inbox.warmup_enabled ? (
                          <span className="inline-flex items-center gap-1 text-amber-400">
                            <Flame className="h-3.5 w-3.5" />
                            Start {inbox.warmup_start_cap}/d (+{inbox.warmup_increment_per_day}/d)
                          </span>
                        ) : (
                          <span className="text-zinc-500">Disabled</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => handleToggleStatus(inbox)}
                            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800 transition"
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
                            onClick={() => handleDeleteInbox(inbox)}
                            title="Delete inbox"
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                              confirmDeleteId === inbox.id
                                ? 'border-rose-500/40 bg-rose-950/70 text-rose-200'
                                : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-rose-400 hover:border-rose-900/50'
                            }`}
                          >
                            <Trash2 className="h-3 w-3" />
                            {confirmDeleteId === inbox.id ? 'Confirm?' : ''}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl border border-zinc-800 bg-[#111318] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">Connect Sender Inbox</h3>
                <p className="text-xs text-zinc-400">
                  Credentials are stored in your Google Sheet <code className="text-zinc-300">inboxes</code> tab.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-zinc-400 mb-1">From Email *</label>
                  <input
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="alex@tryacme.com"
                    className="w-full rounded-lg border border-zinc-800 bg-[#0b0c0f] px-3 py-2 text-zinc-100 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1">Display Name</label>
                  <input
                    type="text"
                    value={form.display_name}
                    onChange={(e) => setForm({ ...form, display_name: e.target.value })}
                    placeholder="Alex from Acme"
                    className="w-full rounded-lg border border-zinc-800 bg-[#0b0c0f] px-3 py-2 text-zinc-100 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-zinc-400 mb-1">Transport Provider</label>
                  <select
                    value={form.provider}
                    onChange={(e) => setForm({ ...form, provider: e.target.value })}
                    className="w-full rounded-lg border border-zinc-800 bg-[#0b0c0f] px-3 py-2 text-zinc-100 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="smtp_imap">SMTP + IMAP (Standard / App Password)</option>
                    <option value="gmail_oauth">Gmail API (OAuth2 Refresh Token)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1">Max Daily Cap</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={form.daily_cap}
                    onChange={(e) => setForm({ ...form, daily_cap: e.target.value })}
                    className="w-full rounded-lg border border-zinc-800 bg-[#0b0c0f] px-3 py-2 text-zinc-100 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              {form.provider === 'smtp_imap' ? (
                <div className="rounded-lg border border-zinc-800/80 bg-[#0b0c0f] p-4 space-y-3">
                  <div className="font-medium text-zinc-300">SMTP &amp; IMAP Settings</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-zinc-500 mb-1">SMTP Host *</label>
                      <input
                        required
                        value={form.smtp_host}
                        onChange={(e) => setForm({ ...form, smtp_host: e.target.value })}
                        placeholder="smtp.gmail.com"
                        className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-3 py-2 text-zinc-100 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-zinc-500 mb-1">SMTP Port</label>
                      <input
                        type="number"
                        value={form.smtp_port}
                        onChange={(e) => setForm({ ...form, smtp_port: e.target.value })}
                        className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-3 py-2 text-zinc-100 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-zinc-500 mb-1">SMTP Username</label>
                      <input
                        value={form.smtp_user}
                        onChange={(e) => setForm({ ...form, smtp_user: e.target.value })}
                        placeholder="Defaults to From Email"
                        className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-3 py-2 text-zinc-100 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-zinc-500 mb-1">SMTP Password / App Password *</label>
                      <input
                        type="password"
                        required
                        value={form.smtp_pass}
                        onChange={(e) => setForm({ ...form, smtp_pass: e.target.value })}
                        className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-3 py-2 text-zinc-100 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    <div className="sm:col-span-2">
                      <label className="block text-zinc-500 mb-1">IMAP Host (Reply &amp; Bounce Poll) *</label>
                      <input
                        required
                        value={form.imap_host}
                        onChange={(e) => setForm({ ...form, imap_host: e.target.value })}
                        placeholder="imap.gmail.com"
                        className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-3 py-2 text-zinc-100 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-zinc-500 mb-1">IMAP Port</label>
                      <input
                        type="number"
                        value={form.imap_port}
                        onChange={(e) => setForm({ ...form, imap_port: e.target.value })}
                        className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-3 py-2 text-zinc-100 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-zinc-800/80 bg-[#0b0c0f] p-4 space-y-3">
                  <div className="font-medium text-zinc-300">Gmail OAuth2 Credentials</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-zinc-500 mb-1">OAuth Client ID (optional if in .env)</label>
                      <input
                        value={form.client_id}
                        onChange={(e) => setForm({ ...form, client_id: e.target.value })}
                        className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-3 py-2 text-zinc-100 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-zinc-500 mb-1">OAuth Client Secret</label>
                      <input
                        type="password"
                        value={form.client_secret}
                        onChange={(e) => setForm({ ...form, client_secret: e.target.value })}
                        className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-3 py-2 text-zinc-100 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-zinc-500 mb-1">Refresh Token *</label>
                    <input
                      type="password"
                      required
                      value={form.refresh_token}
                      onChange={(e) => setForm({ ...form, refresh_token: e.target.value })}
                      className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-3 py-2 text-zinc-100 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {/* Warmup Config */}
              <div className="rounded-lg border border-zinc-800/80 bg-[#0b0c0f] p-4 space-y-3">
                <label className="flex items-center gap-2 cursor-pointer text-zinc-200 font-medium">
                  <input
                    type="checkbox"
                    checked={form.warmup_enabled}
                    onChange={(e) => setForm({ ...form, warmup_enabled: e.target.checked })}
                    className="rounded border-zinc-700 accent-blue-500"
                  />
                  Enable Warm-up Ramp (gradually raise daily cap)
                </label>
                {form.warmup_enabled && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-zinc-500 mb-1">Day 1 Cap</label>
                      <input
                        type="number"
                        min={1}
                        value={form.warmup_start_cap}
                        onChange={(e) => setForm({ ...form, warmup_start_cap: e.target.value })}
                        className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-3 py-2 text-zinc-100 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-zinc-500 mb-1">Daily Increment</label>
                      <input
                        type="number"
                        min={1}
                        value={form.warmup_increment_per_day}
                        onChange={(e) =>
                          setForm({ ...form, warmup_increment_per_day: e.target.value })
                        }
                        className="w-full rounded-lg border border-zinc-800 bg-[#111318] px-3 py-2 text-zinc-100 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 px-6 py-4 border-t border-zinc-800 bg-zinc-900/30">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-50"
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
