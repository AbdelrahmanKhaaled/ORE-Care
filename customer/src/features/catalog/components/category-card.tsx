import { ArrowRight, LayoutGrid } from "lucide-react";
import Link from "next/link";

import { Skeleton } from "@/components/ui/skeleton";
import { CatalogImage } from "@/features/catalog/components/catalog-image";
import { ArabicText } from "@/features/catalog/components/arabic-text";
import { categoryHref } from "@/features/catalog/lib/catalog-routes";
import { arabicName, displayName } from "@/features/catalog/lib/localized-text";
import { formatCount } from "@/lib/format";
import type { CategorySummary } from "@/types/catalog";

interface CategoryCardProps {
  category: CategorySummary;
  /** Parent categories ("Skincare › Face"), shown above the name for subcategories. */
  parentPath?: string;
}

/** Categories screen tile: round image, arrow, English and Arabic name and product count. */
export function CategoryCard({ category, parentPath }: CategoryCardProps) {
  const arabic = arabicName(category);
  return (
    <Link
      href={categoryHref(category.slug)}
      className="group flex h-full flex-col gap-4 rounded-card border border-line bg-surface p-4 shadow-soft transition-[box-shadow,transform,border-color] duration-300 hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-lift sm:p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <span className="relative size-14 shrink-0 overflow-hidden rounded-full bg-lavender ring-4 ring-lavender sm:size-18">
          <CatalogImage src={category.imageUrl} alt="" sizes="72px" fallbackIcon={LayoutGrid} />
        </span>
        <span className="flex size-10 items-center justify-center rounded-full bg-lavender text-ink transition-colors duration-300 group-hover:bg-brand-600 group-hover:text-white">
          <ArrowRight aria-hidden="true" className="size-5 transition-transform duration-300 group-hover:translate-x-0.5" />
        </span>
      </div>
      <div className="flex flex-col gap-1">
        {parentPath ? <p className="text-xs font-semibold text-brand-600">{parentPath}</p> : null}
        <h3 className="text-lg font-bold tracking-tight text-ink sm:text-xl">{displayName(category)}</h3>
        {arabic ? <ArabicText className="text-sm font-semibold text-muted">{arabic}</ArabicText> : null}
        {typeof category.productCount === "number" ? (
          <p className="text-sm text-muted">{formatCount(category.productCount, "product")}</p>
        ) : null}
        {category.description ? (
          <p className="mt-1 line-clamp-2 text-[0.8125rem] leading-relaxed text-muted max-sm:hidden">{category.description}</p>
        ) : null}
      </div>
    </Link>
  );
}

export function CategoryCardSkeleton() {
  return (
    <div className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4 shadow-soft sm:p-6">
      <div className="flex justify-between">
        <Skeleton className="size-14 rounded-full sm:size-18" />
        <Skeleton className="size-10 rounded-full" />
      </div>
      <Skeleton className="h-5 w-2/3" />
      <Skeleton className="h-4 w-1/3" />
    </div>
  );
}

/** Home "Categories" bubble: large round image above the name. */
export function CategoryBubble({ category, eager = false }: { category: CategorySummary; eager?: boolean }) {
  return (
    <Link
      href={categoryHref(category.slug)}
      className="group flex h-full flex-col items-center gap-3 rounded-card border border-line bg-surface px-3 pt-4 pb-4 text-center shadow-soft transition-[box-shadow,transform,border-color] duration-300 hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-lift sm:pt-5"
    >
      <span className="relative size-20 overflow-hidden rounded-full bg-lavender ring-4 ring-lavender transition-[box-shadow] duration-300 group-hover:ring-brand-200 sm:size-24 lg:size-28">
        <CatalogImage
          src={category.imageUrl}
          alt=""
          sizes="112px"
          eager={eager}
          fallbackIcon={LayoutGrid}
          className="transition-transform duration-500 group-hover:scale-110"
        />
      </span>
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-bold text-ink sm:text-[0.9375rem]">{displayName(category)}</span>
        {typeof category.productCount === "number" ? (
          <span className="text-xs text-muted">{formatCount(category.productCount, "product")}</span>
        ) : null}
      </span>
    </Link>
  );
}

export function CategoryBubbleSkeleton() {
  return (
    <div className="flex flex-col items-center gap-3 rounded-card border border-line bg-surface px-3 py-4 shadow-soft sm:pt-5">
      <Skeleton className="size-20 rounded-full sm:size-24 lg:size-28" />
      <Skeleton className="h-4 w-20" />
      <Skeleton className="h-3 w-14" />
    </div>
  );
}
