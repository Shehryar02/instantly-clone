import { Skeleton } from '@/components/ui/Skeleton';

export default function RootLoading() {
  return (
    <div className="mx-auto max-w-[1200px] px-6 py-16 space-y-6" aria-busy="true" aria-label="Loading page">
      <Skeleton className="h-12 w-2/3 max-w-xl" />
      <Skeleton className="h-5 w-full max-w-2xl" />
      <Skeleton className="h-[360px] w-full rounded-[12px]" />
    </div>
  );
}
