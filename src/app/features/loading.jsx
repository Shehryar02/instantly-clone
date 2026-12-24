import { Skeleton } from '@/components/ui/Skeleton';

export default function FeaturesLoading() {
  return (
    <div className="mx-auto max-w-[1200px] px-6 py-16 space-y-8" aria-busy="true">
      <Skeleton className="h-10 w-2/3 max-w-lg" />
      <Skeleton className="h-5 w-full max-w-2xl" />
      <Skeleton className="h-[340px] w-full rounded-[12px]" />
    </div>
  );
}
