'use client';

export function Skeleton({ className = '' }) {
  return <div className={`animate-pulse rounded-[8px] bg-[#e2e8f0]/75 ${className}`} aria-hidden="true" />;
}

export function TableSkeleton({ rows = 5 }) {
  return (
    <div className="rounded-[12px] border border-[#e2e8f0] bg-white p-4 space-y-3" aria-busy="true" aria-label="Loading table">
      <Skeleton className="h-9 w-full" />
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-14 w-full" />
      ))}
    </div>
  );
}

export function CardsSkeleton({ count = 4 }) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2" aria-busy="true" aria-label="Loading cards">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-[12px] border border-[#e2e8f0] bg-white p-5 space-y-3">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-4 w-64" />
          <Skeleton className="h-2.5 w-full" />
        </div>
      ))}
    </div>
  );
}
