'use client';

import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Tooltip from '@radix-ui/react-tooltip';
import {
  Activity,
  Bell,
  Inbox,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Play,
  RefreshCw,
  Send,
  ShieldBan,
  Users,
} from 'lucide-react';
import { fetchWithTimeout as fetch, errorText, requestJson } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';
import { useWorkspaceStore } from '@/lib/store/workspace-store';
import { useUrlParam } from '@/lib/url-state';
import { useConfirm } from '@/components/ConfirmationProvider';
import { dataChanged } from '@/components/useResource';
import BrandMark, { BrandLogo } from '@/components/BrandMark';
import Drawer from '@/components/ui/Drawer';
import ConnectionBanner from '@/components/ui/ConnectionBanner';
import SectionErrorBoundary from '@/components/ui/SectionErrorBoundary';
import { OverviewSkeleton } from '@/components/ui/Skeleton';
import { notify, runWithToast } from '@/components/ui/Toast';
import NotificationBell from '@/components/NotificationBell';
import CriticalAlertBanner from '@/components/CriticalAlertBanner';
import OverviewView from '@/components/OverviewView';
import CampaignsView from '@/components/CampaignsView';
import LeadsView from '@/components/LeadsView';
import InboxesView from '@/components/InboxesView';
import SuppressionView from '@/components/SuppressionView';
import ActivityView from '@/components/ActivityView';
import NotificationsView from '@/components/NotificationsView';

const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'campaigns', label: 'Campaigns', icon: Send },
  { id: 'leads', label: 'Leads', icon: Users },
  { id: 'inboxes', label: 'Inboxes', icon: Mail },
  { id: 'suppression', label: 'Suppression', icon: ShieldBan },
  { id: 'activity', label: 'Activity', icon: Activity },
  { id: 'notifications', label: 'Notifications', icon: Bell },
];

const NAV_IDS = NAV_ITEMS.map((item) => item.id);
const SEVERITY_RANK = { info: 1, warning: 2, critical: 3 };

