import type { Metadata } from "next";
import { Suspense } from "react";

import { CatalogPageSkeleton } from "@/features/catalog/components/catalog-page-skeleton";
import { SearchView } from "@/features/catalog/components/search-view";
import { HomeCategories } from "@/features/home/components/home-categories";
import { HomeFeatured } from "@/features/home/components/home-featured";

export const metadata: Metadata = {
  title: "Search products",
  description: "Search ORÈ CARE skincare by product, ingredient, category and brand.",
};

export default function SearchPage() {
  return (
    <>
      <Suspense fallback={<CatalogPageSkeleton label="Loading search" />}>
        <SearchView />
      </Suspense>
      <div className="flex flex-col gap-14 py-12 sm:gap-20 sm:py-16">
        <HomeCategories />
        <HomeFeatured />
      </div>
    </>
  );
}
