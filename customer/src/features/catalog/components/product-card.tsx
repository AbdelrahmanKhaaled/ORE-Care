import { Sparkles } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { CatalogImage } from "@/features/catalog/components/catalog-image";
import { Price } from "@/features/catalog/components/price";
import { Rating } from "@/features/catalog/components/rating";
import { WishlistButton } from "@/features/catalog/components/wishlist-button";
import { ArabicText } from "@/features/catalog/components/arabic-text";
import { brandHref, productHref } from "@/features/catalog/lib/catalog-routes";
import { arabicName, displayName } from "@/features/catalog/lib/localized-text";
import { effectiveCompareAtPrice } from "@/features/catalog/lib/pricing";
import { isPurchasable } from "@/features/product/lib/product-detail";
import { discountPercent } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ProductListItem } from "@/types/catalog";

export const PRODUCT_CARD_SIZES = "(min-width: 1280px) 290px, (min-width: 1024px) 23vw, (min-width: 768px) 31vw, 46vw";

interface ProductCardProps {
  product: ProductListItem;
  /** Indigo corner tag on listings (Category result), pink deal tag in deal rails (Beauty Deals). */
  dealTone?: "brand" | "deal";
  eagerImage?: boolean;
  className?: string;
  /** Extra actions under the price, e.g. Add to Cart on the wishlist. */
  footer?: ReactNode;
  onWishlistToggle?: (wasSaved: boolean) => void;
}

/** The shared product tile used by every listing, rail and grid. */
export function ProductCard({ product, dealTone = "brand", eagerImage = false, className, footer, onWishlistToggle }: ProductCardProps) {
  const compareAtPrice = effectiveCompareAtPrice(product);
  const discount = discountPercent(product.price, compareAtPrice);
  const name = displayName(product);
  const arabic = arabicName(product);
  const soldOut = !isPurchasable(product);

  return (
    <article
      className={cn(
        "group relative flex h-full flex-col overflow-hidden rounded-card border border-line bg-surface shadow-soft transition-[box-shadow,transform,border-color] duration-300 ease-out hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-lift has-[h3_a:focus-visible]:outline-2 has-[h3_a:focus-visible]:outline-offset-2 has-[h3_a:focus-visible]:outline-brand-500",
        className,
      )}
    >
      <div className="relative aspect-square overflow-hidden rounded-t-[inherit] bg-lavender">
        <CatalogImage
          src={product.primaryImage}
          alt={name}
          sizes={PRODUCT_CARD_SIZES}
          eager={eagerImage}
          className="transition-transform duration-500 ease-out group-hover:scale-[1.04]"
        />
        {discount ? (
          <Badge tone={dealTone} shape="tag" className="absolute top-0 left-0 px-3 py-2 text-xs font-bold">
            {discount}% OFF
          </Badge>
        ) : null}
        {soldOut ? (
          <Badge tone="danger" size="sm" className="absolute right-3 bottom-3 shadow-soft">
            Out of stock
          </Badge>
        ) : null}
        {product.isFeatured ? (
          <Badge tone="soft" size="sm" className="absolute bottom-3 left-3 bg-white/90 shadow-soft backdrop-blur-md">
            <Sparkles aria-hidden="true" />
            Featured
          </Badge>
        ) : null}
        <WishlistButton
          productId={product.id}
          productName={name}
          onToggle={onWishlistToggle}
          className="absolute top-3 right-3"
        />
      </div>

      <div className="flex flex-1 flex-col gap-1.5 p-3.5 sm:gap-2 sm:p-4">
        <div className="flex items-center justify-between gap-2">
          {product.brand ? (
            <Link
              href={brandHref(product.brand.slug)}
              className="relative z-10 truncate text-[0.6875rem] font-bold tracking-[0.12em] text-brand-600 uppercase hover:text-brand-700"
            >
              {product.brand.name}
            </Link>
          ) : (
            <span aria-hidden="true" />
          )}
          <Rating value={product.ratingAvg} count={product.ratingCount} className="shrink-0" />
        </div>
        <h3 className="line-clamp-2 text-sm leading-snug font-bold text-ink sm:text-[0.9375rem]">
          <Link
            href={productHref(product.slug)}
            className="after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-none"
          >
            {name}
          </Link>
        </h3>
        {arabic ? <ArabicText className="line-clamp-1 text-xs font-semibold text-muted">{arabic}</ArabicText> : null}
        {product.shortDescription ? (
          <p className="line-clamp-1 text-xs text-muted max-sm:hidden">{product.shortDescription}</p>
        ) : null}
        {product.price > 0 ? (
          <Price
            price={product.price}
            compareAtPrice={compareAtPrice}
            className="mt-auto pt-1.5"
          />
        ) : null}
        {footer ? <div className="relative z-10 mt-auto flex flex-col gap-2 pt-2.5">{footer}</div> : null}
      </div>
    </article>
  );
}

export function ProductCardSkeleton() {
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-card border border-line bg-surface shadow-soft">
      <Skeleton className="aspect-square w-full rounded-none" />
      <div className="flex flex-col gap-2.5 p-3.5 sm:p-4">
        <div className="flex justify-between gap-2">
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-3 w-10" />
        </div>
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="mt-1.5 h-5 w-24" />
      </div>
    </div>
  );
}
