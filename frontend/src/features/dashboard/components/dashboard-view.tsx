"use client";

import { RotateCwIcon } from "lucide-react";
import { useDashboardData } from "../hooks/use-dashboard";
import { MetricsGrid } from "./metrics-grid";
import { OrderActivityCard } from "./order-activity-card";
import { LowStockWidget } from "./low-stock-widget";
import { RecentOrdersCard } from "./recent-orders-card";
import { QuickActionsBar } from "./quick-actions-bar";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { BrandButton } from "@/design-system/components/buttons";
import { useAuthStore } from "@/stores/auth.store";

export function DashboardView() {
  const { data: stats, isPending, error, refetch, isFetching } = useDashboardData();
  const user = useAuthStore((state) => state.user);
  const firstName = user?.fullName?.includes("@") ? null : user?.fullName?.split(" ")[0];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Overview"
        title={firstName ? `Welcome back, ${firstName}` : "Welcome back"}
        description="Your studio overview and live store performance."
        actions={
          <BrandButton
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            isLoading={isFetching}
            leftIcon={<RotateCwIcon className="size-3.5" />}
          >
            Refresh
          </BrandButton>
        }
      />

      <QuickActionsBar />

      {error && !stats ? (
        <ApiErrorState error={error} resource="the dashboard" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <>
          {error ? (
            <ApiErrorState compact error={error} resource="the dashboard" onRetry={() => refetch()} isRetrying={isFetching} />
          ) : null}

          <MetricsGrid stats={stats} isLoading={isPending} />

          <div className="grid gap-6 lg:grid-cols-12">
            <div className="flex min-w-0 flex-col gap-6 lg:col-span-7 xl:col-span-8">
              <OrderActivityCard stats={stats} isLoading={isPending} />
            </div>
            <div className="flex min-w-0 flex-col gap-6 lg:col-span-5 xl:col-span-4">
              <LowStockWidget items={stats?.lowStock} totalLowStock={stats?.totals.lowStockVariants} isLoading={isPending} />
              <RecentOrdersCard orders={stats?.recentOrders} currency={stats?.currency} isLoading={isPending} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
