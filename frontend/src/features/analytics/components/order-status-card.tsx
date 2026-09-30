"use client";

import dynamic from "next/dynamic";
import { BarChart3Icon } from "lucide-react";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { orderStatusLabel } from "@/design-system/components/badges";
import { EmptyState } from "@/components/ui/errors";
import { SkeletonChart } from "@/components/ui/loading";
import type { AnalyticsData, OrderStatus } from "@/types/admin";
import type { StatusPoint } from "./order-status-chart";

const OrderStatusChart = dynamic(() => import("./order-status-chart"), {
  ssr: false,
  loading: () => <SkeletonChart className="h-full" />,
});

const STATUS_ORDER: OrderStatus[] = [
  "PENDING",
  "CONFIRMED",
  "PREPARING",
  "READY_FOR_PICKUP",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "PICKED_UP",
  "CANCELLED",
];

export function OrderStatusCard({
  ordersByStatus,
  isLoading,
}: {
  ordersByStatus?: AnalyticsData["salesSummary"]["ordersByStatus"];
  isLoading?: boolean;
}) {
  const points: StatusPoint[] = STATUS_ORDER.map((status) => ({
    status,
    label: orderStatusLabel(status),
    count: Number(ordersByStatus?.[status] ?? 0),
  }));
  const total = points.reduce((sum, point) => sum + point.count, 0);

  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading
        icon={BarChart3Icon}
        title="Orders by Status"
        description="Where every order currently sits in the fulfilment pipeline"
        action={
          !isLoading && total > 0 ? (
            <span className="text-xs text-muted-foreground">
              <span className="font-semibold text-foreground tabular-nums">{total.toLocaleString()}</span> orders
            </span>
          ) : null
        }
      />
      <div className="h-72 w-full">
        {isLoading ? (
          <SkeletonChart className="h-full" />
        ) : total === 0 ? (
          <EmptyState compact icon={BarChart3Icon} title="No orders in this range" description="Status distribution appears once orders are placed." />
        ) : (
          <OrderStatusChart data={points} />
        )}
      </div>
    </SurfaceCard>
  );
}
