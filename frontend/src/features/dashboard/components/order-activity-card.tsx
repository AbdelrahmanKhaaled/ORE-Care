"use client";

import dynamic from "next/dynamic";
import { ActivityIcon } from "lucide-react";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { EmptyState } from "@/components/ui/errors";
import { SkeletonChart } from "@/components/ui/loading";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate, formatTime } from "@/lib/format";
import type { DashboardStats } from "@/types/admin";
import type { RecentOrderPoint } from "./recent-orders-chart";

const RecentOrdersChart = dynamic(() => import("./recent-orders-chart"), {
  ssr: false,
  loading: () => <SkeletonChart className="h-full" />,
});

/**
 * Built only from `/admin/dashboard` data: the fulfilment split comes from `totals`,
 * and the chart plots the value of the latest orders the API returns.
 */
export function OrderActivityCard({ stats, isLoading }: { stats?: DashboardStats; isLoading?: boolean }) {
  const totals = stats?.totals;
  const inProgress = totals ? Math.max(totals.orders - totals.pendingOrders - totals.deliveredOrders, 0) : 0;
  const segments = totals
    ? [
        { label: "Pending", value: totals.pendingOrders, className: "bg-amber-400" },
        { label: "In progress / closed", value: inProgress, className: "bg-[#8B5CF6]" },
        { label: "Delivered", value: totals.deliveredOrders, className: "bg-primary" },
      ]
    : [];
  const total = totals?.orders ?? 0;

  const points: RecentOrderPoint[] = [...(stats?.recentOrders ?? [])]
    .sort((a, b) => new Date(a.placedAt).getTime() - new Date(b.placedAt).getTime())
    .map((order) => ({
      label: `${formatDate(order.placedAt)} ${formatTime(order.placedAt)}`,
      orderNumber: order.orderNumber,
      amount: Number(order.totalAmount),
    }));

  return (
    <SurfaceCard className="flex flex-col gap-5">
      <CardHeading
        icon={ActivityIcon}
        title="Order Activity"
        description="Fulfilment split and the value of the latest orders"
      />

      <div className="space-y-3">
        {isLoading || !totals ? (
          <>
            <Skeleton className="h-2.5 w-full rounded-full" />
            <div className="flex gap-6">
              <Skeleton className="h-8 w-24" />
              <Skeleton className="h-8 w-24" />
              <Skeleton className="h-8 w-24" />
            </div>
          </>
        ) : (
          <>
            <div
              className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted"
              role="img"
              aria-label={segments.map((s) => `${s.label}: ${s.value}`).join(", ")}
            >
              {total > 0
                ? segments.map((segment) =>
                    segment.value > 0 ? (
                      <div
                        key={segment.label}
                        className={segment.className}
                        style={{ width: `${(segment.value / total) * 100}%` }}
                      />
                    ) : null,
                  )
                : null}
            </div>
            <dl className="grid grid-cols-3 gap-3">
              {segments.map((segment) => (
                <div key={segment.label} className="min-w-0">
                  <dt className="flex items-center gap-1.5 truncate text-[11px] text-muted-foreground">
                    <span className={`size-2 shrink-0 rounded-full ${segment.className}`} aria-hidden="true" />
                    {segment.label}
                  </dt>
                  <dd className="mt-0.5 text-lg font-bold tabular-nums text-foreground">{segment.value.toLocaleString()}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </div>

      <div className="h-64 w-full">
        {isLoading ? (
          <SkeletonChart className="h-full" />
        ) : points.length === 0 ? (
          <EmptyState compact title="No orders yet" description="The chart fills in as soon as customers place orders." />
        ) : (
          <RecentOrdersChart data={points} currency={stats?.currency ?? "SAR"} />
        )}
      </div>
    </SurfaceCard>
  );
}
