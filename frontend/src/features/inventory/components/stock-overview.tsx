"use client";

import { AlertTriangleIcon, BoxesIcon, PackageXIcon } from "lucide-react";
import { MetricCard, SurfaceCard } from "@/design-system/components/cards";
import { formatDate, formatMoney, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { InventoryItem } from "@/types/admin";
import { stockLevelPercent, variantLabel } from "../utils/inventory-stock";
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
        label="Tracked variants"
        value={counts.total?.toLocaleString()}
        icon={BoxesIcon}
        hint="Every sellable size across the catalog"
        {...shared}
      />
      <MetricCard
        label="Low stock"
        value={counts.low?.toLocaleString()}
        icon={AlertTriangleIcon}
        accent="amber"
        hint="At or below their alert threshold"
        {...shared}
      />
      <MetricCard
        label="Out of stock"
        value={counts.out?.toLocaleString()}
        icon={PackageXIcon}
        accent="violet"
        hint="Unavailable to customers right now"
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

/** Stock snapshot for one variant: big on-hand figure, level gauge and key facts. */
export function VariantStockOverview({ item }: { item: InventoryItem }) {
  const percent = stockLevelPercent(item.quantityOnHand, item.lowStockThreshold);
  const thresholdPercent = stockLevelPercent(item.lowStockThreshold, item.lowStockThreshold);
  const facts: Array<{ label: string; value: string }> = [
    { label: "Variant", value: variantLabel(item) },
    { label: "Unit price", value: formatMoney(item.price) },
    { label: "Low stock at", value: `${item.lowStockThreshold.toLocaleString()} units` },
    {
      label: "Last updated",
      value: item.updatedAt ? `${formatDate(item.updatedAt)} · ${formatTime(item.updatedAt)}` : "Never stocked",
    },
  ];

  return (
    <SurfaceCard className="relative overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-16 -top-16 size-48 rounded-full bg-gradient-to-br from-primary/10 to-[#8B5CF6]/10 blur-2xl"
      />
      <div className="relative grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:items-center">
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Units on hand
            </span>
            <StockStatusBadge status={item.stockStatus} />
          </div>
          <span className="font-mono text-4xl font-bold tracking-tight tabular-nums text-foreground">
            {item.quantityOnHand.toLocaleString()}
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
              {item.stockStatus === "OUT_OF_STOCK"
                ? "No units left — customers cannot order this variant."
                : item.stockStatus === "LOW_STOCK"
                  ? `Within ${item.lowStockThreshold.toLocaleString()} units of running out. Consider restocking.`
                  : `${(item.quantityOnHand - item.lowStockThreshold).toLocaleString()} units above the alert threshold.`}
            </p>
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-3">
          {facts.map((fact) => (
            <div key={fact.label} className="flex min-w-0 flex-col gap-1 rounded-xl border border-border/70 bg-muted/20 p-3">
              <dt className="text-[11px] text-muted-foreground">{fact.label}</dt>
              <dd className="truncate text-xs font-semibold text-foreground">{fact.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </SurfaceCard>
  );
}
