"use client";

import { PackageSearch } from "lucide-react";
import type { ReactNode } from "react";

import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { ProductCard, ProductCardSkeleton } from "@/features/catalog/components/product-card";
import { cn } from "@/lib/utils";
import type { ProductListItem } from "@/types/catalog";

export const railClass =
  "scrollbar-none -mx-5 grid snap-x snap-mandatory scroll-px-5 md:scroll-px-0 auto-cols-[minmax(10.5rem,46%)] grid-flow-col gap-3 overflow-x-auto px-5 pb-2 sm:auto-cols-[minmax(13rem,40%)] sm:gap-5 md:mx-0 md:grid-flow-row md:auto-cols-auto md:grid-cols-3 md:overflow-visible md:px-0 lg:grid-cols-4";

interface ProductRailProps {
  products: ProductListItem[] | undefined;
  isPending: boolean;
  isError: boolean;
  onRetry: () => void;
  retrying: boolean;
  skeletonCount: number;
  label: string;
  emptyTitle: string;
  emptyDescription: ReactNode;
  dealTone?: "brand" | "deal";
  className?: string;
}

/** Swipeable row on phones, a grid from tablets up. Handles every data state in place. */
export function ProductRail({
  products,
  isPending,
  isError,
  onRetry,
  retrying,
  skeletonCount,
  label,
  emptyTitle,
  emptyDescription,
  dealTone,
  className,
}: ProductRailProps) {
  if (isPending) {
    return (
      <div role="status" aria-label={`Loading ${label.toLowerCase()}`} className={cn(railClass, className)}>
        {Array.from({ length: skeletonCount }, (_, index) => (
          <ProductCardSkeleton key={index} />
        ))}
      </div>
    );
  }

  if (isError) {
    return <ErrorState className="py-6" title={`${label} didn't load`} onRetry={onRetry} retrying={retrying} />;
  }

  if (!products || products.length === 0) {
    return <EmptyState className="py-6" icon={PackageSearch} title={emptyTitle} description={emptyDescription} />;
  }

  return (
    <ul aria-label={label} className={cn(railClass, className)}>
      {products.map((product) => (
        <li key={product.id} className="snap-start">
          <ProductCard product={product} dealTone={dealTone} />
        </li>
      ))}
    </ul>
  );
}
