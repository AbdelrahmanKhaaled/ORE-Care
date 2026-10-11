"use client";

import { SparklesIcon, UsersIcon } from "lucide-react";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/errors";
import type { AnalyticsData, SkinBreakdown } from "../types/analytics.types";
import { barWidth, formatCount, formatShare } from "../utils/analytics-format";
import { InfoTip } from "./info-tip";

const MAX_ITEMS = 6;

function BreakdownList({ title, items, profiles, barClass }: { title: string; items: SkinBreakdown; profiles: number; barClass: string }) {
  const shown = items.slice(0, MAX_ITEMS);
  const max = shown[0]?.count ?? 0;

  return (
    <section className="flex flex-col gap-2.5">
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{title}</h3>
      {shown.length === 0 ? (
        <p className="text-xs text-muted-foreground">No answers yet</p>
      ) : (
        <ul className="space-y-2.5">
          {shown.map((item) => (
            <li key={item.id} className="space-y-1" title={`${item.count} of ${profiles} profiles`}>
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="truncate font-medium text-foreground">{item.name}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  <span className="font-semibold text-foreground">{formatCount(item.count)}</span> · {formatShare(item.count, profiles)}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <div className={`h-full rounded-full transition-[width] duration-700 ${barClass}`} style={{ width: barWidth(item.count, max) }} />
              </div>
            </li>
          ))}
        </ul>
      )}
      {items.length > MAX_ITEMS ? (
        <p className="text-[11px] text-muted-foreground">+{items.length - MAX_ITEMS} more</p>
      ) : null}
    </section>
  );
}

export function SkinStatisticsCard({ stats, isLoading }: { stats?: AnalyticsData["skinStatistics"]; isLoading: boolean }) {
  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading
        icon={SparklesIcon}
        tone="violet"
        title="Skin insights"
        description="From customers' current skin profiles, all time"
        action={
          <div className="flex items-center gap-1.5">
            {!isLoading && stats ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                <UsersIcon className="size-3" aria-hidden="true" />
                {formatCount(stats.profiles)} profiles
              </span>
            ) : null}
            <InfoTip label="About skin insights">
              Customers can pick several concerns and goals, so shares can add up to more than 100%. Not affected by the date range.
            </InfoTip>
          </div>
        }
      />

      {isLoading || !stats ? (
        <div className="grid gap-6 md:grid-cols-3" aria-busy="true" aria-label="Loading skin insights">
          {Array.from({ length: 3 }, (_, col) => (
            <div key={col} className="space-y-3">
              <Skeleton className="h-3 w-20" />
              {Array.from({ length: 4 }, (_, row) => (
                <Skeleton key={row} className="h-6 w-full" />
              ))}
            </div>
          ))}
        </div>
      ) : stats.profiles === 0 ? (
        <EmptyState
          compact
          icon={SparklesIcon}
          title="No skin profiles yet"
          description="Insights appear once customers complete their skin analysis."
        />
      ) : (
        <div className="grid gap-6 md:grid-cols-3">
          <BreakdownList title="Skin types" items={stats.skinTypes} profiles={stats.profiles} barClass="bg-primary" />
          <BreakdownList title="Skin concerns" items={stats.concerns} profiles={stats.profiles} barClass="bg-[#8B5CF6]" />
          <BreakdownList title="Beauty goals" items={stats.beautyGoals} profiles={stats.profiles} barClass="bg-amber-400" />
        </div>
      )}
    </SurfaceCard>
  );
}
