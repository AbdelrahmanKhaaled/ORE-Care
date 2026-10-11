"use client";

import { StatusBadge, type StatusBadgeProps } from "@/design-system/components/badges";
import { cn } from "@/lib/utils";
import type { StockMovementType, StockStatus } from "@/types/admin";
import { MOVEMENT_TYPE_LABEL, STOCK_STATUS_LABEL, stockLevelPercent } from "../utils/inventory-stock";

type BadgeVariant = NonNullable<StatusBadgeProps["variant"]>;

const STOCK_STATUS_VARIANT: Record<StockStatus, BadgeVariant> = {
  IN_STOCK: "inStock",
  LOW_STOCK: "lowStock",
  OUT_OF_STOCK: "outOfStock",
};

const MOVEMENT_TYPE_VARIANT: Record<StockMovementType, BadgeVariant> = {
  RESTOCK: "inStock",
  SALE: "confirmed",
  RETURN: "preparing",
  ADJUSTMENT: "pending",
  ORDER_CANCELLED: "draft",
};

export function StockStatusBadge({ status, className }: { status: StockStatus; className?: string }) {
  return (
    <StatusBadge variant={STOCK_STATUS_VARIANT[status]} className={cn("whitespace-nowrap", className)}>
      {STOCK_STATUS_LABEL[status]}
    </StatusBadge>
  );
}

export function MovementTypeBadge({ type, className }: { type: StockMovementType; className?: string }) {
  return (
    <StatusBadge variant={MOVEMENT_TYPE_VARIANT[type]} dot={false} className={cn("whitespace-nowrap", className)}>
      {MOVEMENT_TYPE_LABEL[type]}
    </StatusBadge>
  );
}

const METER_TONE: Record<StockStatus, string> = {
  IN_STOCK: "bg-emerald-500",
  LOW_STOCK: "bg-amber-500",
  OUT_OF_STOCK: "bg-rose-500",
};

/** Thin stock bar; the tick marks the low-stock threshold. */
export function StockMeter({
  quantityOnHand,
  lowStockThreshold,
  status,
  className,
}: {
  quantityOnHand: number;
  lowStockThreshold: number;
  status: StockStatus;
  className?: string;
}) {
  const percent = stockLevelPercent(quantityOnHand, lowStockThreshold);
  const thresholdPercent = stockLevelPercent(lowStockThreshold, lowStockThreshold);

  return (
    <div className={cn("relative h-1.5 w-full overflow-hidden rounded-full bg-muted", className)} aria-hidden="true">
      <div
        className={cn("h-full rounded-full transition-[width] duration-500 ease-out", METER_TONE[status])}
        style={{ width: `${Math.max(percent, status === "OUT_OF_STOCK" ? 0 : 4)}%` }}
      />
      <span className="absolute inset-y-0 w-px bg-foreground/25" style={{ left: `${thresholdPercent}%` }} />
    </div>
  );
}
