'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Send,
  Users,
  Mail,
  ShieldBan,
  RefreshCw,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  X,
  Play,
  Inbox,
} from 'lucide-react';
import LeadsView from '@/components/LeadsView';
import CampaignsView from '@/components/CampaignsView';
import InboxesView from '@/components/InboxesView';
import SuppressionView from '@/components/SuppressionView';

const NAV_ITEMS = [
  { id: 'campaigns', label: 'Campaigns', icon: Send },
  { id: 'leads', label: 'Leads & Sheets', icon: Users },
  { id: 'inboxes', label: 'Inboxes', icon: Mail },
  { id: 'suppression', label: 'Suppression', icon: ShieldBan },
];

export default function OutreachWorkspacePage() {
  const [activeNav, setActiveNav] = useState('campaigns');
  const [notice, setNotice] = useState(null);

  const [sheetsStatus, setSheetsStatus] = useState({
    loading: true,
    connected: false,
    spreadsheetTitle: '',
    remoteRowCount: 0,
    spreadsheetUrl: '',
    error: '',
  });

  const [runningWorker, setRunningWorker] = useState(null);

  const notify = useCallback((type, text) => {
    setNotice({ type, text, id: Date.now() });
  }, []);

  const checkSheetsStatus = useCallback(async () => {
    setSheetsStatus((prev) => ({ ...prev, loading: true }));
    try {
      const res = await fetch('/api/sheets/sync');
      const data = await res.json();
      setSheetsStatus({
        loading: false,
        connected: Boolean(data.connected),
        spreadsheetTitle: data.spreadsheetTitle || 'Google Sheet',
        remoteRowCount: data.remoteRowCount || 0,
        spreadsheetUrl: data.spreadsheetUrl || '',
        error: data.error || '',
      });
    } catch {
      setSheetsStatus({
        loading: false,
        connected: false,
        spreadsheetTitle: '',
        remoteRowCount: 0,
        spreadsheetUrl: '',
        error: 'Unable to check Google Sheets connection.',
      });
    }
  }, []);

  useEffect(() => {
    checkSheetsStatus();
  }, [checkSheetsStatus]);

  const triggerWorker = async (worker) => {
    setRunningWorker(worker);
    try {
      const endpoint =
        worker === 'scheduler' ? '/api/workers/scheduler' : '/api/workers/inbox-poll';
      const res = await fetch(endpoint, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Worker execution failed');

      if (worker === 'scheduler') {
        const s = data.stats || {};
        notify(
          'ok',
          `Scheduler tick complete: ${s.sent || 0} sent, ${s.skipped || 0} skipped, ${s.deferred || 0} deferred.`
        );
      } else {
        const s = data.stats || {};
        notify(
          'ok',
          `Inbox poll complete: ${s.replies || 0} replies, ${s.oooDelayed || 0} OOO delayed, ${s.bounces || 0} bounces.`
        );
      }
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Worker failed');
    } finally {
      setRunningWorker(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#0b0c0f] text-zinc-100 flex flex-col md:flex-row">
      {/* Left Navigation Sidebar */}
      <aside className="w-full md:w-60 shrink-0 border-b md:border-b-0 md:border-r border-zinc-800/80 bg-[#0e1014] flex flex-col justify-between">
        <div>
          {/* Brand */}
          <div className="px-4 py-4 border-b border-zinc-800/80 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="h-7 w-7 rounded-md bg-zinc-100 text-zinc-950 flex items-center justify-center font-bold text-xs tracking-tight">
                OF
              </div>
              <div>
                <div className="text-sm font-semibold tracking-tight text-zinc-100 leading-none">
                  OutreachFlow
                </div>
                <div className="text-[10px] text-zinc-500 mt-1">Cold Email &amp; Sheets Sync</div>
              </div>
            </div>
          </div>

          {/* Nav Links */}
          <nav className="p-2.5 flex md:flex-col gap-1 overflow-x-auto">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveNav(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition ${
                    active
                      ? 'bg-zinc-800/90 text-zinc-100'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                  }`}
                >
                  <Icon className={`h-4 w-4 ${active ? 'text-blue-400' : 'text-zinc-500'}`} />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Workspace Controls */}
        <div className="hidden md:block p-3 space-y-3 border-t border-zinc-800/80">
          {/* Worker Triggers */}
          <div className="rounded-lg border border-zinc-800/80 bg-[#111318] p-2.5 space-y-1.5">
            <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500 px-1">
              Workers
            </div>
            <button
              onClick={() => triggerWorker('scheduler')}
              disabled={runningWorker !== null}
              className="w-full flex items-center justify-between rounded-md px-2 py-1.5 text-[11px] text-zinc-300 hover:bg-zinc-800/80 disabled:opacity-50 transition"
            >
              <span className="inline-flex items-center gap-1.5">
                <Play className="h-3 w-3 text-emerald-400" />
                Run Scheduler Tick
              </span>
              {runningWorker === 'scheduler' && <RefreshCw className="h-3 w-3 animate-spin" />}
            </button>
            <button
              onClick={() => triggerWorker('poll')}
              disabled={runningWorker !== null}
              className="w-full flex items-center justify-between rounded-md px-2 py-1.5 text-[11px] text-zinc-300 hover:bg-zinc-800/80 disabled:opacity-50 transition"
            >
              <span className="inline-flex items-center gap-1.5">
                <Inbox className="h-3 w-3 text-blue-400" />
                Poll Replies &amp; Bounces
              </span>
              {runningWorker === 'poll' && <RefreshCw className="h-3 w-3 animate-spin" />}
            </button>
          </div>

          {/* Google Sheets Connection Card */}
          <div className="rounded-lg border border-zinc-800/80 bg-[#111318] p-2.5 text-[11px]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={`h-2 w-2 rounded-full shrink-0 ${
                    sheetsStatus.loading
                      ? 'bg-zinc-500'
                      : sheetsStatus.connected
                        ? 'bg-emerald-400'
                        : 'bg-amber-400'
                  }`}
                />
                <span className="font-medium text-zinc-200 truncate">
                  {sheetsStatus.loading
                    ? 'Connecting...'
                    : sheetsStatus.connected
                      ? sheetsStatus.spreadsheetTitle
                      : 'Sheet Disconnected'}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {sheetsStatus.spreadsheetUrl && (
                  <a
                    href={sheetsStatus.spreadsheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open Google Sheet"
                    className="p-1 text-zinc-400 hover:text-zinc-100"
                  >
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                <button
                  onClick={checkSheetsStatus}
                  title="Refresh connection"
                  className="p-1 text-zinc-400 hover:text-zinc-100"
                >
                  <RefreshCw className={`h-3 w-3 ${sheetsStatus.loading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>
            {!sheetsStatus.loading && !sheetsStatus.connected && sheetsStatus.error && (
              <p className="mt-1 text-[10px] text-amber-400/90 line-clamp-2">
                {sheetsStatus.error}
              </p>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-6 space-y-5">
          {notice && (
            <div
              className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs ${
                notice.type === 'ok'
                  ? 'border-emerald-500/25 bg-emerald-950/35 text-emerald-300'
                  : 'border-rose-500/25 bg-rose-950/35 text-rose-300'
              }`}
            >
              <div className="flex items-center gap-2">
                {notice.type === 'ok' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                )}
                <span>{notice.text}</span>
              </div>
              <button
                onClick={() => setNotice(null)}
                className="text-current/70 hover:text-current"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {activeNav === 'campaigns' && <CampaignsView onNotify={notify} />}
          {activeNav === 'leads' && (
            <LeadsView
              onNotify={notify}
              sheetsStatus={sheetsStatus}
              onRefreshSheetsStatus={checkSheetsStatus}
            />
          )}
          {activeNav === 'inboxes' && <InboxesView onNotify={notify} />}
          {activeNav === 'suppression' && <SuppressionView onNotify={notify} />}
        </div>
      </main>
    </div>
  );
}
