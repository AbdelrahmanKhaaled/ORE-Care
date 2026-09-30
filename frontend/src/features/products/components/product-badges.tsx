"use client";

import { StatusBadge } from "@/design-system/components/badges";
import { formatMoney, humanizeEnum } from "@/lib/format";
import type { ProductStatus } from "@/types/admin";

export const LOW_STOCK_THRESHOLD = 5;

export function ProductStatusBadge({ status, isDeleted }: { status: ProductStatus; isDeleted?: boolean }) {
  if (isDeleted) return <StatusBadge variant="archived">Archived</StatusBadge>;
  return (
    <StatusBadge variant={status === "ACTIVE" ? "active" : status === "DRAFT" ? "draft" : "archived"}>
      {humanizeEnum(status)}
    </StatusBadge>
  );
}

export function StockStatusBadge({ totalStock }: { totalStock: number }) {
  if (totalStock === 0) return <StatusBadge variant="outOfStock">Out of stock</StatusBadge>;
  if (totalStock <= LOW_STOCK_THRESHOLD) return <StatusBadge variant="lowStock">Low · {totalStock}</StatusBadge>;
  return <StatusBadge variant="inStock">In stock · {totalStock}</StatusBadge>;
}

export function formatPriceRange(minPrice: number | null, maxPrice: number | null): string {
  if (minPrice === null) return "—";
  if (maxPrice === null || maxPrice === minPrice) return formatMoney(minPrice);
  return `${minPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })} – ${formatMoney(maxPrice)}`;
}
