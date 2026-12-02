"use client";

import { BadgeCheck, SearchX, Store } from "lucide-react";

import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { BrandLogo } from "@/features/catalog/components/brand-card";
import { Breadcrumbs } from "@/features/catalog/components/breadcrumbs";
import { CatalogImage } from "@/features/catalog/components/catalog-image";
import { ProductBrowser } from "@/features/catalog/components/product-browser";
import { useBrand, useCategories } from "@/features/catalog/hooks/use-catalog";
import { categoryFilterOptions } from "@/features/catalog/lib/category-tree";
import { isNotFoundError } from "@/features/catalog/lib/catalog-errors";

/** Brand Store screen: banner card with logo and tagline, category chips, sort and the brand's products. */
export function BrandStoreView({ slug }: { slug: string }) {
  const brand = useBrand(slug);
  const categories = useCategories();

  if (brand.isError && isNotFoundError(brand.error)) {
    return (
      <div className="container-page py-12">
        <EmptyState
          icon={SearchX}
          title="We couldn't find this brand"
          description="It may have been renamed or is no longer available."
          action={<ButtonLink href="/brands">Browse all brands</ButtonLink>}
        />
      </div>
    );
  }

  if (brand.isError) {
    return (
      <div className="container-page py-12">
        <ErrorState
          title="This brand didn't load"
          description="We couldn't load this brand right now. Please try again."
          onRetry={() => void brand.refetch()}
          retrying={brand.isFetching}
        />
      </div>
    );
  }

  const detail = brand.data;

  return (
    <>
      <div className="container-page flex flex-col gap-5 pt-6 sm:pt-8">
        <div className="inline-flex w-fit items-center rounded-full border border-line/60 bg-white/80 px-3.5 py-1.5 shadow-xs backdrop-blur-md">
          <Breadcrumbs
            items={[
              { label: "Home", href: "/" },
              { label: "Brands", href: "/brands" },
              { label: detail?.name ?? "…" },
            ]}
          />
        </div>

        <section
          aria-label={detail ? `About ${detail.name}` : "Loading brand"}
          aria-busy={!detail || undefined}
          className="relative isolate overflow-hidden rounded-hero bg-brand-gradient-deep text-white shadow-glow"
        >
          {detail ? (
            <CatalogImage
              src={detail.bannerUrl}
              alt=""
              sizes="(min-width: 1280px) 1200px, 100vw"
              eager
              fallbackIcon={Store}
              className="-z-10 opacity-45 mix-blend-luminosity"
            />
          ) : null}
          <span aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-brand-900/85 via-brand-800/60 to-violet-accent/30" />
          <span aria-hidden="true" className="absolute -top-24 -right-16 -z-10 size-80 rounded-full bg-violet-accent/40 blur-3xl" />

          <div className="flex min-h-56 flex-col gap-5 p-6 sm:min-h-64 sm:flex-row sm:items-center sm:gap-8 sm:p-10 lg:p-12">
            {detail ? (
              <BrandLogo brand={detail} className="size-20 border-white/40 shadow-float ring-4 ring-white/25 sm:size-28" sizes="112px" />
            ) : (
              <Skeleton className="size-20 rounded-sm opacity-40 sm:size-28" />
            )}
            <div className="flex max-w-2xl flex-col gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-bold tracking-[0.16em] text-white uppercase backdrop-blur-sm">
                  <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Official brand store
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-white/80">
                  <BadgeCheck className="size-3.5 text-emerald-300" />
                  100% Genuine Direct Stock
                </span>
              </div>
              {detail ? (
                <>
                  <h1 className="font-display text-4xl leading-none font-semibold sm:text-5xl lg:text-6xl">{detail.name}</h1>
                  {detail.tagline ? <p className="text-base font-semibold text-white/90 sm:text-lg">{detail.tagline}</p> : null}
                  {detail.description ? <p className="line-clamp-3 text-sm leading-relaxed text-white/75 sm:text-[0.9375rem]">{detail.description}</p> : null}
                </>
              ) : (
                <>
                  <Skeleton className="h-12 w-56 opacity-40" />
                  <Skeleton className="h-4 w-72 max-w-full opacity-40" />
                  <Skeleton className="h-4 w-60 max-w-full opacity-40" />
                </>
              )}
            </div>
          </div>
        </section>
      </div>

      <div className="container-page py-8 sm:py-10">
        <ProductBrowser
          scope={{ brand: slug }}
          categoryOptions={[
            { value: null, label: "All" },
            ...categoryFilterOptions(categories.data),
          ]}
          searchPlaceholder={detail ? `Search ${detail.name}…` : "Search products…"}
          resultsLabel={detail ? `${detail.name} products` : "Brand products"}
        />
      </div>
    </>
  );
}
