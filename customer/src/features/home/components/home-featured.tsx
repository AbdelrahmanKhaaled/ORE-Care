"use client";

import { ArrowRight, PackageSearch } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";

import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { ProductCard, ProductCardSkeleton } from "@/features/catalog/components/product-card";
import { QuickAddButton } from "@/features/catalog/components/quick-add-button";
import { useCategories, useProducts } from "@/features/catalog/hooks/use-catalog";
import { featuredTabs, HOME_FEATURED_SIZE, HOME_SPOTLIGHT_QUERY, pickFeatured } from "@/features/home/lib/home-products";
import { cn } from "@/lib/utils";

const gridClass =
  "scrollbar-none -mx-5 grid snap-x snap-mandatory scroll-px-5 auto-cols-[minmax(11rem,46%)] grid-flow-col gap-3 overflow-x-auto px-5 pb-2 sm:auto-cols-[minmax(13rem,32%)] sm:gap-4 md:auto-cols-[minmax(13.5rem,24%)] lg:mx-0 lg:scroll-px-0 lg:grid-flow-row lg:auto-cols-auto lg:grid-cols-5 lg:overflow-visible lg:px-0";

export function HomeFeatured() {
  const categories = useCategories();
  const tabs = featuredTabs(categories.data);
  const [activeId, setActiveId] = useState(tabs[0]!.id);
  const active = tabs.find((tab) => tab.id === activeId) ?? tabs[0]!;

  const spotlight = useProducts(HOME_SPOTLIGHT_QUERY);
  const tabProducts = useProducts(active.query ?? HOME_SPOTLIGHT_QUERY);
  const source = active.query ? tabProducts : spotlight;
  const products = source.data ? (active.query ? source.data.items.slice(0, HOME_FEATURED_SIZE) : pickFeatured(source.data.items)) : undefined;

  const baseId = useId();
  const panelId = `${baseId}-panel`;
  const label = `${active.label} products`;

  return (
    <section aria-labelledby="home-featured" className="container-page flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <h2 id="home-featured" className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
          Featured Products
        </h2>
        <div role="tablist" aria-label="Featured product collections" className="scrollbar-none -mx-5 flex gap-2 overflow-x-auto px-5 max-lg:order-last max-lg:w-[calc(100%+2.5rem)] lg:mx-0 lg:mr-auto lg:ml-4 lg:px-0">
          {tabs.map((tab) => {
            const selected = tab.id === active.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`${baseId}-${tab.id}`}
                aria-selected={selected}
                aria-controls={panelId}
                onClick={() => setActiveId(tab.id)}
                className={cn(
                  "h-10 shrink-0 rounded-full px-5 text-sm font-semibold transition-colors",
                  selected ? "bg-brand-600 text-white shadow-glow" : "bg-surface text-ink-soft ring-1 ring-line hover:bg-lavender hover:text-brand-700",
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        <Link
          href={active.viewAllHref}
          className="group inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-brand-600 transition-colors hover:text-brand-700"
        >
          View All
          <span className="sr-only"> {active.label.toLowerCase()}</span>
          <ArrowRight aria-hidden="true" className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" />
        </Link>
      </div>

      <div id={panelId} role="tabpanel" aria-labelledby={`${baseId}-${active.id}`}>
        {source.isPending ? (
          <div role="status" aria-label={`Loading ${label.toLowerCase()}`} className={gridClass}>
            {Array.from({ length: HOME_FEATURED_SIZE }, (_, index) => (
              <ProductCardSkeleton key={index} />
            ))}
          </div>
        ) : source.isError ? (
          <ErrorState className="py-6" title="Products didn't load" onRetry={() => void source.refetch()} retrying={source.isFetching} />
        ) : !products || products.length === 0 ? (
          <EmptyState className="py-6" icon={PackageSearch} title="No products yet" description="New products are on their way. Please check back soon." />
        ) : (
          <ul aria-label={label} className={gridClass}>
            {products.map((product, index) => (
              <li key={product.id} className="snap-start">
                <ProductCard product={product} eagerImage={index < 2} footer={<QuickAddButton product={product} />} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
