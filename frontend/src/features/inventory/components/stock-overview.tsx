"use client";

import { AlertTriangleIcon, BoxesIcon, PackageXIcon, StoreIcon } from "lucide-react";
import { CardHeading, MetricCard, SurfaceCard } from "@/design-system/components/cards";
import { BranchStockTable } from "@/features/products/components/branch-stock-table";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { InventoryItem } from "@/types/admin";
import { stockLevelPercent } from "../utils/inventory-stock";
import { StockStatusBadge } from "./inventory-badges";

export function InventorySummaryCards({
  counts,
  isLoading,
  isError,
  onRetry,
}: {
  counts: Record<"total" | "low" | "out", number | undefined>;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}) {
  const shared = { isLoading, error: isError ? "Failed to load" : null, onRetry };
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <MetricCard
        label="Tracked products"
        value={counts.total?.toLocaleString()}
        icon={BoxesIcon}
        hint="Every product synchronised from INBUCO"
        {...shared}
      />
      <MetricCard
        label="Low stock"
        value={counts.low?.toLocaleString()}
        icon={AlertTriangleIcon}
        accent="amber"
        hint="Sellable at or below the alert threshold"
        {...shared}
      />
      <MetricCard
        label="Out of stock"
        value={counts.out?.toLocaleString()}
        icon={PackageXIcon}
        accent="violet"
        hint="Nothing sellable right now"
        {...shared}
      />
    </div>
  );
}

const LEVEL_TONE: Record<InventoryItem["stockStatus"], string> = {
  IN_STOCK: "from-emerald-400 to-emerald-500",
  LOW_STOCK: "from-amber-300 to-amber-500",
  OUT_OF_STOCK: "from-rose-400 to-rose-500",
};

/** Stock snapshot for one product: sellable figure, gauge, ERP/reserved split and branch stock. */
export function ProductStockOverview({ item }: { item: InventoryItem }) {
  const percent = stockLevelPercent(item.sellable, item.lowStockThreshold);
  const thresholdPercent = stockLevelPercent(item.lowStockThreshold, item.lowStockThreshold);
  const facts: Array<{ label: string; value: string; hint: string }> = [
    { label: "ERP available", value: item.erpAvailable.toLocaleString(), hint: "Reported by INBUCO (all branches)" },
    { label: "Reserved (local)", value: item.reservedQuantity.toLocaleString(), hint: "Held by orders not yet in INBUCO" },
    { label: "Low stock at", value: `${item.lowStockThreshold.toLocaleString()} units`, hint: "Alert threshold" },
    { label: "ERP synced", value: formatDateTime(item.erpSyncedAt), hint: "Last stock update from INBUCO" },
  ];

  return (
    <div className="flex flex-col gap-6">
      <SurfaceCard className="relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-16 size-48 rounded-full bg-gradient-to-br from-primary/10 to-[#8B5CF6]/10 blur-2xl"
        />
        <div className="relative grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:items-center">
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                Sellable units
              </span>
              <StockStatusBadge status={item.stockStatus} />
            </div>
            <span className="font-mono text-4xl font-bold tracking-tight tabular-nums text-foreground">
              {item.sellable.toLocaleString()}
            </span>
            <div className="flex flex-col gap-1.5">
              <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <div
                  className={cn(
                    "h-full rounded-full bg-gradient-to-r transition-[width] duration-700 ease-out",
                    LEVEL_TONE[item.stockStatus]
                  )}
                  style={{ width: `${percent}%` }}
                />
                <span className="absolute inset-y-0 w-0.5 bg-foreground/30" style={{ left: `${thresholdPercent}%` }} />
              </div>
              <p className="text-[11px] text-muted-foreground">
                {item.erpAvailable.toLocaleString()} ERP available − {item.reservedQuantity.toLocaleString()} reserved ={" "}
                {item.sellable.toLocaleString()} sellable.
                {item.stockStatus === "OUT_OF_STOCK" ? " Customers cannot order this product." : null}
              </p>
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-3">
            {facts.map((fact) => (
              <div key={fact.label} className="flex min-w-0 flex-col gap-1 rounded-xl border border-border/70 bg-muted/20 p-3" title={fact.hint}>
                <dt className="text-[11px] text-muted-foreground">{fact.label}</dt>
                <dd className="truncate text-xs font-semibold text-foreground">{fact.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </SurfaceCard>

      <SurfaceCard>
        <CardHeading icon={StoreIcon} title="Stock per branch" tone="violet" description="INBUCO quantities per branch; their sum is the ERP available figure." />
        <BranchStockTable branches={item.branches} />
      </SurfaceCard>
    </div>
  );
}
