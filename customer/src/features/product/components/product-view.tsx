"use client";

import { SearchX, Sparkles } from "lucide-react";
import { useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Breadcrumbs, type Crumb } from "@/features/catalog/components/breadcrumbs";
import { WishlistButton } from "@/features/catalog/components/wishlist-button";
import { useProduct } from "@/features/catalog/hooks/use-catalog";
import { isNotFoundError } from "@/features/catalog/lib/catalog-errors";
import { categoryHref } from "@/features/catalog/lib/catalog-routes";
import { ProductDetailsSections } from "@/features/product/components/product-details-sections";
import { ProductGallery, ProductGallerySkeleton } from "@/features/product/components/product-gallery";
import { ProductReviews } from "@/features/product/components/product-reviews";
import { ProductSummary } from "@/features/product/components/product-summary";
import { PurchasePanel } from "@/features/product/components/purchase-panel";
import { RelatedProducts } from "@/features/product/components/related-products";
import { SkinTargets } from "@/features/product/components/skin-targets";
import { initialVariantId, isProductAvailable, orderedImages } from "@/features/product/lib/product-detail";
import type { ProductDetail } from "@/types/catalog";

/** Product Details: gallery, summary, sizes and Add to Cart, details and related products. */
export function ProductView({ slug }: { slug: string }) {
  const product = useProduct(slug);

  if (product.isError && isNotFoundError(product.error)) {
    return (
      <div className="container-page py-12">
        <EmptyState
          icon={SearchX}
          title="We couldn't find this product"
          description="It may have been removed or is no longer sold at ORÈ CARE."
          action={
            <>
              <ButtonLink href="/categories">Browse categories</ButtonLink>
              <ButtonLink href="/search" variant="secondary">
                Search products
              </ButtonLink>
            </>
          }
        />
      </div>
    );
  }

  if (product.isError) {
    return (
      <div className="container-page py-12">
        <ErrorState
          title="This product didn't load"
          description="We couldn't load this product right now. Please try again."
          onRetry={() => void product.refetch()}
          retrying={product.isFetching}
        />
      </div>
    );
  }

  if (!product.data) return <ProductDetailSkeleton />;

  return <ProductDetailContent key={product.data.id} product={product.data} />;
}

function ProductDetailContent({ product }: { product: ProductDetail }) {
  const [selectedId, setSelectedId] = useState<string | null>(() => initialVariantId(product));
  const selected = product.variants.find((variant) => variant.id === selectedId) ?? null;
  const category = product.categories[0];
  const available = isProductAvailable(product);

  const breadcrumbs: Crumb[] = [
    { label: "Home", href: "/" },
    category ? { label: category.name, href: categoryHref(category.slug) } : { label: "Products", href: "/search" },
    { label: product.name },
  ];

  return (
    <div className="container-page flex flex-col gap-14 pt-5 pb-32 sm:gap-20 sm:pt-8 lg:pb-20">
      <div className="flex flex-col gap-5 sm:gap-7">
        <Breadcrumbs items={breadcrumbs} className="max-sm:hidden" />
        <div className="grid gap-7 md:grid-cols-12 md:gap-8 lg:gap-12 xl:gap-16">
          <div className="md:sticky md:top-24 md:col-span-6 md:self-start lg:top-28 lg:col-span-7">
            <ProductGallery
              images={orderedImages(product.images)}
              productName={product.name}
              overlay={<WishlistButton productId={product.id} productName={product.name} size="lg" />}
              badges={
                product.isFeatured ? (
                  <Badge tone="soft" className="bg-white/90 shadow-soft backdrop-blur-md">
                    <Sparkles aria-hidden="true" />
                    Featured
                  </Badge>
                ) : null
              }
            />
          </div>

          <div className="flex flex-col gap-6 md:col-span-6 lg:col-span-5">
            <ProductSummary product={product} selected={selected} />
            <div className="h-px bg-line" />
            {available ? null : (
              <Alert tone="warning" title="Currently unavailable">
                This product is sold out right now. Save it to your wishlist and check back soon.
              </Alert>
            )}
            {product.variants.length === 0 ? null : (
              <PurchasePanel product={product} selectedId={selectedId} onSelectVariant={setSelectedId} />
            )}
            <SkinTargets product={product} />
          </div>
        </div>
      </div>

      <ProductDetailsSections product={product} />
      <ProductReviews product={product} />
      <RelatedProducts product={product} />
    </div>
  );
}

export function ProductDetailSkeleton() {
  return (
    <div role="status" aria-label="Loading product" className="container-page flex flex-col gap-5 pt-5 pb-32 sm:gap-7 sm:pt-8 lg:pb-20">
      <Skeleton className="h-4 w-56 max-sm:hidden" />
      <div className="grid gap-7 md:grid-cols-12 md:gap-8 lg:gap-12 xl:gap-16">
        <div className="md:col-span-6 lg:col-span-7">
          <ProductGallerySkeleton />
        </div>
        <div className="flex flex-col gap-5 md:col-span-6 lg:col-span-5">
          <Skeleton className="h-8 w-32 rounded-full" />
          <Skeleton className="h-9 w-11/12" />
          <Skeleton className="h-9 w-2/3" />
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
          <div className="h-px bg-line" />
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {Array.from({ length: 3 }, (_, index) => (
              <Skeleton key={index} className="h-22 rounded-field" />
            ))}
          </div>
          <div className="flex gap-3">
            <Skeleton className="h-14 w-36 rounded-full" />
            <Skeleton className="h-14 flex-1 rounded-full" />
          </div>
        </div>
      </div>
    </div>
  );
}