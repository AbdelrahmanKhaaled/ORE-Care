import type { Metadata } from "next";
import { Suspense } from "react";

import { CatalogPageSkeleton } from "@/features/catalog/components/catalog-page-skeleton";
import { CategoryView } from "@/features/catalog/components/category-view";
import { HomeCategories } from "@/features/home/components/home-categories";
import { HomeRoutine } from "@/features/home/components/home-routine";
import { fetchCategoryMeta } from "@/lib/catalog-server";

export async function generateMetadata({ params }: PageProps<"/categories/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const category = await fetchCategoryMeta(slug);
  if (!category) return { title: "Category" };
  return {
    title: category.name,
    description: category.description ?? `Shop ${category.name} from trusted beauty brands at ORÈ CARE.`,
  };
}

export default async function CategoryPage({ params }: PageProps<"/categories/[slug]">) {
  const { slug } = await params;
  return (
    <>
      <Suspense fallback={<CatalogPageSkeleton label="Loading category" />}>
        <CategoryView key={slug} slug={slug} />
      </Suspense>
      <div className="flex flex-col gap-14 py-12 sm:gap-20 sm:py-16">
        <HomeCategories />
        <HomeRoutine />
      </div>
    </>
  );
}
