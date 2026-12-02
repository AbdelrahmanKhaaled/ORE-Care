"use client";

import { LayoutGrid } from "lucide-react";
import Link from "next/link";

import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { CatalogImage } from "@/features/catalog/components/catalog-image";
import { SectionHeader } from "@/features/catalog/components/section-header";
import { useCategories } from "@/features/catalog/hooks/use-catalog";
import { categoryHref } from "@/features/catalog/lib/catalog-routes";
import { displayName } from "@/features/catalog/lib/localized-text";

const MAX_CATEGORIES = 8;
const gridClass =
  "scrollbar-none -mx-5 grid snap-x snap-mandatory scroll-px-5 auto-cols-[8.25rem] grid-flow-col gap-3 overflow-x-auto px-5 pb-2 sm:auto-cols-[9.5rem] md:mx-0 md:scroll-px-0 md:auto-cols-fr md:gap-4 md:overflow-visible md:px-0 lg:auto-cols-[8.5rem] lg:justify-between lg:gap-5";

export function HomeCategories() {
  const categories = useCategories();

  return (
    <section aria-labelledby="home-categories" className="container-page flex flex-col gap-6">
      <SectionHeader id="home-categories" title="Shop by Category" seeAllHref="/categories" seeAllLabel="View All" />
      {categories.isPending ? (
        <div role="status" aria-label="Loading categories" className={gridClass}>
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="flex flex-col items-center gap-3">
              <Skeleton className="aspect-square w-full rounded-card" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          ))}
        </div>
      ) : categories.isError ? (
        <ErrorState
          className="py-6"
          title="Categories didn't load"
          onRetry={() => void categories.refetch()}
          retrying={categories.isFetching}
        />
      ) : categories.data.length === 0 ? (
        <EmptyState className="py-6" icon={LayoutGrid} title="No categories yet" description="Our catalog is being prepared." />
      ) : (
        <ul className={gridClass}>
          {categories.data.slice(0, MAX_CATEGORIES).map((category, index) => (
            <li key={category.id} className="snap-start">
              <Link href={categoryHref(category.slug)} className="group flex flex-col items-center gap-3 rounded-card text-center">
                <span className="relative block aspect-square w-full overflow-hidden rounded-card border border-line bg-lavender shadow-soft transition-[box-shadow,border-color] duration-300 group-hover:border-brand-200 group-hover:shadow-lift">
                  <CatalogImage
                    src={category.imageUrl}
                    alt=""
                    sizes="(min-width: 1024px) 180px, 150px"
                    eager={index < 4}
                    fallbackIcon={LayoutGrid}
                    className="transition-transform duration-500 ease-out group-hover:scale-105"
                  />
                </span>
                <span className="text-sm font-bold text-ink transition-colors group-hover:text-brand-700 sm:text-[0.9375rem]">{displayName(category)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
