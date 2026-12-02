"use client";

import { SectionHeader } from "@/features/catalog/components/section-header";
import { useProducts } from "@/features/catalog/hooks/use-catalog";
import { categoryHref, brandHref } from "@/features/catalog/lib/catalog-routes";
import { displayName } from "@/features/catalog/lib/localized-text";
import { ProductRail } from "@/features/home/components/product-rail";
import { RELATED_PRODUCTS_SIZE, relatedProductsQuery } from "@/features/product/lib/product-detail";
import type { ProductDetail } from "@/types/catalog";

/** Best sellers from the same category (or brand); the product being viewed is never repeated. */
export function RelatedProducts({ product }: { product: ProductDetail }) {
  const query = relatedProductsQuery(product);
  const related = useProducts(query);
  const items = related.data?.items.filter((item) => item.id !== product.id).slice(0, RELATED_PRODUCTS_SIZE);
  const category = product.categories[0];

  return (
    <section aria-labelledby="related-products" className="flex flex-col gap-6">
      <SectionHeader
        id="related-products"
        overline={category ? `More in ${displayName(category)}` : product.brand ? `More from ${product.brand.name}` : "More to explore"}
        title="You may also like"
        seeAllHref={category ? categoryHref(category.slug) : product.brand ? brandHref(product.brand.slug) : "/search"}
      />
      <ProductRail
        products={items}
        isPending={related.isPending}
        isError={related.isError}
        onRetry={() => void related.refetch()}
        retrying={related.isFetching}
        skeletonCount={RELATED_PRODUCTS_SIZE}
        label="Related products"
        emptyTitle="Nothing similar yet"
        emptyDescription="We're adding more products to this collection soon."
      />
    </section>
  );
}