export default function OutreachWorkspacePage() {
  const router = useRouter();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const [activeNav, setActiveNav] = useUrlParam('tab', 'overview', { push: true, allowedValues: NAV_IDS });
  const drawerOpen = useWorkspaceStore((s) => s.drawerOpen);
  const setDrawerOpen = useWorkspaceStore((s) => s.setDrawerOpen);
  const notifPrefs = useWorkspaceStore((s) => s.notifPrefs);
  const hydrateNotifPrefs = useWorkspaceStore((s) => s.hydrateNotifPrefs);
  const [openCreateCampaignSignal, setOpenCreateCampaignSignal] = useState(0);
  const [runningWorker, setRunningWorker] = useState(null);
  const seenAlertIdsRef = useRef(null);

  useEffect(() => {
    hydrateNotifPrefs();
  }, [hydrateNotifPrefs]);

  const healthQuery = useQuery({
    queryKey: queryKeys.health(),
    queryFn: async () => {
      const res = await fetch('/api/health');
      const data = await res.json().catch(() => ({}));
      return {
        connected: Boolean(data.connected),
        databaseName: data.databaseName || 'PostgreSQL',
        error: res.ok ? '' : errorText(data, 'Database unavailable'),
      };
    },
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });

  const workerQuery = useQuery({
    queryKey: queryKeys.workerStatus(),
    queryFn: async () => {
      const res = await fetch('/api/workers/status');
      const data = await res.json().catch(() => ({}));
      return {
        stale: Boolean(data.stale),
        heartbeat: data.heartbeat || null,
        manualExecutionEnabled: Boolean(data.manualExecutionEnabled),
        outboundSendingEnabled: data.outboundSendingEnabled !== false,
        persistentStateReady: data.persistentStateReady !== false,
      };
    },
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });

  const alertsQuery = useQuery({
    queryKey: queryKeys.alerts('summary'),
    queryFn: () => requestJson('/api/alerts?status=all'),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });

  const dbStatus = {
    loading: healthQuery.isPending,
    connected: Boolean(healthQuery.data?.connected),
    databaseName: healthQuery.data?.databaseName || 'PostgreSQL',
    error: healthQuery.data?.error || (healthQuery.error ? healthQuery.error.message : ''),
  };

  const workerStatus = {
    loading: workerQuery.isPending,
    stale: workerQuery.isError ? true : Boolean(workerQuery.data?.stale),
    heartbeat: workerQuery.data?.heartbeat || null,
    manualExecutionEnabled: Boolean(workerQuery.data?.manualExecutionEnabled),
    outboundSendingEnabled: workerQuery.isError ? null : workerQuery.data?.outboundSendingEnabled !== false,
    persistentStateReady: workerQuery.isError ? false : workerQuery.data?.persistentStateReady !== false,
  };

  const allAlerts = useMemo(() => alertsQuery.data?.alerts || [], [alertsQuery.data]);
  const unreadCount = Number(alertsQuery.data?.unreadCount || 0);
  const openCriticalAlerts = useMemo(
    () => allAlerts.filter((a) => a.status === 'open' && a.severity === 'critical'),
    [allAlerts]
  );

  // Toast newly arrived open alerts on subsequent 30s polls
  useEffect(() => {
    if (!alertsQuery.data?.alerts) return;
    const openAlerts = alertsQuery.data.alerts.filter((a) => a.status === 'open');
    if (seenAlertIdsRef.current === null) {
      seenAlertIdsRef.current = new Set(openAlerts.map((a) => a.id));
      return;
    }
    const minRank = SEVERITY_RANK[notifPrefs.minToastSeverity] || 2;
    const disabled = new Set(notifPrefs.disabledTypes || []);
    for (const alert of openAlerts) {
      if (!seenAlertIdsRef.current.has(alert.id)) {
        seenAlertIdsRef.current.add(alert.id);
        const rank = SEVERITY_RANK[alert.severity] || 1;
        if (rank >= minRank && !disabled.has(alert.type)) {
          const toastType = alert.severity === 'critical' ? 'err' : alert.severity === 'warning' ? 'warn' : 'info';
          notify(toastType, alert.title);
        }
      }
    }
  }, [alertsQuery.data, notifPrefs]);

  useEffect(() => {
    const section = NAV_ITEMS.find((item) => item.id === activeNav)?.label || 'Workspace';
    document.title = `${section} | OutreachFlow`;
  }, [activeNav]);

  useEffect(() => {
    const onExpired = () => {
      notify('err', 'Your session expired. Please log in again.');
      router.replace('/login?next=/dashboard');
    };
    window.addEventListener('outreach:session-expired', onExpired);
    return () => window.removeEventListener('outreach:session-expired', onExpired);
  }, [router]);

  const checkDbStatus = () => queryClient.invalidateQueries({ queryKey: queryKeys.health() });
  const refreshAllStatus = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.health() });
    queryClient.invalidateQueries({ queryKey: queryKeys.workerStatus() });
    queryClient.invalidateQueries({ queryKey: [...queryKeys.all, 'alerts'] });
  };

  const handleMarkAlertRead = async (id) => {
    try {
      await requestJson('/api/alerts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'mark_read', id }),
      });
      queryClient.invalidateQueries({ queryKey: [...queryKeys.all, 'alerts'] });
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Unable to mark alert as read.');
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await requestJson('/api/alerts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'mark_all_read' }),
      });
      queryClient.invalidateQueries({ queryKey: [...queryKeys.all, 'alerts'] });
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Unable to mark alerts as read.');
    }
  };

  const handleLogout = async () => {
    try {
      await runWithToast(
        'Signing out…',
        async () => {
          await fetch('/api/auth/logout', { method: 'POST' });
        },
        'Signed out.'
      );
      router.push('/login');
      router.refresh();
    } catch {
      // handled by runWithToast
    }
  };

  const triggerWorker = async (worker) => {
    if (runningWorker || !workerStatus.manualExecutionEnabled) return;
    const approved = await confirm({
      title: worker === 'scheduler' ? 'Run scheduler now?' : 'Poll inboxes now?',
      description:
        worker === 'scheduler'
          ? 'Eligible running campaigns may send real emails immediately.'
          : 'Check connected inboxes and update replies, bounces, and suppression records.',
      confirmLabel: worker === 'scheduler' ? 'Run scheduler' : 'Poll inboxes',
    });
    if (!approved) return;

    setRunningWorker(worker);
    try {
      await runWithToast(
        worker === 'scheduler' ? 'Running scheduler…' : 'Polling inboxes…',
        async () => {
          const res = await fetch('/api/workers/run', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ worker: worker === 'scheduler' ? 'scheduler' : 'inbox-poll' }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(res.status === 401 ? 'Your session expired. Please log in again.' : errorText(data, 'Worker execution failed.'));
          }
          dataChanged();
          refreshAllStatus();
          return data;
        },
        (data) => {
          if (data.stats?.busy) return 'A worker is already running.';
          const s = data.stats || {};
          return worker === 'scheduler'
            ? `Scheduler complete: ${s.sent || 0} sent, ${s.skipped || 0} skipped, ${s.deferred || 0} deferred.`
            : `Inbox poll complete: ${s.replies || 0} replies, ${s.oooDelayed || 0} OOO delayed, ${s.bounces || 0} bounces.`;
        }
      );
    } finally {
      setRunningWorker(null);
    }
  };

  const handleSelectNav = (id) => {
    setActiveNav(id);
    setDrawerOpen(false);
  };

  const handleOpenCreateCampaign = () => {
    setActiveNav('campaigns');
    setDrawerOpen(false);
    setOpenCreateCampaignSignal((n) => n + 1);
  };

  const workerStatusText = workerStatus.loading
    ? 'Checking worker…'
    : workerStatus.outboundSendingEnabled === false
      ? 'Sending paused (safe mode)'
      : workerStatus.stale
        ? 'Worker heartbeat stale'
        : 'Worker live';

  const renderSidebarFooter = (compact = false) => (
    <div className={`border-t border-[#e2e8f0] ${compact ? 'p-2 flex flex-col items-center gap-2' : 'p-4 space-y-3'}`}>
      {!compact ? (
        <div className="rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc] p-3 space-y-2 text-[12px]">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 font-medium text-[#0f172a]">
              <span
                className={`h-2 w-2 rounded-full ${
                  dbStatus.loading ? 'bg-[#94a3b8]' : dbStatus.connected ? 'bg-[#10b981]' : 'bg-[#f59e0b]'
                }`}
              />
              {dbStatus.loading ? 'Connecting…' : dbStatus.connected ? dbStatus.databaseName : 'DB disconnected'}
            </span>
            <button
              type="button"
              onClick={checkDbStatus}
              aria-label="Refresh database status"
              className="rounded p-1 text-[#475569] hover:bg-[#e2e8f0] hover:text-[#0f172a]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${healthQuery.isFetching ? 'animate-spin' : ''}`} strokeWidth={1.75} />
            </button>
          </div>
          <div className="flex items-center gap-2 text-[#475569]">
            <span
              className={`h-2 w-2 rounded-full ${
                workerStatus.loading
                  ? 'bg-[#94a3b8]'
                  : workerStatus.stale || workerStatus.outboundSendingEnabled === false
                    ? 'bg-[#f59e0b]'
                    : 'bg-[#10b981]'
              }`}
            />
            <span>{workerStatusText}</span>
          </div>
          {workerStatus.manualExecutionEnabled ? (
            <div className="flex gap-1.5 pt-1">
              <button
                type="button"
                disabled={runningWorker !== null}
                onClick={() => triggerWorker('scheduler')}
                className="flex-1 inline-flex items-center justify-center gap-1 rounded-[6px] border border-[#cbd5e1] bg-white px-2 py-1.5 text-[11px] font-semibold text-[#334155] hover:bg-[#f1f5f9] disabled:opacity-50"
              >
                <Play className="h-3 w-3" strokeWidth={1.75} />
                Send tick
              </button>
              <button
                type="button"
                disabled={runningWorker !== null}
                onClick={() => triggerWorker('poll')}
                className="flex-1 inline-flex items-center justify-center gap-1 rounded-[6px] border border-[#cbd5e1] bg-white px-2 py-1.5 text-[11px] font-semibold text-[#334155] hover:bg-[#f1f5f9] disabled:opacity-50"
              >
                <Inbox className="h-3 w-3" strokeWidth={1.75} />
                Poll
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {compact ? (
        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Log out"
              className="flex h-11 w-11 items-center justify-center rounded-[8px] text-[#475569] hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-2 focus-visible:outline-[#155eef]"
            >
              <LogOut className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content
              side="right"
              sideOffset={8}
              className="of-popover-in z-50 rounded-[6px] bg-[#0f172a] px-2.5 py-1.5 text-[12px] font-medium text-white shadow-md"
            >
              Logout
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>
      ) : (
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full min-h-[40px] items-center gap-3 rounded-[8px] px-3 text-[14px] font-medium text-[#334155] hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-2 focus-visible:outline-[#155eef]"
        >
          <LogOut className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>Logout</span>
        </button>
      )}
    </div>
  );

  const serverDown = !healthQuery.isPending && (healthQuery.isError || !dbStatus.connected);

  return (
    <Tooltip.Provider delayDuration={150}>
      <div className="of-workspace-bg min-h-[100dvh] w-full text-[#0f172a] flex flex-col md:flex-row">
        {/* Mobile Top Bar (<768px) */}
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between border-b border-[#e2e8f0] bg-white px-4 md:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-11 w-11 items-center justify-center rounded-[8px] border border-[#cbd5e1] bg-white text-[#0f172a] hover:bg-[#f8fafc] focus-visible:outline-2 focus-visible:outline-[#155eef]"
            >
              <Menu className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </button>
            <BrandLogo height={26} priority />
          </div>
          <div className="flex items-center gap-2">
            {workerStatus.outboundSendingEnabled === false ? (
              <span className="rounded-full border border-[#fde68a] bg-[#fffbeb] px-2 py-0.5 text-[11px] font-semibold text-[#92400e] whitespace-nowrap">
                Safe mode
              </span>
            ) : null}
            <NotificationBell
              alerts={allAlerts}
              unreadCount={unreadCount}
              onMarkAllRead={handleMarkAllRead}
              onOpenNotifications={() => handleSelectNav('notifications')}
              onSelectAlert={(alert) => {
                handleMarkAlertRead(alert.id);
                handleSelectNav(alert.inbox_id ? 'inboxes' : alert.campaign_id ? 'campaigns' : 'notifications');
              }}
            />
          </div>
        </header>

        {/* Mobile Slide-In Drawer (<768px) */}
        <Drawer open={drawerOpen} onOpenChange={setDrawerOpen} title="OutreachFlow">
          <div className="flex h-full flex-col justify-between">
            <nav aria-label="Workspace navigation" className="p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectNav(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex w-full min-h-[44px] items-center justify-between gap-3 rounded-[8px] px-3 text-[15px] font-medium transition-colors ${
                      active
                        ? 'bg-[#eff4ff] text-[#155eef] font-semibold'
                        : 'text-[#334155] hover:bg-[#f8fafc] hover:text-[#0f172a]'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'notifications' && unreadCount > 0 ? (
                      <span className="inline-flex min-w-[20px] items-center justify-center rounded-full bg-[#be123c] px-1.5 py-0.5 text-[11px] font-bold text-white tabular-nums">
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>
            {renderSidebarFooter(false)}
          </div>
        </Drawer>

        {/* Tablet Icon Rail (768px–1279px) */}
        <aside className="relative z-20 hidden md:flex xl:hidden sticky top-0 h-[100dvh] w-[72px] shrink-0 flex-col justify-between border-r border-[#e2e8f0] bg-white">
          <div className="flex flex-col items-center py-4 gap-4">
            <div className="flex h-10 w-10 items-center justify-center">
              <BrandMark size={30} priority />
            </div>
            <nav aria-label="Workspace navigation" className="flex flex-col items-center gap-1.5 w-full px-2">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <Tooltip.Root key={item.id}>
                    <Tooltip.Trigger asChild>
                      <button
                        type="button"
                        onClick={() => handleSelectNav(item.id)}
                        aria-label={item.label}
                        aria-current={active ? 'page' : undefined}
                        className={`relative flex h-11 w-11 items-center justify-center rounded-[8px] transition-colors focus-visible:outline-2 focus-visible:outline-[#155eef] ${
                          active
                            ? 'bg-[#eff4ff] text-[#155eef]'
                            : 'text-[#475569] hover:bg-[#f1f5f9] hover:text-[#0f172a]'
                        }`}
                      >
                        <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                        {item.id === 'notifications' && unreadCount > 0 ? (
                          <span className="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-[#be123c] ring-2 ring-white" />
                        ) : null}
                      </button>
                    </Tooltip.Trigger>
                    <Tooltip.Portal>
                      <Tooltip.Content
                        side="right"
                        sideOffset={8}
                        className="of-popover-in z-50 rounded-[6px] bg-[#0f172a] px-2.5 py-1.5 text-[12px] font-medium text-white shadow-md"
                      >
                        {item.label}
                      </Tooltip.Content>
                    </Tooltip.Portal>
                  </Tooltip.Root>
                );
              })}
            </nav>
          </div>
          {renderSidebarFooter(true)}
        </aside>

        {/* Desktop Fixed Sidebar (1280px+) */}
        <aside className="relative z-20 hidden xl:flex sticky top-0 h-[100dvh] w-[248px] shrink-0 flex-col justify-between border-r border-[#e2e8f0] bg-white">
          <div>
            <div className="flex h-16 items-center border-b border-[#f1f5f9] px-5">
              <BrandLogo height={28} priority />
            </div>
            <nav aria-label="Workspace navigation" className="p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectNav(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex w-full min-h-[40px] items-center justify-between gap-3 rounded-[8px] px-3 text-[14px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[#155eef] ${
                      active
                        ? 'bg-[#eff4ff] text-[#155eef] font-semibold'
                        : 'text-[#334155] hover:bg-[#f8fafc] hover:text-[#0f172a]'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'notifications' && unreadCount > 0 ? (
                      <span className="inline-flex min-w-[20px] items-center justify-center rounded-full bg-[#be123c] px-1.5 py-0.5 text-[11px] font-bold text-white tabular-nums">
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>
          </div>
          {renderSidebarFooter(false)}
        </aside>

        {/* Main Workspace Canvas */}
        <main className="relative z-10 flex-1 min-w-0 flex flex-col">
          {/* Desktop / Tablet Top Bar with Notification Bell */}
          <div className="hidden md:flex sticky top-0 z-20 h-14 shrink-0 items-center justify-between border-b border-[#e2e8f0] bg-white/95 px-6 lg:px-8">
            <div className="flex items-center gap-2 text-[13px] text-[#475569]">
              <span className="font-semibold text-[#0f172a]">
                {NAV_ITEMS.find((i) => i.id === activeNav)?.label}
              </span>
              {workerStatus.outboundSendingEnabled === false ? (
                <span className="rounded-full border border-[#fde68a] bg-[#fffbeb] px-2.5 py-0.5 text-[11px] font-semibold text-[#92400e]">
                  Safe mode · Outbound sending disabled
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <NotificationBell
                alerts={allAlerts}
                unreadCount={unreadCount}
                onMarkAllRead={handleMarkAllRead}
                onOpenNotifications={() => handleSelectNav('notifications')}
                onSelectAlert={(alert) => {
                  handleMarkAlertRead(alert.id);
                  handleSelectNav(alert.inbox_id ? 'inboxes' : alert.campaign_id ? 'campaigns' : 'notifications');
                }}
              />
            </div>
          </div>

          <ConnectionBanner
            serverDown={serverDown}
            onRetry={refreshAllStatus}
          />
          <CriticalAlertBanner
            criticalAlerts={openCriticalAlerts}
            onOpenNotifications={() => handleSelectNav('notifications')}
          />

          <div
            key={activeNav}
            className="of-view-enter mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8 min-w-0"
          >
            <SectionErrorBoundary sectionName={NAV_ITEMS.find((i) => i.id === activeNav)?.label || 'Section'}>
              <Suspense fallback={<OverviewSkeleton />}>
                {activeNav === 'overview' ? (
                  <OverviewView
                    onNavigate={handleSelectNav}
                    onCreateCampaign={handleOpenCreateCampaign}
                  />
                ) : null}
                {activeNav === 'campaigns' ? (
                  <CampaignsView
                    onNotify={notify}
                    workerStale={!workerStatus.loading && workerStatus.stale}
                    outboundSendingEnabled={workerStatus.outboundSendingEnabled !== false}
                    openCreateSignal={openCreateCampaignSignal}
                  />
                ) : null}
                {activeNav === 'leads' ? (
                  <LeadsView
                    onNotify={notify}
                    sheetsStatus={{
                      loading: dbStatus.loading,
                      connected: dbStatus.connected,
                      spreadsheetTitle: dbStatus.databaseName,
                      error: dbStatus.error,
                    }}
                    onRefreshSheetsStatus={checkDbStatus}
                  />
                ) : null}
                {activeNav === 'inboxes' ? <InboxesView onNotify={notify} /> : null}
                {activeNav === 'suppression' ? <SuppressionView onNotify={notify} /> : null}
                {activeNav === 'activity' ? <ActivityView /> : null}
                {activeNav === 'notifications' ? (
                  <NotificationsView onNavigate={handleSelectNav} />
                ) : null}
              </Suspense>
            </SectionErrorBoundary>
          </div>
        </main>
      </div>
    </Tooltip.Provider>
  );
}
