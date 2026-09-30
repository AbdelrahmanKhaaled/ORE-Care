"use client";

import { CheckCircle2Icon, PackageIcon, TrendingUpIcon, WalletIcon } from "lucide-react";
import { MetricCard } from "@/design-system/components/cards";
import { SkeletonCardGrid } from "@/components/ui/loading";
import { formatMoney } from "@/lib/format";
import type { AnalyticsData } from "@/types/admin";

export function SalesSummaryCards({
  data,
  isLoading,
}: {
  data?: AnalyticsData;
  isLoading?: boolean;
}) {
  const sales = data?.salesSummary;
  if (isLoading || !sales) return <SkeletonCardGrid count={4} />;

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <MetricCard
        label="Gross Revenue"
        value={formatMoney(sales.revenue)}
        icon={WalletIcon}
        accent="brand"
        hint="Completed orders in range"
      />
      <MetricCard
        label="Completed Orders"
        value={sales.completedOrders.toLocaleString()}
        icon={CheckCircle2Icon}
        accent="slate"
        hint="Delivered to customers"
      />
      <MetricCard
        label="Avg Order Value"
        value={formatMoney(Math.round(sales.averageOrderValue))}
        icon={TrendingUpIcon}
        accent="violet"
        hint="Revenue ÷ completed orders"
      />
      <MetricCard
        label="Units Sold"
        value={sales.itemsSold.toLocaleString()}
        icon={PackageIcon}
        accent="amber"
        hint="All completed line items"
      />
    </div>
  );
}
