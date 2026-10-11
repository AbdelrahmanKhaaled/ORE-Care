import type { Metadata } from "next";

import { BrandsView } from "@/features/catalog/components/brands-view";
import { HomeCategories } from "@/features/home/components/home-categories";
import { HomeFeatured } from "@/features/home/components/home-featured";

export const metadata: Metadata = {
  title: "All brands",
  description: "Shop authentic, dermatologist-trusted skincare brands at ORÈ CARE.",
};

export default function BrandsPage() {
  return (
    <>
      <BrandsView />
      <div className="flex flex-col gap-14 py-12 sm:gap-20 sm:py-16">
        <HomeCategories />
        <HomeFeatured />
      </div>
    </>
  );
}
