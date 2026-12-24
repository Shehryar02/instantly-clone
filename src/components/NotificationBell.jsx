'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Bell, CheckCheck, Info, ShieldAlert } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';

function severityIcon(severity) {
  if (severity === 'critical') return <ShieldAlert className="h-4 w-4 text-[#be123c] shrink-0" strokeWidth={1.75} />;
  if (severity === 'warning') return <AlertTriangle className="h-4 w-4 text-[#b45309] shrink-0" strokeWidth={1.75} />;
  return <Info className="h-4 w-4 text-[#155eef] shrink-0" strokeWidth={1.75} />;
}

export default function NotificationBell({
  alerts = [],
  unreadCount = 0,
  onMarkAllRead,
  onOpenNotifications,
  onSelectAlert,
  markingAll = false,
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const openAlerts = alerts.filter((a) => a.status === 'open').slice(0, 6);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
        aria-expanded={open}
        aria-haspopup="menu"
        className="relative inline-flex h-10 w-10 items-center justify-center rounded-[8px] border border-[#e2e8f0] bg-white text-[#334155] hover:bg-[#f8fafc] hover:text-[#0f172a] transition-colors focus-visible:outline-2 focus-visible:outline-[#155eef]"
      >
        <Bell className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
        {unreadCount > 0 ? (
          <span
            data-testid="unread-badge"
            className="absolute -right-1 -top-1 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#be123c] px-1 text-[11px] font-bold text-white tabular-nums"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="menu"
          className="absolute right-0 mt-2 z-40 w-[min(360px,calc(100vw-24px))] rounded-[12px] border border-[#e2e8f0] bg-white shadow-[0_16px_48px_rgba(15,23,42,0.16)] overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-[#e2e8f0] px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="text-[14px] font-semibold text-[#0f172a]">Notifications</span>
              {unreadCount > 0 ? <Badge tone="rose">{unreadCount} unread</Badge> : null}
            </div>
            {unreadCount > 0 ? (
              <button
                type="button"
                disabled={markingAll}
                onClick={() => onMarkAllRead?.()}
                className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#155eef] hover:text-[#1048bc] disabled:opacity-50"
              >
                <CheckCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                Mark all read
              </button>
            ) : null}
          </div>

          {openAlerts.length === 0 ? (
            <div className="px-4 py-8 text-center text-[13px] text-[#475569]">
              No open alerts. Everything looks healthy.
            </div>
          ) : (
            <ul className="max-h-[320px] divide-y divide-[#f1f5f9] overflow-y-auto">
              {openAlerts.map((alert) => (
                <li key={alert.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onSelectAlert?.(alert);
                    }}
                    className={`w-full text-left px-4 py-3 flex items-start gap-3 hover:bg-[#f8fafc] transition-colors ${
                      !alert.read ? 'bg-[#eff4ff]/40' : ''
                    }`}
                  >
                    <span className="mt-0.5">{severityIcon(alert.severity)}</span>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-[13px] font-semibold text-[#0f172a] leading-5">
                        {alert.title}
                      </div>
                      {alert.details ? (
                        <p className="text-[12px] text-[#475569] line-clamp-2">{alert.details}</p>
                      ) : null}
                      <div className="text-[11px] text-[#64748b]">
                        {alert.occurrences > 1 ? `${alert.occurrences} occurrences · ` : ''}
                        {alert.last_seen ? new Date(alert.last_seen).toLocaleTimeString() : ''}
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="border-t border-[#e2e8f0] bg-[#f8fafc] px-4 py-2.5 flex justify-end">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setOpen(false);
                onOpenNotifications?.();
              }}
            >
              View all notifications
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
