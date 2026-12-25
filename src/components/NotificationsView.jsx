'use client';

import React, { useEffect, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCheck,
  CheckCircle2,
  Info,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import { requestJson } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';
import { useUrlParam } from '@/lib/url-state';
import { useNewRowIds } from '@/lib/motion';
import { useWorkspaceStore } from '@/lib/store/workspace-store';
import { ALERT_TYPES } from '@/lib/monitoring/alert-types';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Tabs from '@/components/ui/Tabs';
import EmptyState from '@/components/ui/EmptyState';
import { NotificationsSkeleton, useDelayedLoading } from '@/components/ui/Skeleton';
import { Field, Select } from '@/components/ui/FormControls';
import RequestError from '@/components/RequestError';
import { notify } from '@/components/ui/Toast';

function severityBadge(severity) {
  if (severity === 'critical') return { tone: 'rose', label: 'Critical', icon: ShieldAlert };
  if (severity === 'warning') return { tone: 'amber', label: 'Warning', icon: AlertTriangle };
  return { tone: 'blue', label: 'Info', icon: Info };
}

export default function NotificationsView({ onNavigate }) {
  const queryClient = useQueryClient();
  const [severityFilter, setSeverityFilter] = useUrlParam('severity', 'all', {
    allowedValues: ['all', 'critical', 'warning', 'info'],
  });
  const [statusFilter, setStatusFilter] = useUrlParam('alertStatus', 'open', {
    allowedValues: ['open', 'resolved', 'all'],
  });

  const notifPrefs = useWorkspaceStore((s) => s.notifPrefs);
  const hydrateNotifPrefs = useWorkspaceStore((s) => s.hydrateNotifPrefs);
  const setMinToastSeverity = useWorkspaceStore((s) => s.setMinToastSeverity);
  const toggleAlertType = useWorkspaceStore((s) => s.toggleAlertType);

  useEffect(() => {
    hydrateNotifPrefs();
  }, [hydrateNotifPrefs]);

  const alertsQuery = useQuery({
    queryKey: queryKeys.alerts(),
    queryFn: ({ signal }) => requestJson('/api/alerts', { signal }),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });

  const showSkeleton = useDelayedLoading(alertsQuery.isLoading, 150);
  const allAlerts = useMemo(() => alertsQuery.data?.alerts || [], [alertsQuery.data]);
  const newAlertIds = useNewRowIds(allAlerts, (a) => a.id, alertsQuery.isLoading);

  const filtered = useMemo(() => {
    return allAlerts.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (severityFilter !== 'all' && a.severity !== severityFilter) return false;
      return true;
    });
  }, [allAlerts, statusFilter, severityFilter]);

  const patchMutation = useMutation({
    mutationFn: (payload) =>
      requestJson('/api/alerts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: [...queryKeys.all, 'alerts'] });
      if (vars.action === 'mark_all_read') notify('ok', 'All notifications marked as read.');
      else if (vars.action === 'resolve') notify('ok', 'Alert marked as resolved.');
    },
    onError: (err) => notify('err', err),
  });

  const testAlertMutation = useMutation({
    mutationFn: () =>
      requestJson('/api/alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create_test_alert' }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [...queryKeys.all, 'alerts'] });
      notify('ok', 'Test in-app alert created.');
    },
    onError: (err) => notify('err', err),
  });

  const openCount = allAlerts.filter((a) => a.status === 'open').length;
  const resolvedCount = allAlerts.filter((a) => a.status === 'resolved').length;
  const unreadCount = alertsQuery.data?.unreadCount || 0;

  return (
    <div className="space-y-6 min-w-0">
      <PageHeader
        title="Notifications"
        description="In-app health alerts for workers, mailboxes, campaigns, and delivery safeguards. No alert emails are ever sent."
        secondaryActions={
          <>
            <Button variant="secondary" onClick={() => alertsQuery.refetch()} loading={alertsQuery.isFetching}>
              <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              Refresh
            </Button>
            <Button
              variant="secondary"
              disabled={unreadCount === 0}
              loading={patchMutation.isPending && patchMutation.variables?.action === 'mark_all_read'}
              onClick={() => patchMutation.mutate({ action: 'mark_all_read' })}
            >
              <CheckCheck className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              Mark all read
            </Button>
          </>
        }
        primaryAction={
          <Button
            variant="primary"
            loading={testAlertMutation.isPending}
            onClick={() => testAlertMutation.mutate()}
          >
            <Bell className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            Create test alert
          </Button>
        }
      />

      <RequestError error={alertsQuery.error?.message} onRetry={() => alertsQuery.refetch()} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          items={[
            { value: 'open', label: 'Open', count: openCount },
            { value: 'resolved', label: 'Resolved', count: resolvedCount },
            { value: 'all', label: 'All', count: allAlerts.length },
          ]}
          value={statusFilter}
          onChange={setStatusFilter}
          ariaLabel="Filter notifications by status"
        />
        <Tabs
          items={[
            { value: 'all', label: 'All severities' },
            { value: 'critical', label: 'Critical' },
            { value: 'warning', label: 'Warning' },
            { value: 'info', label: 'Info' },
          ]}
          value={severityFilter}
          onChange={setSeverityFilter}
          ariaLabel="Filter notifications by severity"
        />
      </div>

      {alertsQuery.isLoading ? (
        showSkeleton ? <NotificationsSkeleton /> : <div className="min-h-[240px]" aria-busy="true" />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Bell}
          title={statusFilter === 'open' ? 'No open alerts' : 'No matching notifications'}
          description="System health checks run automatically in the background and report any issues here."
        />
      ) : (
        <div className="of-content-reveal of-surface-card divide-y divide-[#f1f5f9] overflow-hidden">
          {filtered.map((alert) => {
            const meta = severityBadge(alert.severity);
            const Icon = meta.icon;
            const isNew = newAlertIds.has(alert.id);
            return (
              <div
                key={alert.id}
                className={`p-4 sm:p-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between transition-colors duration-[var(--of-dur-fast)] ${
                  !alert.read && alert.status === 'open' ? 'bg-[#eff4ff]/35' : 'bg-white'
                } ${isNew ? 'of-row-enter' : ''}`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span className="mt-0.5 shrink-0">
                    <Icon
                      className={`h-5 w-5 ${
                        alert.severity === 'critical'
                          ? 'text-[#be123c]'
                          : alert.severity === 'warning'
                            ? 'text-[#b45309]'
                            : 'text-[#155eef]'
                      }`}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </span>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[15px] font-semibold text-[#0f172a]">{alert.title}</h2>
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                      <Badge tone={alert.status === 'open' ? 'neutral' : 'green'}>
                        {alert.status === 'open' ? 'Open' : 'Resolved'}
                      </Badge>
                      {alert.occurrences > 1 ? (
                        <span className="text-[12px] font-medium text-[#64748b]">
                          ×{alert.occurrences}
                        </span>
                      ) : null}
                    </div>
                    {alert.details ? (
                      <p className="text-[13px] leading-5 text-[#334155]">{alert.details}</p>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-3 text-[12px] text-[#64748b]">
                      <span>Last seen: {alert.last_seen ? new Date(alert.last_seen).toLocaleString() : '—'}</span>
                      {alert.campaign_id ? (
                        <button
                          type="button"
                          onClick={() => onNavigate?.('campaigns')}
                          className="inline-flex items-center gap-1 font-semibold text-[#155eef] hover:underline"
                        >
                          Open Campaigns
                          <ArrowRight className="h-3 w-3" strokeWidth={1.75} />
                        </button>
                      ) : null}
                      {alert.inbox_id ? (
                        <button
                          type="button"
                          onClick={() => onNavigate?.('inboxes')}
                          className="inline-flex items-center gap-1 font-semibold text-[#155eef] hover:underline"
                        >
                          Open Inboxes
                          <ArrowRight className="h-3 w-3" strokeWidth={1.75} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {!alert.read && alert.id !== 'synthetic-db-down' ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={patchMutation.isPending}
                      onClick={() => patchMutation.mutate({ action: 'mark_read', id: alert.id })}
                    >
                      Mark read
                    </Button>
                  ) : null}
                  {alert.status === 'open' && alert.id !== 'synthetic-db-down' ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={patchMutation.isPending}
                      onClick={() => patchMutation.mutate({ action: 'resolve', id: alert.id })}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      Resolve
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Notification Settings Section */}
      <section className="of-surface-card p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e8f0] pb-4">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-4 w-4 text-[#155eef]" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <h2 className="text-[16px] font-semibold text-[#0f172a]">Notification settings</h2>
              <p className="text-[13px] text-[#475569]">
                Control which in-app alerts trigger live toasts in your browser. All alerts remain strictly inside the dashboard.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="secondary"
            loading={testAlertMutation.isPending}
            onClick={() => testAlertMutation.mutate()}
          >
            Create test alert
          </Button>
        </div>

        <div className="max-w-xs">
          <Field label="Minimum severity for live toasts" htmlFor="min-toast-sev">
            <Select
              id="min-toast-sev"
              value={notifPrefs.minToastSeverity}
              onChange={(e) => setMinToastSeverity(e.target.value)}
            >
              <option value="critical">Critical only</option>
              <option value="warning">Warning and critical</option>
              <option value="info">All severities (info, warning, critical)</option>
            </Select>
          </Field>
        </div>

        <div className="space-y-2">
          <div className="text-[13px] font-semibold text-[#0f172a]">Alert types enabled for toasts</div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {ALERT_TYPES.map((item) => {
              const enabled = !(notifPrefs.disabledTypes || []).includes(item.type);
              return (
                <label
                  key={item.type}
                  className="flex items-center justify-between gap-2 rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] px-3 py-2.5 text-[13px] cursor-pointer"
                >
                  <span className="text-[#0f172a] font-medium">{item.label}</span>
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={() => toggleAlertType(item.type)}
                    className="h-4 w-4 rounded border-[#cbd5e1]"
                  />
                </label>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
