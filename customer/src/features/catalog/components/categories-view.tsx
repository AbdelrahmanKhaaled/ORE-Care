"use client";

import { BadgeCheck, LayoutGrid, LockKeyhole, PackageCheck, SearchX, Sparkles } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { CategoryCard, CategoryCardSkeleton } from "@/features/catalog/components/category-card";
import { PageIntro } from "@/features/catalog/components/page-intro";
import { SearchField } from "@/features/catalog/components/search-field";
import { useCategories } from "@/features/catalog/hooks/use-catalog";
import { searchCategories } from "@/features/catalog/lib/category-tree";
import { categoryHref } from "@/features/catalog/lib/catalog-routes";
import { displayName } from "@/features/catalog/lib/localized-text";

const CATEGORY_PROMISES = [
  {
    icon: BadgeCheck,
    title: "Verified Brands Only",
    description: "Direct partnerships with global dermatology labs",
  },
  {
    icon: PackageCheck,
    title: "Original Formulations",
    description: "100% factory sealed, safe and temperature controlled",
  },
  {
    icon: Sparkles,
    title: "Targeted Skin Solutions",
    description: "Curated for every skin type and specific concern",
  },
  {
    icon: LockKeyhole,
    title: "Secure Shopping & COD",
    description: "Cash on delivery and hassle-free returns",
  },
];

const gridClass = "grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4";

export function CategoriesView() {
  const categories = useCategories();
  const [term, setTerm] = useState("");
  const searching = term.trim().length > 0;
  // Without a search the ERP hierarchy is shown: top-level categories with their subcategories.
  const matches = searching ? searchCategories(categories.data, term) : [];
  const roots = categories.data ?? [];
  const visibleCount = searching ? matches.length : roots.length;

  return (
    <>
      <PageIntro
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "Categories" }]}
        overline="Shop by category"
        title={
          <>
            Find what your <span className="text-brand-gradient italic">skin</span> needs.
          </>
        }
        description="100% authentic beauty products, only from trusted global brands. Discover dermatologist-backed essentials organized by category."
        aside={
          <div className="relative rounded-3xl border border-white/80 bg-white/90 p-5 sm:p-6 shadow-soft backdrop-blur-md transition-transform hover:-translate-y-0.5">
            <div className="flex items-center justify-between border-b border-line/60 pb-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex size-9 items-center justify-center rounded-full bg-brand-100/80 text-brand-600">
                  <Sparkles className="size-4.5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-ink">The ORÈ CARE Standard</p>
                  <p className="text-xs text-muted">Curated for your skin type</p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[0.6875rem] font-bold text-emerald-700">
                <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Official Store
              </span>
            </div>

            <ul className="flex flex-col gap-3 pt-3.5">
              {CATEGORY_PROMISES.map(({ icon: Icon, title, description }) => (
                <li key={title} className="flex items-center gap-3">
                  <span className="flex size-8.5 shrink-0 items-center justify-center rounded-xl bg-lavender text-brand-600">
                    <Icon className="size-4" />
                  </span>
                  <div className="flex flex-col">
                    <span className="text-xs sm:text-sm font-bold text-ink">{title}</span>
                    <span className="text-[0.6875rem] sm:text-xs text-muted">{description}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        }
      />

      <div className="container-page flex flex-col gap-6 py-8 sm:py-12">
        <SearchField
          value={term}
          onSearch={setTerm}
          debounceMs={150}
          label="Search categories"
          placeholder="Search categories…"
          className="max-w-xl"
        />

        <section aria-label="All categories">
          {categories.isPending ? (
            <div role="status" aria-label="Loading categories" className={gridClass}>
              {Array.from({ length: 8 }, (_, index) => (
                <CategoryCardSkeleton key={index} />
              ))}
            </div>
          ) : categories.isError ? (
            <ErrorState
              title="Categories didn't load"
              description="We couldn't load the categories right now. Please try again."
              onRetry={() => void categories.refetch()}
              retrying={categories.isFetching}
            />
          ) : categories.data.length === 0 ? (
            <EmptyState icon={LayoutGrid} title="No categories yet" description="Our catalog is being prepared. Please check back soon." />
          ) : visibleCount === 0 ? (
            <EmptyState
              icon={SearchX}
              title="No categories match"
              description={`Nothing matches “${term}”. Try a shorter word.`}
              action={<Button onClick={() => setTerm("")}>Show all categories</Button>}
            />
          ) : searching ? (
            <div className={gridClass}>
              {matches.map(({ category, path }) => (
                <CategoryCard
                  key={category.id}
                  category={category}
                  parentPath={path.length > 1 ? path.slice(0, -1).join(" › ") : undefined}
                />
              ))}
            </div>
          ) : (
            <div className={gridClass}>
              {roots.map((category) => (
                <div key={category.id} className="flex flex-col gap-2.5">
                  <CategoryCard category={category} />
                  {category.children.length > 0 ? (
                    <ul aria-label={`${displayName(category)} subcategories`} className="flex flex-wrap gap-2 px-1">
                      {category.children.map((child) => (
                        <li key={child.id}>
                          <Link
                            href={categoryHref(child.slug)}
                            className="inline-flex rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink-soft transition-colors hover:border-brand-200 hover:text-brand-700"
                          >
                            {displayName(child)}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
