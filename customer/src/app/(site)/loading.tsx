import { Skeleton } from "@/components/ui/skeleton";

export default function SiteLoading() {
  return (
    <div className="container-page flex flex-col gap-8 py-12" role="status" aria-label="Loading">
      <Skeleton className="h-72 w-full rounded-hero" />
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-56 rounded-card" />
        ))}
      </div>
    </div>
  );
}
