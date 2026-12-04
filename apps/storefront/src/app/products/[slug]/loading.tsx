import { Skeleton } from "@/components/ui/Skeleton";

export default function Loading() {
  return (
    <div className="mx-auto grid max-w-7xl gap-8 px-4 py-8 sm:px-6 lg:grid-cols-2">
      <Skeleton variant="image" />
      <div className="space-y-4"><Skeleton className="h-9 w-3/4" /><Skeleton className="h-5 w-full" /><Skeleton className="h-8 w-1/3" /><Skeleton className="h-12 w-full rounded-xl" /></div>
    </div>
  );
}
