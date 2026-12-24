import { Skeleton } from '@/components/ui/Skeleton';

export default function GuidesLoading() {
  return (
    <div className="mx-auto max-w-[1200px] px-6 py-16 space-y-8" aria-busy="true">
      <Skeleton className="h-10 w-2/3 max-w-lg" />
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-52 w-full rounded-[12px]" />
        ))}
      </div>
    </div>
  );
}
