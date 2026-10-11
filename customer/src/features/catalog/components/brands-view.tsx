"use client";

import { BadgeCheck, SearchX, ShieldCheck, Store, Truck } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { BrandCard, BrandCardSkeleton } from "@/features/catalog/components/brand-card";
import { PageIntro } from "@/features/catalog/components/page-intro";
import { SearchField } from "@/features/catalog/components/search-field";
import { useBrands } from "@/features/catalog/hooks/use-catalog";
import { formatCount } from "@/lib/format";

const gridClass = "grid gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3";

export function BrandsView() {
  const brands = useBrands();
  const [term, setTerm] = useState("");
  const needle = term.toLowerCase();
  const visible =
    brands.data?.filter(
      (brand) => brand.name.toLowerCase().includes(needle) || (brand.tagline?.toLowerCase().includes(needle) ?? false),
    ) ?? [];

  return (
    <>
      <PageIntro
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "Brands" }]}
        overline="Official brand partners"
        title={
          <>
            The brands behind your <span className="text-brand-gradient italic">glow</span>.
          </>
        }
        description="Dermatologist-trusted labels, sourced directly from official partners and stocked in their original formulas."
        aside={
          <div className="relative rounded-3xl border border-white/80 bg-white/90 p-5 sm:p-6 shadow-soft backdrop-blur-md transition-transform hover:-translate-y-0.5">
            <div className="flex items-center justify-between border-b border-line/60 pb-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex size-9 items-center justify-center rounded-full bg-brand-100/80 text-brand-600">
                  <Store className="size-4.5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-ink">Official Brand Partners</p>
                  <p className="text-xs text-muted">Direct from authorized global distributors</p>
                </div>
              </div>
              {brands.data && brands.data.length > 0 ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-100/80 px-2.5 py-1 text-xs font-bold text-brand-700">
                  {formatCount(brands.data.length, "Brand")}
                </span>
              ) : null}
            </div>

            <ul className="flex flex-col gap-3 pt-3.5">
              <li className="flex items-center gap-3">
                <span className="flex size-8.5 shrink-0 items-center justify-center rounded-xl bg-lavender text-brand-600">
                  <BadgeCheck className="size-4" />
                </span>
                <div className="flex flex-col">
                  <span className="text-xs sm:text-sm font-bold text-ink">100% Direct Sourcing</span>
                  <span className="text-[0.6875rem] sm:text-xs text-muted">Never third-party resellers or grey market stock</span>
                </div>
              </li>
              <li className="flex items-center gap-3">
                <span className="flex size-8.5 shrink-0 items-center justify-center rounded-xl bg-lavender text-brand-600">
                  <ShieldCheck className="size-4" />
                </span>
                <div className="flex flex-col">
                  <span className="text-xs sm:text-sm font-bold text-ink">Guaranteed Fresh Batches</span>
                  <span className="text-[0.6875rem] sm:text-xs text-muted">Factory sealed with full expiration transparency</span>
                </div>
              </li>
              <li className="flex items-center gap-3">
                <span className="flex size-8.5 shrink-0 items-center justify-center rounded-xl bg-lavender text-brand-600">
                  <Truck className="size-4" />
                </span>
                <div className="flex flex-col">
                  <span className="text-xs sm:text-sm font-bold text-ink">Express & Safe Delivery</span>
                  <span className="text-[0.6875rem] sm:text-xs text-muted">Climate-controlled shipping to preserve active ingredients</span>
                </div>
              </li>
            </ul>
          </div>
        }
      />

      <div className="container-page flex flex-col gap-6 py-8 sm:py-12">
        <SearchField
          value={term}
          onSearch={setTerm}
          debounceMs={150}
          label="Search brands"
          placeholder="Search brands…"
          className="max-w-xl"
        />

        <section aria-label="All brands">
          {brands.isPending ? (
            <div role="status" aria-label="Loading brands" className={gridClass}>
              {Array.from({ length: 6 }, (_, index) => (
                <BrandCardSkeleton key={index} />
              ))}
            </div>
          ) : brands.isError ? (
            <ErrorState
              title="Brands didn't load"
              description="We couldn't load the brands right now. Please try again."
              onRetry={() => void brands.refetch()}
              retrying={brands.isFetching}
            />
          ) : brands.data.length === 0 ? (
            <EmptyState icon={Store} title="No brands yet" description="Our brand partners are being onboarded. Please check back soon." />
          ) : visible.length === 0 ? (
            <EmptyState
              icon={SearchX}
              title="No brands match"
              description={`Nothing matches “${term}”. Try a shorter word.`}
              action={<Button onClick={() => setTerm("")}>Show all brands</Button>}
            />
          ) : (
            <ul className={gridClass}>
              {visible.map((brand) => (
                <li key={brand.id}>
                  <BrandCard brand={brand} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
