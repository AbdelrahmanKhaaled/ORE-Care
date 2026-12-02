"use client";

import { Sparkles } from "lucide-react";

import { ButtonLink } from "@/components/ui/button";
import { AI_ANALYSIS_HREF } from "@/config/navigation";
import { PageIntro } from "@/features/catalog/components/page-intro";
import { ProductBrowser } from "@/features/catalog/components/product-browser";
import { useBrands, useCategories } from "@/features/catalog/hooks/use-catalog";
import { categoryFilterOptions } from "@/features/catalog/lib/category-tree";

const POPULAR_SEARCHES = [
  "Cleansers",
  "Serums",
  "CeraVe",
  "Hyaluronic Acid",
  "Niacinamide",
  "Moisturizer",
  "Sunscreen",
];

/** Catalog-wide search with category, brand and sort filters. */
export function SearchView() {
  const categories = useCategories();
  const brands = useBrands();

  return (
    <>
      <PageIntro
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "Search" }]}
        overline="Smart discovery"
        title={
          <>
            Search the <span className="text-brand-gradient italic">collection</span>.
          </>
        }
        description="Look up a product, an active ingredient, or a skin concern — then narrow it down by category and brand."
        aside={
          <div className="relative rounded-3xl border border-white/80 bg-white/90 p-5 sm:p-6 shadow-soft backdrop-blur-md transition-transform hover:-translate-y-0.5">
            <div className="flex items-center gap-2.5 border-b border-line/60 pb-3">
              <div className="flex size-9 items-center justify-center rounded-full bg-brand-100/80 text-brand-600">
                <Sparkles className="size-4.5" />
              </div>
              <div>
                <p className="text-sm font-bold text-ink">Popular Searches</p>
                <p className="text-xs text-muted">Trending skincare ingredients & types</p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-3.5">
              {POPULAR_SEARCHES.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full border border-line bg-surface/90 px-3 py-1 text-xs font-semibold text-ink-soft shadow-xs"
                >
                  {tag}
                </span>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl bg-brand-50/80 p-3 text-xs">
              <span className="font-semibold text-brand-800">Not sure what your skin needs?</span>
              <ButtonLink
                href={AI_ANALYSIS_HREF}
                size="sm"
                variant="outline"
                className="rounded-full bg-white text-xs font-bold text-brand-700 shadow-xs hover:bg-white"
              >
                AI Skin Scan
              </ButtonLink>
            </div>
          </div>
        }
      />
      <div className="container-page py-8 sm:py-10">
        <ProductBrowser
          categoryOptions={[
            { value: null, label: "All" },
            ...categoryFilterOptions(categories.data),
          ]}
          brandOptions={[{ value: null, label: "All brands" }, ...(brands.data ?? []).map((brand) => ({ value: brand.slug, label: brand.name }))]}
          searchPlaceholder="Search products, ingredients…"
          resultsLabel="Search results"
        />
      </div>
    </>
  );
}
