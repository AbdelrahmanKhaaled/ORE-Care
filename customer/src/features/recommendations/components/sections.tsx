"use client";

import { useEffect } from "react";

import { SectionHeader } from "@/features/catalog/components/section-header";
import { ProductRail } from "@/features/home/components/product-rail";
import { RelatedProducts } from "@/features/product/components/related-products";
import { SectionRail } from "@/features/recommendations/components/section-rail";
import { useHomeSections, useProductSections } from "@/features/recommendations/hooks/use-recommendations";
import { recordView, takeSource } from "@/features/recommendations/lib/events";
import type { ProductDetail } from "@/types/catalog";
import type { RecommendationSections } from "@/types/recommendations";

export function SectionList({ data }: { data: RecommendationSections }) {
  const countable = data.personalization !== "NOT_AVAILABLE";
  return data.sections.map((section) => <SectionRail key={section.contextId} data={section} countable={countable} canHide={data.personalization === "ON" && data.activity !== "AGE_RESTRICTED"} />);
}

/** An extra on the home page: without anything to show, or when it cannot be loaded, it takes no space. */
export function HomeRecommendations() {
  const { data } = useHomeSections();
  if (!data || data.sections.length === 0) return null;
  return <div className="container-page flex flex-col gap-14 sm:gap-20"><SectionList data={data} /></div>;
}

/** On a product page. Products of the same category or brand take its place when there is nothing better founded. */
export function ProductRecommendations({ product }: { product: ProductDetail }) {
  const query = useProductSections(product.id);
  const recorded = query.data?.activity === "ALLOWED";
  const { id, slug } = product;

  useEffect(() => {
    // Without the customer's permission nothing is sent; the server checks it again.
    if (recorded) recordView(id, takeSource(slug));
  }, [recorded, id, slug]);

  if (query.isPending) {
    return (
      <div className="flex flex-col gap-6">
        <SectionHeader id="related-products" title="You may also like" />
        <ProductRail products={undefined} isPending isError={false} onRetry={() => undefined} retrying={false} skeletonCount={4} label="Related products" emptyTitle="" emptyDescription="" />
      </div>
    );
  }
  const sections = query.data?.sections ?? [];
  const hasAlternatives = sections.some(({ section }) => section === "SIMILAR" || section === "ALSO_LIKE");
  return (
    <>
      {query.data ? <SectionList data={query.data} /> : null}
      {hasAlternatives ? null : <RelatedProducts product={product} />}
    </>
  );
}
