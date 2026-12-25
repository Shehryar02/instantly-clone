'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Bell, CheckCheck, Info, ShieldAlert } from 'lucide-react';
import { MOTION_DURATIONS, prefersReducedMotion } from '@/lib/motion';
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
  const [closing, setClosing] = useState(false);
  const [badgePop, setBadgePop] = useState(false);
  const containerRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const closeTimerRef = useRef(null);
  const prevUnreadRef = useRef(unreadCount);

  const closeMenu = useCallback(({ restoreFocus = false } = {}) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
    if (prefersReducedMotion()) {
      setClosing(false);
      return;
    }
    setClosing(true);
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setClosing(false);
    }, MOTION_DURATIONS.fast);
  }, []);

  const toggleMenu = () => {
    if (open) {
      closeMenu();
    } else {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setClosing(false);
      setOpen(true);
    }
  };

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const prev = prevUnreadRef.current;
    prevUnreadRef.current = unreadCount;
    if (unreadCount > prev && !prefersReducedMotion()) {
      Promise.resolve().then(() => setBadgePop(true));
      const t = setTimeout(() => setBadgePop(false), MOTION_DURATIONS.fast + 40);
      return () => clearTimeout(t);
    }
  }, [unreadCount]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        closeMenu();
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMenu({ restoreFocus: true });
        return;
      }
      if (!menuRef.current) return;
      const items = Array.from(menuRef.current.querySelectorAll('[role="menuitem"]:not([disabled])'));
      if (items.length === 0) return;
      const currentIdx = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        items[(currentIdx + 1) % items.length]?.focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        items[(currentIdx - 1 + items.length) % items.length]?.focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        items[0]?.focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        items[items.length - 1]?.focus();
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, closeMenu]);

  const openAlerts = alerts.filter((a) => a.status === 'open').slice(0, 6);
  const showPanel = open || closing;

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleMenu}
        aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
        aria-expanded={open}
        aria-haspopup="menu"
        className="relative inline-flex h-10 w-10 items-center justify-center rounded-[8px] border border-[#e2e8f0] bg-white text-[#334155] hover:bg-[#f8fafc] hover:text-[#0f172a] transition-[background-color,border-color,color,transform] duration-[var(--of-dur-fast)] ease-[var(--of-ease-out)] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-[#155eef]"
      >
        <Bell className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
        {unreadCount > 0 ? (
          <span
            data-testid="unread-badge"
            className={`absolute -right-1 -top-1 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#be123c] px-1 text-[11px] font-bold text-white tabular-nums ${badgePop ? 'of-badge-pop' : ''}`}
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        ) : null}
      </button>

      {showPanel ? (
        <div
          ref={menuRef}
          role={open ? 'menu' : undefined}
          aria-hidden={!open || undefined}
          aria-label={open ? 'Notifications menu' : undefined}
          className={`absolute right-0 mt-2 z-40 w-[min(360px,calc(100vw-24px))] rounded-[12px] border border-[#e2e8f0] bg-white shadow-[0_16px_48px_rgba(15,23,42,0.16)] overflow-hidden ${
            open ? 'of-dropdown-in' : 'of-dropdown-out pointer-events-none'
          }`}
        >
          <div className="flex items-center justify-between border-b border-[#e2e8f0] px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="text-[14px] font-semibold text-[#0f172a]">Notifications</span>
              {unreadCount > 0 ? <Badge tone="rose">{unreadCount} unread</Badge> : null}
            </div>
            {unreadCount > 0 ? (
              <button
                type="button"
                role="menuitem"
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
                    role="menuitem"
                    onClick={() => {
                      closeMenu();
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
              role="menuitem"
              onClick={() => {
                closeMenu();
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
