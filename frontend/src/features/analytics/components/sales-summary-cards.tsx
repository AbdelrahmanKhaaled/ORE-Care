"use client";

import { CheckCircle2Icon, ShoppingBagIcon, TrendingUpIcon, WalletIcon } from "lucide-react";
import { MetricCard } from "@/design-system/components/cards";
import { SkeletonCardGrid } from "@/components/ui/loading";
import { formatMoney } from "@/lib/format";
import type { AnalyticsData } from "../types/analytics.types";
import { formatCount } from "../utils/analytics-format";

export function SalesSummaryCards({ sales, isLoading }: { sales?: AnalyticsData["salesSummary"]; isLoading?: boolean }) {
  if (isLoading || !sales) return <SkeletonCardGrid count={4} />;

  const cards = [
    {
      label: "Revenue",
      value: formatMoney(sales.revenue),
      icon: WalletIcon,
      accent: "brand",
      hint: "Delivered and picked-up orders",
    },
    {
      label: "Total orders",
      value: formatCount(sales.totalOrders),
      icon: ShoppingBagIcon,
      accent: "slate",
      hint: "Every order placed, any status",
    },
    {
      label: "Completed orders",
      value: formatCount(sales.completedOrders),
      icon: CheckCircle2Icon,
      accent: "violet",
      hint: `${formatCount(sales.itemsSold)} units sold`,
    },
    {
      label: "Avg order value",
      value: formatMoney(sales.averageOrderValue),
      icon: TrendingUpIcon,
      accent: "amber",
      hint: "Revenue per completed order",
    },
  ] as const;

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map((card, index) => (
        <MetricCard
          key={card.label}
          {...card}
          className="animate-in fade-in slide-in-from-bottom-2 duration-500"
          style={{ animationDelay: `${index * 60}ms`, animationFillMode: "backwards" }}
        />
      ))}
    </div>
  );
}
