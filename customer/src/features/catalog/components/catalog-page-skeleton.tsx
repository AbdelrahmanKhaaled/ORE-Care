import { Skeleton } from "@/components/ui/skeleton";
import { ProductGridSkeleton } from "@/features/catalog/components/product-grid";
import { PRODUCTS_PAGE_SIZE } from "@/features/catalog/lib/product-filters";

/** Shown while a URL-driven listing reads its query string; mirrors the final layout. */
export function CatalogPageSkeleton({ label = "Loading products" }: { label?: string }) {
  return (
    <div role="status" aria-label={label}>
      <div className="bg-splash border-b border-line/60">
        <div className="container-page flex flex-col gap-5 py-8 sm:py-12">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-10 w-72 max-w-full sm:h-12" />
          <Skeleton className="h-4 w-full max-w-lg" />
        </div>
      </div>
      <div className="container-page flex flex-col gap-5 py-8 sm:py-10">
        <Skeleton className="h-13 w-full max-w-md rounded-full" />
        <div className="flex gap-2">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-10 w-24 rounded-full" />
          ))}
        </div>
        <ProductGridSkeleton count={PRODUCTS_PAGE_SIZE} label={label} />
      </div>
    </div>
  );
}
