'use client';

import { ArrowRight, ShieldAlert } from 'lucide-react';

export default function CriticalAlertBanner({ criticalAlerts = [], onOpenNotifications }) {
  if (!criticalAlerts.length) return null;
  const primary = criticalAlerts[0];

  return (
    <div
      role="alert"
      data-testid="critical-alert-banner"
      className="of-banner-in flex flex-wrap items-center justify-between gap-3 border-b border-[#fecdd3] bg-[#fff1f2] px-4 py-2.5 text-[13px] text-[#9f1239]"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <ShieldAlert className="h-4 w-4 shrink-0 text-[#be123c]" strokeWidth={1.75} aria-hidden="true" />
        <span className="font-semibold truncate">
          {primary.title}
          {criticalAlerts.length > 1 ? ` (+${criticalAlerts.length - 1} more critical)` : ''}
        </span>
      </div>
      <button
        type="button"
        onClick={onOpenNotifications}
        className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#9f1239] underline underline-offset-2 hover:text-[#881337]"
      >
        Review alert
        <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  );
}
