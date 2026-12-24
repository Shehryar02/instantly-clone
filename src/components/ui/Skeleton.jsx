'use client';

import { useEffect, useState } from 'react';

/**
 * Delays showing a skeleton by `delayMs` (default 150ms) to avoid flicker on fast loads.
 */
export function useDelayedLoading(loading, delayMs = 150) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!loading) {
      Promise.resolve().then(() => setVisible(false));
      return;
    }
    const timer = setTimeout(() => setVisible(true), delayMs);
    return () => clearTimeout(timer);
  }, [loading, delayMs]);

  return loading && visible;
}

export function Skeleton({ className = '' }) {
  return <div className={`of-skeleton ${className}`} aria-hidden="true" />;
}

export function OverviewSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading overview">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="of-surface-card p-5 space-y-3">
            <Skeleton className="h-4 w-24" />
            <div className="flex items-end justify-between">
              <Skeleton className="h-8 w-16" />
              <Skeleton className="h-5 w-16" />
            </div>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5 of-surface-card p-5 space-y-3">
          <Skeleton className="h-5 w-36" />
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
        <div className="lg:col-span-7 of-surface-card p-5 space-y-3">
          <Skeleton className="h-5 w-36" />
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      </div>
      <div className="of-surface-card p-5 space-y-3">
        <Skeleton className="h-5 w-32" />
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-11 w-full" />
        ))}
      </div>
    </div>
  );
}

export function CampaignsSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading campaigns">
      <div className="flex flex-wrap justify-between gap-3">
        <Skeleton className="h-10 w-80 max-w-full" />
        <Skeleton className="h-10 w-56 max-w-full" />
      </div>
      <TableSkeleton rows={5} />
    </div>
  );
}

export function AnalyticsSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading campaign analytics">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="rounded-[10px] border border-[#e2e8f0] bg-[#f8fafc] p-3.5 space-y-2">
            <Skeleton className="h-3.5 w-16" />
            <Skeleton className="h-6 w-14" />
          </div>
        ))}
      </div>
      <TableSkeleton rows={4} />
    </div>
  );
}

export function LeadsSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading leads">
      <Skeleton className="h-10 w-72 max-w-full" />
      <TableSkeleton rows={6} />
    </div>
  );
}

export function SuppressionSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading suppression list">
      <Skeleton className="h-10 w-96 max-w-full" />
      <TableSkeleton rows={5} />
    </div>
  );
}

export function ActivitySkeleton() {
  return <TableSkeleton rows={7} />;
}

export function NotificationsSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading notifications">
      <div className="flex flex-wrap gap-3">
        <Skeleton className="h-10 w-64 max-w-full" />
        <Skeleton className="h-10 w-48 max-w-full" />
      </div>
      <div className="of-surface-card divide-y divide-[#f1f5f9]">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="p-4 flex items-start justify-between gap-4">
            <div className="space-y-2 flex-1">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-3.5 w-full max-w-md" />
            </div>
            <Skeleton className="h-8 w-20 shrink-0" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function WizardSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading campaign wizard">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Skeleton className="h-11 w-full md:col-span-2" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    </div>
  );
}

export function LoginSkeleton() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f8fafc] p-4" aria-busy="true" aria-label="Loading login">
      <div className="w-full max-w-[420px] of-surface-card p-8 space-y-5">
        <Skeleton className="h-10 w-10 rounded-[10px]" />
        <Skeleton className="h-7 w-52" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 5 }) {
  return (
    <div className="of-surface-card p-4 space-y-3" aria-busy="true" aria-label="Loading table">
      <Skeleton className="h-10 w-full" />
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-14 w-full" />
      ))}
    </div>
  );
}

export function CardsSkeleton({ count = 4 }) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2" aria-busy="true" aria-label="Loading cards">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="of-surface-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-6 w-16" />
          </div>
          <Skeleton className="h-4 w-64" />
          <Skeleton className="h-2.5 w-full" />
          <div className="flex justify-between pt-2">
            <Skeleton className="h-8 w-32" />
            <Skeleton className="h-8 w-20" />
          </div>
        </div>
      ))}
    </div>
  );
}
