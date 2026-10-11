"use client";

import dynamic from "next/dynamic";
import type { LucideIcon } from "lucide-react";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { EmptyState } from "@/components/ui/errors";
import { SkeletonChart } from "@/components/ui/loading";
import { cn } from "@/lib/utils";
import type { AnalyticsData } from "../types/analytics.types";
import { GRANULARITY_LABEL } from "../utils/analytics-range";
import type { TrendMetric } from "./trend-chart";

const TrendChart = dynamic(() => import("./trend-chart"), {
  ssr: false,
  loading: () => <SkeletonChart className="h-full" />,
});

const HAS_VALUE: Record<TrendMetric, (p: AnalyticsData["salesTrend"]["points"][number]) => boolean> = {
  revenue: (p) => p.revenue > 0,
  orders: (p) => p.orders > 0,
  customers: (p) => p.newCustomers > 0,
};

export function TrendCard({
  metric,
  icon,
  tone,
  title,
  description,
  total,
  trend,
  isLoading,
  emptyTitle,
  emptyDescription,
  className,
}: {
  metric: TrendMetric;
  icon: LucideIcon;
  tone?: "brand" | "violet" | "amber";
  title: string;
  description: string;
  /** Backend total for the whole range, shown next to the title. */
  total?: string;
  trend?: AnalyticsData["salesTrend"];
  isLoading: boolean;
  emptyTitle: string;
  emptyDescription: string;
  className?: string;
}) {
  const points = trend?.points ?? [];
  const hasData = points.some(HAS_VALUE[metric]);

  return (
    <SurfaceCard className={cn("flex flex-col gap-4", className)}>
      <CardHeading
        icon={icon}
        tone={tone}
        title={title}
        description={description}
        action={
          !isLoading && trend && hasData ? (
            <div className="flex items-center gap-2 text-xs">
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                {GRANULARITY_LABEL[trend.granularity]}
              </span>
              {total ? <span className="font-bold tabular-nums text-foreground">{total}</span> : null}
            </div>
          ) : null
        }
      />
      <div className="h-64 w-full sm:h-72">
        {isLoading || !trend ? (
          <SkeletonChart className="h-full" />
        ) : !hasData ? (
          <EmptyState compact icon={icon} title={emptyTitle} description={emptyDescription} className="h-full" />
        ) : (
          <TrendChart metric={metric} points={points} granularity={trend.granularity} />
        )}
      </div>
    </SurfaceCard>
  );
}
