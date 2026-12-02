import { Star } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { ArabicText } from "@/features/catalog/components/arabic-text";
import { CatalogImage } from "@/features/catalog/components/catalog-image";
import { brandHref } from "@/features/catalog/lib/catalog-routes";
import { arabicName, displayName } from "@/features/catalog/lib/localized-text";
import { effectiveCompareAtPrice } from "@/features/catalog/lib/pricing";
import { discountPercent, formatCount, formatPrice } from "@/lib/format";
import type { ProductDetail } from "@/types/catalog";

/** Brand, English and Arabic name, reviews and the ERP price block from the app's Details screen. */
export function ProductSummary({ product }: { product: ProductDetail }) {
  const compareAtPrice = effectiveCompareAtPrice(product);
  const discount = discountPercent(product.price, compareAtPrice);
  const average = product.ratingAvg.toFixed(1);
  const arabic = arabicName(product);

  return (
    <div className="flex flex-col gap-4">
      {product.brand ? (
        <Link
          href={brandHref(product.brand.slug)}
          className="group inline-flex w-fit items-center gap-2.5 rounded-full text-xs font-bold tracking-[0.14em] text-brand-600 uppercase transition-colors hover:text-brand-700"
        >
          <span className="relative size-8 overflow-hidden rounded-full border border-line bg-surface">
            <CatalogImage src={product.brand.logoUrl} alt="" sizes="32px" />
          </span>
          {product.brand.name}
        </Link>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <h1 className="text-[1.75rem] leading-tight font-bold tracking-tight text-ink sm:text-4xl">{displayName(product)}</h1>
        {arabic ? <ArabicText className="text-lg font-semibold text-muted">{arabic}</ArabicText> : null}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        {product.ratingCount > 0 ? (
          <p className="inline-flex items-center gap-2 font-semibold">
            <span className="sr-only">
              Rated {average} out of 5 from {formatCount(product.ratingCount, "review")}
            </span>
            <span aria-hidden="true" className="inline-flex items-center gap-1 text-ink">
              <Star className="size-4 fill-rating text-rating" />
              {average}
            </span>
            <span aria-hidden="true" className="font-medium text-muted">
              ({formatCount(product.ratingCount, "review")})
            </span>
          </p>
        ) : (
          <p className="font-medium text-muted">No reviews yet</p>
        )}
        {product.purchaseCount > 0 ? (
          <p className="font-medium text-muted sm:ml-auto">{formatCount(product.purchaseCount, "purchase")}</p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-3xl font-bold tracking-tight text-brand-700 sm:text-4xl">
            {discount ? <span className="sr-only">Sale price </span> : null}
            {formatPrice(product.price)}
          </span>
          {discount && compareAtPrice ? (
            <span className="text-lg font-medium text-subtle line-through">
              <span className="sr-only">Original price </span>
              {formatPrice(compareAtPrice)}
            </span>
          ) : null}
        </p>
        {discount ? (
          <Badge tone="warning" className="ml-auto rounded-xs px-3 py-2 text-sm">
            Save {discount}%
          </Badge>
        ) : null}
      </div>

      {product.shortDescription ? <p className="text-[0.9375rem] leading-relaxed text-muted">{product.shortDescription}</p> : null}
    </div>
  );
}
