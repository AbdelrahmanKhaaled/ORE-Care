"use client";

import { UsersIcon } from "lucide-react";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/errors";
import type { AnalyticsData } from "../types/analytics.types";
import { formatCount, formatShare } from "../utils/analytics-format";
import { InfoTip } from "./info-tip";

export function CustomerStatisticsCard({
  stats,
  isLoading,
}: {
  stats?: AnalyticsData["customerStatistics"];
  isLoading: boolean;
}) {
  const returningShare = stats ? formatShare(stats.repeatCustomers, stats.customersWithOrders) : "0%";

  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading
        icon={UsersIcon}
        title="Customers"
        description="Growth and loyalty in the selected range"
        action={
          <InfoTip label="About customer statistics">
            New customers signed up in the range. Returning customers completed two or more orders in the range.
            Status totals are for all time.
          </InfoTip>
        }
      />

      {isLoading || !stats ? (
        <div className="grid grid-cols-2 gap-3" aria-busy="true" aria-label="Loading customer statistics">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-16 rounded-lg" />
          ))}
        </div>
      ) : stats.totalCustomers === 0 ? (
        <EmptyState compact icon={UsersIcon} title="No customers yet" description="Customer statistics appear once shoppers sign up." />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3">
            <div className="rounded-lg bg-primary/[0.06] p-3 ring-1 ring-primary/10">
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">New customers</dt>
              <dd className="mt-1 text-xl font-bold tabular-nums text-primary">{formatCount(stats.newCustomers)}</dd>
            </div>
            <div className="rounded-lg bg-[#8B5CF6]/[0.08] p-3 ring-1 ring-[#8B5CF6]/15">
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Returning</dt>
              <dd className="mt-1 text-xl font-bold tabular-nums text-[#6D28D9] dark:text-[#C4B5FD]">
                {formatCount(stats.repeatCustomers)}
              </dd>
            </div>
          </dl>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Returning share of ordering customers</span>
              <span className="font-semibold tabular-nums text-foreground">
                {returningShare}
                <span className="font-normal text-muted-foreground"> of {formatCount(stats.customersWithOrders)}</span>
              </span>
            </div>
            <div
              className="h-2 w-full overflow-hidden rounded-full bg-muted"
              role="img"
              aria-label={`${returningShare} of ${stats.customersWithOrders} ordering customers returned`}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-primary to-[#8B5CF6] transition-[width] duration-700"
                style={{ width: returningShare }}
              />
            </div>
          </div>

          <dl className="mt-auto grid grid-cols-3 gap-3 border-t border-border/60 pt-3 text-xs">
            <div>
              <dt className="text-muted-foreground">Total</dt>
              <dd className="font-bold tabular-nums text-foreground">{formatCount(stats.totalCustomers)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Active</dt>
              <dd className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{formatCount(stats.activeCustomers)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Suspended</dt>
              <dd className="font-bold tabular-nums text-rose-700 dark:text-rose-400">{formatCount(stats.suspendedCustomers)}</dd>
            </div>
          </dl>
        </>
      )}
    </SurfaceCard>
  );
}
