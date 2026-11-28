import { Skeleton } from "@/components/ui/states";

/** Shown at once when a nav item is clicked, while the next page loads. */
export default function Loading() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-label="Loading page">
      <Skeleton className="h-10 w-72 max-w-full" />
      <div className="flex flex-wrap gap-6">
        <Skeleton className="h-[420px] min-w-0 flex-[999_1_560px]" />
        <Skeleton className="h-[420px] min-w-0 flex-[1_1_320px]" />
      </div>
    </div>
  );
}
