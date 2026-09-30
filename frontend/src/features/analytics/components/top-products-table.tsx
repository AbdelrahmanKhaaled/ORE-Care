"use client";

import { TrophyIcon } from "lucide-react";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/errors";
import { formatMoney } from "@/lib/format";
import type { AnalyticsData } from "@/types/admin";

export function TopProductsTable({
  products = [],
  isLoading,
}: {
  products?: AnalyticsData["topProducts"];
  isLoading?: boolean;
}) {
  const maxRevenue = products.length > 0 ? Math.max(...products.map((p) => p.revenue), 1) : 1;

  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading
        icon={TrophyIcon}
        tone="violet"
        title="Top products"
        description="Highest revenue products from completed orders"
      />

      {isLoading ? (
        <div className="space-y-4" aria-busy="true" aria-label="Loading top products">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="space-y-1.5">
              <div className="flex justify-between">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-4 w-16" />
              </div>
              <Skeleton className="h-2 w-full rounded-full" />
            </div>
          ))}
        </div>
      ) : products.length === 0 ? (
        <EmptyState
          compact
          icon={TrophyIcon}
          title="No sales yet"
          description="Best sellers appear here once orders are delivered or picked up."
        />
      ) : (
        <ol className="space-y-4">
          {products.map((item, index) => {
            const percentage = Math.max(2, Math.round((item.revenue / maxRevenue) * 100));
            return (
              <li key={item.productId} className="space-y-1.5">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="min-w-0 truncate font-medium text-foreground">
                    <span className="me-1.5 font-mono text-muted-foreground">{index + 1}.</span>
                    {item.name}
                  </span>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="text-muted-foreground tabular-nums">{item.quantitySold} units</span>
                    <span className="font-bold tabular-nums text-primary">{formatMoney(item.revenue)}</span>
                  </div>
                </div>
                <div
                  className="h-2 w-full overflow-hidden rounded-full bg-muted"
                  role="img"
                  aria-label={`${percentage}% of top product revenue`}
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-primary to-[#8B5CF6] transition-all duration-500"
                    style={{ width: `${percentage}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </SurfaceCard>
  );
}
