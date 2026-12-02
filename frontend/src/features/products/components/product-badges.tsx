"use client";

import { StatusBadge } from "@/design-system/components/badges";
import { formatMoney } from "@/lib/format";
import type { ProductAvailability, ProductStatus, ProductSummary } from "@/types/admin";

const STATUS_LABEL: Record<ProductStatus, string> = {
  ACTIVE: "Active",
  ARCHIVED: "Inactive in ERP",
  DRAFT: "Draft",
};

export function ProductStatusBadge({ status, isDeleted }: { status: ProductStatus; isDeleted?: boolean }) {
  if (isDeleted) return <StatusBadge variant="cancelled">Deleted</StatusBadge>;
  return (
    <StatusBadge variant={status === "ACTIVE" ? "active" : status === "DRAFT" ? "draft" : "archived"} className="whitespace-nowrap">
      {STATUS_LABEL[status]}
    </StatusBadge>
  );
}

/** Availability is based on the sellable quantity (ERP stock minus local reservations). */
export function AvailabilityBadge({ availability }: { availability: Pick<ProductAvailability, "sellable" | "stockStatus"> }) {
  const { sellable, stockStatus } = availability;
  if (stockStatus === "OUT_OF_STOCK") return <StatusBadge variant="outOfStock" className="whitespace-nowrap">Out of stock</StatusBadge>;
  if (stockStatus === "LOW_STOCK")
    return <StatusBadge variant="lowStock" className="whitespace-nowrap">Low · {sellable.toLocaleString()}</StatusBadge>;
  return <StatusBadge variant="inStock" className="whitespace-nowrap">In stock · {sellable.toLocaleString()}</StatusBadge>;
}

/** Effective price with the struck-through compare-at price when the product is on sale. */
export function ProductPrice({
  product,
}: {
  product: Pick<ProductSummary, "price" | "regularPrice" | "salePrice" | "compareAtPrice" | "onSale" | "currency">;
}) {
  const strike = product.compareAtPrice ?? (product.onSale ? product.regularPrice : null);
  return (
    <span className="inline-flex flex-col">
      <span className="font-semibold tabular-nums text-foreground">{formatMoney(product.price, product.currency)}</span>
      {strike !== null && strike !== product.price ? (
        <span className="text-[11px] tabular-nums text-muted-foreground line-through">
          {formatMoney(strike, product.currency)}
        </span>
      ) : null}
    </span>
  );
}
