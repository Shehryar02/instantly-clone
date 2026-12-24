'use client';
import { errorText, fetchWithTimeout as fetch } from '@/lib/api/client';

import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useConfirm } from '@/components/ConfirmationProvider';
import { toast } from 'sonner';
import React, { useState, useEffect, useCallback } from 'react';
import {
  Send,
  Users,
  Mail,
  ShieldBan,
  RefreshCw,
  ExternalLink,
  Play,
  Inbox,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandMark';
import { dataChanged } from '@/components/useResource';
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
  const router = useRouter();
  const confirm = useConfirm();
  const [activeNav, setActiveNav] = useState('campaigns');

  const [sheetsStatus, setSheetsStatus] = useState({
    loading: true,
    connected: false,
    spreadsheetTitle: '',
    remoteRowCount: 0,
    spreadsheetUrl: '',
    error: '',
  });

  const [runningWorker, setRunningWorker] = useState(null);
  const [workerStatus, setWorkerStatus] = useState({ loading: true, stale: true, heartbeat: null, manualExecutionEnabled: false, outboundSendingEnabled: true, persistentStateReady: true });

  const refreshWorkerStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/workers/status');
      const data = await res.json();
      setWorkerStatus({ loading: false, stale: Boolean(data.stale), heartbeat: data.heartbeat || null, manualExecutionEnabled: Boolean(data.manualExecutionEnabled), outboundSendingEnabled: data.outboundSendingEnabled !== false, persistentStateReady: data.persistentStateReady !== false });
    } catch {
      setWorkerStatus({ loading: false, stale: true, heartbeat: null, manualExecutionEnabled: false, outboundSendingEnabled: null, persistentStateReady: false });
    }
  }, []);

  const notify = useCallback((type, text) => {
    const options = { id: `${type}:${text}` };
    if (type === 'ok') toast.success(text, options);
    else toast.error(text, { ...options, duration: 6500 });
  }, []);

  const checkSheetsStatus = useCallback(async () => {
    setSheetsStatus((prev) => ({ ...prev, loading: true }));
    try {
      const res = await fetch('/api/health');
      const data = await res.json();
      setSheetsStatus({
        loading: false,
        connected: Boolean(data.connected),
        spreadsheetTitle: data.databaseName || 'PostgreSQL',
        remoteRowCount: data.remoteRowCount || 0,
        spreadsheetUrl: '',
        error: errorText(data, ''),
      });
    } catch {
      setSheetsStatus({
        loading: false,
        connected: false,
        spreadsheetTitle: '',
        remoteRowCount: 0,
        spreadsheetUrl: '',
        error: 'Unable to check database connection.',
      });
    }
  }, []);

  useEffect(() => {
    Promise.resolve().then(checkSheetsStatus);
    Promise.resolve().then(refreshWorkerStatus);
    const timer = setInterval(refreshWorkerStatus, 20000);
    return () => clearInterval(timer);
  }, [checkSheetsStatus, refreshWorkerStatus]);

  useEffect(() => {
    const section = NAV_ITEMS.find((item) => item.id === activeNav)?.label || 'Campaigns';
    document.title = `${section} | OutreachFlow`;
  }, [activeNav]);

  const triggerWorker = async (worker) => {
    if (runningWorker || !workerStatus.manualExecutionEnabled) return;
    if (!await confirm({ title: worker === 'scheduler' ? 'Run scheduler now?' : 'Poll inboxes now?', description: worker === 'scheduler' ? 'Eligible running campaigns may send real emails immediately.' : 'Check connected inboxes and update replies, bounces and suppression records.', confirmLabel: worker === 'scheduler' ? 'Run scheduler' : 'Poll inboxes' })) return;
    setRunningWorker(worker);
    try {
      const res = await fetch('/api/workers/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ worker: worker === 'scheduler' ? 'scheduler' : 'inbox-poll' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(res.status === 401 ? 'Sign in again, then retry.' : errorText(data, 'Worker execution failed'));
      if (data.stats?.busy) { notify('ok', 'A worker is already running.'); return; }
      dataChanged();
      await checkSheetsStatus();
      await refreshWorkerStatus();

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
    <div className="outreach-workspace min-h-screen text-[#182230] flex flex-col md:flex-row">
      {/* Left Navigation Sidebar */}
      <aside className="workspace-sidebar shrink-0 flex flex-col justify-between">
        <div>
          <div className="workspace-brand flex-col !items-start !gap-1.5">
            <h1 className="sr-only">OutreachFlow</h1>
            <BrandLogo height={30} priority />
            <p className="!mt-0">Cold email campaigns and follow-ups</p>
          </div>

          {/* Nav Links */}
          <div className="nav-caption">WORKSPACE</div>
          <nav className="workspace-nav flex md:flex-col">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveNav(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`workspace-nav-item ${active ? 'is-active' : ''}`}
                >
                  <Icon className="h-[22px] w-[22px]" strokeWidth={1.8} />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="sidebar-brand-art" aria-hidden="true">
          <Image src="/icons/icon-192.png" alt="" width={120} height={120} className="sidebar-brand-plane opacity-85" />
        </div>
        {/* Bottom Workspace Controls */}
        <div className="sidebar-controls space-y-3">
          {/* Worker Triggers */}
          <div className="worker-panel space-y-1.5">
            <div className="text-[10px] font-medium uppercase tracking-wider text-[#98a2b3] px-1">
              Workers
            </div>
            <p className={`px-1 text-[11px] ${workerStatus.stale || workerStatus.outboundSendingEnabled === false ? 'text-amber-700' : 'text-emerald-700'}`}>
              {workerStatus.loading
                ? 'Checking worker…'
                : workerStatus.outboundSendingEnabled === false
                  ? 'Outbound sending is disabled.'
                  : workerStatus.stale
                  ? 'Heartbeat stale. Check the worker service.'
                  : `Worker live${workerStatus.heartbeat?.scheduler?.sent != null ? ` · last tick sent ${workerStatus.heartbeat.scheduler.sent}` : ''}`}
            </p>
            <button
              onClick={() => triggerWorker('scheduler')}
              disabled={runningWorker !== null || !workerStatus.manualExecutionEnabled}
              className="w-full flex items-center justify-between rounded-md px-2 py-1.5 text-[11px] text-[#475467] hover:bg-[#eaecf0]/80 disabled:opacity-50 transition"
            >
              <span className="inline-flex items-center gap-1.5">
                <Play className="h-3 w-3 text-emerald-600" />
                Run Scheduler Tick
              </span>
              {runningWorker === 'scheduler' && <RefreshCw className="h-3 w-3 animate-spin" />}
            </button>
            <button
              onClick={() => triggerWorker('poll')}
              disabled={runningWorker !== null || !workerStatus.manualExecutionEnabled}
              className="w-full flex items-center justify-between rounded-md px-2 py-1.5 text-[11px] text-[#475467] hover:bg-[#eaecf0]/80 disabled:opacity-50 transition"
            >
              <span className="inline-flex items-center gap-1.5">
                <Inbox className="h-3 w-3 text-blue-600" />
                Poll Replies &amp; Bounces
              </span>
              {runningWorker === 'poll' && <RefreshCw className="h-3 w-3 animate-spin" />}
            </button>
          </div>

<details className="worker-settings"><summary>Worker actions</summary>
            <div className="mobile-worker-actions">
              <button disabled={runningWorker !== null || !workerStatus.manualExecutionEnabled} onClick={() => triggerWorker('scheduler')}><Play size={13} /> Run scheduler</button>
              <button disabled={runningWorker !== null || !workerStatus.manualExecutionEnabled} onClick={() => triggerWorker('poll')}><Inbox size={13} /> Poll replies</button>
            </div>
          </details>
          {/* Google Sheets Connection Card */}
          <div className="connection-panel text-[11px]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={`h-2 w-2 rounded-full shrink-0 ${
                    sheetsStatus.loading
                      ? 'bg-[#d0d5dd]'
                      : sheetsStatus.connected
                        ? 'bg-emerald-400'
                        : 'bg-amber-400'
                  }`}
                />
                <span className="font-medium text-[#344054] truncate">
                  {sheetsStatus.loading
                    ? 'Connecting...'
                    : sheetsStatus.connected
                      ? sheetsStatus.spreadsheetTitle
                      : 'DB Disconnected'}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {sheetsStatus.spreadsheetUrl && (
                  <a
                    href={sheetsStatus.spreadsheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open Google Sheet"
                    className="p-1 text-[#667085] hover:text-[#182230]"
                  >
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                <button
                  onClick={checkSheetsStatus}
                  title="Refresh connection"
                  className="p-1 text-[#667085] hover:text-[#182230]"
                >
                  <RefreshCw className={`h-3 w-3 ${sheetsStatus.loading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>
            {!sheetsStatus.loading && !sheetsStatus.connected && sheetsStatus.error && (
              <p className="mt-1 text-[10px] text-amber-600/90 line-clamp-2">
                {sheetsStatus.error}
              </p>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="workspace-main flex-1 min-w-0">
        <div className="workspace-topbar">
          <div className="workspace-breadcrumb"><span>Workspace</span><span className="breadcrumb-separator">/</span><strong>{NAV_ITEMS.find((item) => item.id === activeNav)?.label}</strong></div>
          <span className={`workspace-connection ${sheetsStatus.connected ? 'is-connected' : ''}`}><span />{sheetsStatus.loading ? 'Connecting to DB' : sheetsStatus.connected ? 'PostgreSQL connected' : 'DB disconnected'}</span>
          <button
            type="button"
            className="text-xs text-[#667085] hover:text-[#182230]"
            onClick={async () => {
              await fetch('/api/auth/logout', { method: 'POST' });
              router.push('/login');
              router.refresh();
            }}
          >
            Sign out
          </button>
        </div>
        <div className="workspace-content space-y-5">
          <div hidden={activeNav !== 'campaigns'}><CampaignsView onNotify={notify} workerStale={!workerStatus.loading && workerStatus.stale} /></div>
          <div hidden={activeNav !== 'leads'}><LeadsView onNotify={notify} sheetsStatus={sheetsStatus} onRefreshSheetsStatus={checkSheetsStatus} /></div>
          <div hidden={activeNav !== 'inboxes'}><InboxesView onNotify={notify} /></div>
          <div hidden={activeNav !== 'suppression'}><SuppressionView onNotify={notify} /></div>
        </div>
      </main>
    </div>
  );
}
