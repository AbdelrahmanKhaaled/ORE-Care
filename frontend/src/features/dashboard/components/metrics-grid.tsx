"use client";

import { BoxesIcon, ShoppingBagIcon, UsersIcon, WalletIcon } from "lucide-react";
import { MetricCard } from "@/design-system/components/cards";
import { SkeletonCardGrid } from "@/components/ui/loading";
import { formatMoney } from "@/lib/format";
import type { DashboardStats } from "@/types/admin";

interface MetricsGridProps {
  stats?: DashboardStats;
  isLoading: boolean;
}

export function MetricsGrid({ stats, isLoading }: MetricsGridProps) {
  if (isLoading || !stats) return <SkeletonCardGrid count={4} />;

  const { totals, currency } = stats;
  const lowStock = totals.lowStockProducts;

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <MetricCard
        label="Total Revenue"
        value={formatMoney(totals.revenue, currency)}
        icon={WalletIcon}
        accent="brand"
        hint="Delivered and picked-up orders"
      />
      <MetricCard
        label="Total Orders"
        value={totals.orders.toLocaleString()}
        icon={ShoppingBagIcon}
        accent="slate"
        hint={`${totals.pendingOrders.toLocaleString()} pending · ${totals.deliveredOrders.toLocaleString()} delivered`}
      />
      <MetricCard
        label="Registered Users"
        value={totals.users.toLocaleString()}
        icon={UsersIcon}
        accent="violet"
        hint="All customer and staff accounts"
      />
      <MetricCard
        label="Low Stock Products"
        value={lowStock.toLocaleString()}
        icon={BoxesIcon}
        accent="amber"
        trend={
          lowStock > 0
            ? { value: `${lowStock} to restock`, isPositive: false, periodLabel: "sellable at or below threshold" }
            : undefined
        }
        hint={lowStock === 0 ? "All products are above threshold" : undefined}
      />
    </div>
  );
}
