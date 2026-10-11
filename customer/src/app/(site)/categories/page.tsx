import type { Metadata } from "next";

import { CategoriesView } from "@/features/catalog/components/categories-view";
import { HomeBrands } from "@/features/home/components/home-brands";
import { HomeFeatured } from "@/features/home/components/home-featured";

export const metadata: Metadata = {
  title: "Shop by category",
  description: "Browse ORÈ CARE skincare categories — cleansers, moisturizers, serums, sunscreen and treatments from trusted brands.",
};

export default function CategoriesPage() {
  return (
    <>
      <CategoriesView />
      <div className="flex flex-col gap-14 py-12 sm:gap-20 sm:py-16">
        <HomeFeatured />
        <HomeBrands />
      </div>
    </>
  );
}
