import { OverviewSkeleton, Skeleton } from '@/components/ui/Skeleton';

export default function DashboardLoading() {
  return (
    <div className="min-h-[100dvh] flex bg-[#f8fafc]">
      <div className="hidden xl:flex w-[248px] shrink-0 flex-col border-r border-[#e2e8f0] bg-white p-5 space-y-4">
        <Skeleton className="h-8 w-36" />
        {Array.from({ length: 7 }).map((_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
      <div className="flex-1 p-6 lg:p-8 max-w-[1320px] mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <Skeleton className="h-8 w-40" />
            <Skeleton className="h-4 w-72" />
          </div>
          <Skeleton className="h-10 w-36" />
        </div>
        <OverviewSkeleton />
      </div>
    </div>
  );
}
