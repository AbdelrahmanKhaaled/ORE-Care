"use client";

import { SparklesIcon, UsersIcon } from "lucide-react";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/errors";
import type { AnalyticsData } from "@/types/admin";

type Breakdown = AnalyticsData["skinStatistics"]["skinTypes"];

function BreakdownList({ title, items }: { title: string; items: Breakdown }) {
  return (
    <div className="space-y-2.5">
      <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{title}</h4>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">No data yet</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 text-xs">
              <span className="truncate font-medium text-foreground">{item.name}</span>
              <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-foreground">
                {item.count}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SkinIntelligenceCard({
  stats,
  customerStats,
  isLoading,
}: {
  stats?: AnalyticsData["skinStatistics"];
  customerStats?: AnalyticsData["customerStatistics"];
  isLoading?: boolean;
}) {
  const repeatRate =
    customerStats && customerStats.customersWithOrders > 0
      ? Math.round((customerStats.repeatCustomers / customerStats.customersWithOrders) * 100)
      : 0;

  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading
        icon={SparklesIcon}
        tone="violet"
        title="Skin insights"
        description="Skin types and concerns from customer skin profiles"
        action={
          !isLoading ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
              <UsersIcon className="size-3" aria-hidden="true" />
              {(stats?.profiles ?? 0).toLocaleString()} profiles
            </span>
          ) : null
        }
      />

      {isLoading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading skin insights">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ) : !stats || stats.profiles === 0 ? (
        <EmptyState
          compact
          icon={SparklesIcon}
          title="No skin profiles yet"
          description="Insights appear once customers complete their skin analysis."
        />
      ) : (
        <div className="grid gap-6 sm:grid-cols-2">
          <BreakdownList title="Skin types" items={stats.skinTypes} />
          <BreakdownList title="Top concerns" items={stats.concerns} />
        </div>
      )}

      {!isLoading && customerStats ? (
        <dl className="mt-auto grid grid-cols-3 gap-3 border-t border-border/60 pt-3 text-xs">
          <div>
            <dt className="text-muted-foreground">Customers</dt>
            <dd className="font-bold tabular-nums text-foreground">{customerStats.totalCustomers.toLocaleString()}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Active</dt>
            <dd className="font-bold tabular-nums text-foreground">{customerStats.activeCustomers.toLocaleString()}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Repeat rate</dt>
            <dd className="font-bold tabular-nums text-foreground">{repeatRate}%</dd>
          </div>
        </dl>
      ) : null}
    </SurfaceCard>
  );
}
