import type { Metadata } from "next";
import { Suspense } from "react";

import { BrandStoreView } from "@/features/catalog/components/brand-store-view";
import { CatalogPageSkeleton } from "@/features/catalog/components/catalog-page-skeleton";
import { HomeBrands } from "@/features/home/components/home-brands";
import { HomeCategories } from "@/features/home/components/home-categories";
import { fetchBrandMeta } from "@/lib/catalog-server";

export async function generateMetadata({ params }: PageProps<"/brands/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const brand = await fetchBrandMeta(slug);
  if (!brand) return { title: "Brand store" };
  return {
    title: `${brand.name} store`,
    description: brand.tagline ?? brand.description ?? `Shop ${brand.name} at ORÈ CARE.`,
  };
}

export default async function BrandStorePage({ params }: PageProps<"/brands/[slug]">) {
  const { slug } = await params;
  return (
    <>
      <Suspense fallback={<CatalogPageSkeleton label="Loading brand" />}>
        <BrandStoreView key={slug} slug={slug} />
      </Suspense>
      <div className="flex flex-col gap-14 py-12 sm:gap-20 sm:py-16">
        <HomeCategories />
        <HomeBrands />
      </div>
    </>
  );
}
