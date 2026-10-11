import { ArrowRight, Store } from "lucide-react";
import Link from "next/link";

import { Skeleton } from "@/components/ui/skeleton";
import { CatalogImage } from "@/features/catalog/components/catalog-image";
import { brandHref } from "@/features/catalog/lib/catalog-routes";
import { formatCount } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { BrandSummary } from "@/types/catalog";

/** Decorative: the brand name is always printed next to its logo. */
export function BrandLogo({ brand, className, sizes = "64px" }: { brand: Pick<BrandSummary, "logoUrl">; className?: string; sizes?: string }) {
  return (
    <span className={cn("relative block shrink-0 overflow-hidden rounded-sm border border-line bg-surface", className)}>
      <CatalogImage src={brand.logoUrl} alt="" sizes={sizes} fallbackIcon={Store} />
    </span>
  );
}

/** All Brands tile, upgraded for the web with the brand banner behind the logo. */
export function BrandCard({ brand }: { brand: BrandSummary }) {
  return (
    <Link
      href={brandHref(brand.slug)}
      className="group flex h-full flex-col overflow-hidden rounded-card border border-line bg-surface shadow-soft transition-[box-shadow,transform,border-color] duration-300 hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-lift"
    >
      <span className="relative block aspect-[16/7] overflow-hidden bg-lavender">
        <CatalogImage
          src={brand.bannerUrl}
          alt=""
          sizes="(min-width: 1024px) 400px, (min-width: 640px) 50vw, 100vw"
          fallbackIcon={Store}
          className="transition-transform duration-500 group-hover:scale-105"
        />
        <span aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-ink/35 via-transparent to-transparent" />
      </span>
      <div className="relative flex flex-1 flex-col gap-3 px-5 pb-5">
        <div className="-mt-8 flex items-end justify-between gap-3">
          <BrandLogo brand={brand} className="size-16 shadow-float ring-4 ring-surface" />
          <span className="flex size-10 items-center justify-center rounded-full bg-lavender text-ink transition-colors duration-300 group-hover:bg-brand-600 group-hover:text-white">
            <ArrowRight aria-hidden="true" className="size-5 transition-transform duration-300 group-hover:translate-x-0.5" />
          </span>
        </div>
        <div className="flex flex-col gap-1">
          <h3 className="text-lg font-bold tracking-tight text-ink">{brand.name}</h3>
          {brand.tagline ? <p className="line-clamp-1 text-sm text-ink-soft">{brand.tagline}</p> : null}
          {typeof brand.productCount === "number" ? (
            <p className="text-[0.8125rem] text-muted">{formatCount(brand.productCount, "product")}</p>
          ) : null}
        </div>
      </div>
    </Link>
  );
}

export function BrandCardSkeleton() {
  return (
    <div className="flex flex-col overflow-hidden rounded-card border border-line bg-surface shadow-soft">
      <Skeleton className="aspect-[16/7] w-full rounded-none" />
      <div className="flex flex-col gap-3 px-5 pb-5">
        <Skeleton className="-mt-8 size-16 rounded-sm ring-4 ring-surface" />
        <Skeleton className="h-5 w-1/2" />
        <Skeleton className="h-4 w-3/4" />
      </div>
    </div>
  );
}

/** Home "Shop By Brand" tile. */
export function BrandTile({ brand }: { brand: BrandSummary }) {
  return (
    <Link
      href={brandHref(brand.slug)}
      className="group flex h-full items-center gap-3 rounded-card border border-line bg-surface p-3 shadow-soft transition-[box-shadow,transform,border-color] duration-300 hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-lift sm:p-4"
    >
      <BrandLogo brand={brand} className="size-12 sm:size-14" sizes="56px" />
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-bold text-ink sm:text-[0.9375rem]">{brand.name}</span>
        {typeof brand.productCount === "number" ? (
          <span className="text-xs text-muted">{formatCount(brand.productCount, "product")}</span>
        ) : null}
      </span>
    </Link>
  );
}

export function BrandTileSkeleton() {
  return (
    <div className="flex items-center gap-3 rounded-card border border-line bg-surface p-3 shadow-soft sm:p-4">
      <Skeleton className="size-12 rounded-sm sm:size-14" />
      <div className="flex flex-1 flex-col gap-2">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-3 w-1/2" />
      </div>
    </div>
  );
}
