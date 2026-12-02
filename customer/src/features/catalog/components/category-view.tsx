"use client";

import { BadgeCheck, LayoutGrid, SearchX, ShieldCheck, Sparkles } from "lucide-react";

import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { CatalogImage } from "@/features/catalog/components/catalog-image";
import { PageIntro } from "@/features/catalog/components/page-intro";
import { ProductBrowser } from "@/features/catalog/components/product-browser";
import { useBrands, useCategory } from "@/features/catalog/hooks/use-catalog";
import { categoryHref } from "@/features/catalog/lib/catalog-routes";
import { displayName } from "@/features/catalog/lib/localized-text";
import { isNotFoundError } from "@/features/catalog/lib/catalog-errors";
import type { Crumb } from "@/features/catalog/components/breadcrumbs";

/** Category result screen: hierarchy, subcategory chips, brand filter and the product grid. */
export function CategoryView({ slug }: { slug: string }) {
  const category = useCategory(slug);
  const brands = useBrands();

  if (category.isError && isNotFoundError(category.error)) {
    return (
      <div className="container-page py-12">
        <EmptyState
          icon={SearchX}
          title="We couldn't find this category"
          description="It may have been renamed or is no longer available."
          action={<ButtonLink href="/categories">Browse all categories</ButtonLink>}
        />
      </div>
    );
  }

  if (category.isError) {
    return (
      <div className="container-page py-12">
        <ErrorState
          title="This category didn't load"
          description="We couldn't load this category right now. Please try again."
          onRetry={() => void category.refetch()}
          retrying={category.isFetching}
        />
      </div>
    );
  }

  const detail = category.data;
  const breadcrumbs: Crumb[] = [
    { label: "Home", href: "/" },
    { label: "Categories", href: "/categories" },
    ...(detail?.parent ? [{ label: detail.parent.name, href: categoryHref(detail.parent.slug) }] : []),
    { label: detail?.name ?? "…" },
  ];
  const children = detail?.children ?? [];

  return (
    <>
      <PageIntro
        breadcrumbs={breadcrumbs}
        overline={detail?.parent ? detail.parent.name : "Category"}
        title={detail ? detail.name : null}
        description={
          detail ? (
            detail.description ? <p>{detail.description}</p> : null
          ) : (
            <div className="flex flex-col gap-2" role="status" aria-label="Loading category">
              <Skeleton className="h-4 w-full max-w-lg" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          )
        }
        aside={
          <div className="relative rounded-3xl border border-white/80 bg-white/90 p-5 sm:p-6 shadow-soft backdrop-blur-md transition-transform hover:-translate-y-0.5">
            <div className="flex items-center gap-4">
              <span className="relative size-20 sm:size-22 shrink-0 overflow-hidden rounded-2xl bg-lavender shadow-soft ring-4 ring-white">
                {detail ? (
                  <CatalogImage src={detail.imageUrl} alt="" sizes="88px" eager fallbackIcon={LayoutGrid} />
                ) : (
                  <Skeleton className="size-full" />
                )}
              </span>
              <div className="flex flex-col gap-1">
                <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-0.5 text-[0.6875rem] font-bold text-brand-700">
                  <Sparkles className="size-3" />
                  Curated Category
                </span>
                <p className="text-base sm:text-lg font-bold text-ink">{detail?.name ?? "Category"}</p>
                <p className="text-xs text-muted">Dermatologist-tested formulas for visible results</p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 border-t border-line/60 pt-3.5 text-xs font-semibold text-ink-soft">
              <div className="flex items-center gap-2 rounded-xl bg-surface/80 p-2.5">
                <BadgeCheck className="size-4 text-brand-600" />
                <span>100% Genuine</span>
              </div>
              <div className="flex items-center gap-2 rounded-xl bg-surface/80 p-2.5">
                <ShieldCheck className="size-4 text-brand-600" />
                <span>Lab Tested</span>
              </div>
            </div>
          </div>
        }
      />

      <div className="container-page py-8 sm:py-10">
        <ProductBrowser
          scope={{ category: slug }}
          categoryLabel="Subcategories"
          categoryOptions={
            children.length > 0
              ? [{ value: null, label: "All" }, ...children.map((child) => ({ value: child.slug, label: displayName(child) }))]
              : undefined
          }
          brandOptions={[{ value: null, label: "All brands" }, ...(brands.data ?? []).map((brand) => ({ value: brand.slug, label: brand.name }))]}
          searchPlaceholder={detail ? `Search ${detail.name.toLowerCase()}…` : "Search products…"}
          resultsLabel={detail ? `${detail.name} products` : "Products"}
        />
      </div>
    </>
  );
}
