"use client";

import Link from "next/link";
import { AlertCircleIcon, ArrowRightIcon, PackageCheckIcon } from "lucide-react";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { StatusBadge } from "@/design-system/components/badges";
import { buttonVariants } from "@/design-system/components/buttons";
import { EmptyState } from "@/components/ui/errors";
import { Can } from "@/components/shared/can";
import { SkeletonList } from "@/components/ui/loading";
import { cn } from "@/lib/utils";
import type { LowStockItem } from "@/types/admin";

export function LowStockWidget({
  items = [],
  totalLowStock,
  isLoading,
}: {
  items?: LowStockItem[];
  totalLowStock?: number;
  isLoading?: boolean;
}) {
  const count = totalLowStock ?? items.length;

  return (
    <SurfaceCard className="flex flex-col justify-between gap-3">
      <div>
        <CardHeading
          icon={AlertCircleIcon}
          tone="amber"
          title="Stock Alerts"
          description="Products with sellable stock at or below their threshold"
          action={
            !isLoading && count > 0 ? (
              <StatusBadge variant="lowStock" dot={false}>
                {count} to restock
              </StatusBadge>
            ) : null
          }
        />

        <div className="mt-2">
          {isLoading ? (
            <SkeletonList rows={3} />
          ) : items.length === 0 ? (
            <EmptyState compact icon={PackageCheckIcon} title="Stock is healthy" description="No product is below its stock threshold." />
          ) : (
            <ul className="divide-y divide-border/50">
              {items.slice(0, 5).map((item) => (
                <li key={item.productId} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate text-xs font-semibold text-foreground">{item.productName}</span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {item.sku ? `SKU ${item.sku}` : "No SKU"} · ERP {item.erpAvailable} · reserved {item.reservedQuantity}
                    </span>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 rounded-md px-2 py-0.5 text-xs font-bold tabular-nums",
                      item.sellable === 0
                        ? "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400"
                        : "bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-400"
                    )}
                  >
                    {item.sellable === 0 ? "Out" : `${item.sellable} sellable`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <Can permission="inventory.view">
        <Link
          href="/inventory"
          className={cn(buttonVariants({ variant: "outline", size: "xs" }), "w-full justify-between")}
        >
          View inventory
          <ArrowRightIcon className="size-3.5" aria-hidden="true" />
        </Link>
      </Can>
    </SurfaceCard>
  );
}
