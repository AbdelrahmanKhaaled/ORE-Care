"use client";

import * as React from "react";
import { FolderTreeIcon, LineChartIcon, RotateCwIcon, ShoppingCartIcon, TrophyIcon, UserPlusIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { BrandButton } from "@/design-system/components/buttons";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useAnalytics } from "../hooks/use-analytics";
import { analyticsFiltersSchema } from "../schemas/analytics.schema";
import type { AnalyticsFilterValues, RankingRow } from "../types/analytics.types";
import { formatCount } from "../utils/analytics-format";
import { defaultAnalyticsFilters, formatRangeLabel, toAnalyticsQuery, todayUtc } from "../utils/analytics-range";
import { AnalyticsAccessGate } from "./analytics-access-gate";
import { AnalyticsFilters, type AnalyticsFilterErrors } from "./analytics-filters";
import { CustomerStatisticsCard } from "./customer-statistics-card";
import { LocationStatisticsCard } from "./location-statistics-card";
import { OrderStatusCard } from "./order-status-card";
import { RankingTable } from "./ranking-table";
import { SalesSummaryCards } from "./sales-summary-cards";
import { SkinStatisticsCard } from "./skin-statistics-card";
import { TrendCard } from "./trend-card";

export function AnalyticsView() {
  return (
    <AnalyticsAccessGate>
      <AnalyticsDashboard />
    </AnalyticsAccessGate>
  );
}

function AnalyticsDashboard() {
  const [today] = React.useState(() => todayUtc());
  const schema = React.useMemo(() => analyticsFiltersSchema(today), [today]);
  const [draft, setDraft] = React.useState<AnalyticsFilterValues>(() => defaultAnalyticsFilters(today));
  const [applied, setApplied] = React.useState<AnalyticsFilterValues>(draft);

  const validation = schema.safeParse(draft);
  const errors: AnalyticsFilterErrors = {};
  if (!validation.success) {
    for (const issue of validation.error.issues) {
      const field = issue.path[0];
      if ((field === "from" || field === "to") && !errors[field]) errors[field] = issue.message;
    }
  }

  function handleFiltersChange(next: AnalyticsFilterValues) {
    setDraft(next);
    if (schema.safeParse(next).success) setApplied(next);
  }

  const query = React.useMemo(() => toAnalyticsQuery(applied), [applied]);
  const rankingKey = JSON.stringify(query);
  const { data, isPending, error, refetch, isFetching, isPlaceholderData } = useAnalytics(query);
  const isLoading = isPending;

  const topProducts: RankingRow[] = (data?.topProducts ?? []).map((p) => ({
    id: p.productId,
    name: p.name,
    href: `/products/${p.productId}`,
    quantitySold: p.quantitySold,
    revenue: p.revenue,
  }));
  const topCategories: RankingRow[] = (data?.topCategories ?? []).map((c) => ({
    id: c.categoryId,
    name: c.name,
    href: `/categories/${c.categoryId}`,
    quantitySold: c.quantitySold,
    revenue: c.revenue,
  }));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Overview"
        title="Analytics"
        description={`Sales, best sellers, customers, locations and skin insights · ${formatRangeLabel(applied)}`}
        actions={
          <BrandButton
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            isLoading={isFetching && !isPending}
            leftIcon={<RotateCwIcon className="size-3.5" />}
          >
            Refresh
          </BrandButton>
        }
      />

      <AnalyticsFilters value={draft} today={today} errors={errors} onChange={handleFiltersChange} />

      {error && !data ? (
        <ApiErrorState error={error} resource="analytics" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <div
          aria-busy={isFetching}
          className={cn("flex flex-col gap-6 transition-opacity duration-300", isPlaceholderData && "opacity-60")}
        >
          {error ? (
            <ApiErrorState error={error} resource="analytics" onRetry={() => refetch()} isRetrying={isFetching} compact />
          ) : null}

          <SalesSummaryCards sales={data?.salesSummary} isLoading={isLoading} />

          <div className="grid gap-6 xl:grid-cols-2">
            <TrendCard
              metric="revenue"
              icon={LineChartIcon}
              title="Revenue over time"
              description="Revenue from delivered and picked-up orders"
              total={data ? formatMoney(data.salesSummary.revenue) : undefined}
              trend={data?.salesTrend}
              isLoading={isLoading}
              emptyTitle="No revenue in this range"
              emptyDescription="Revenue appears once orders are delivered or picked up."
            />
            <TrendCard
              metric="orders"
              icon={ShoppingCartIcon}
              tone="violet"
              title="Orders over time"
              description="Orders placed versus orders completed"
              total={data ? `${formatCount(data.salesSummary.totalOrders)} orders` : undefined}
              trend={data?.salesTrend}
              isLoading={isLoading}
              emptyTitle="No orders in this range"
              emptyDescription="Try a wider date range."
            />
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <RankingTable
              key={`products-${rankingKey}`}
              icon={TrophyIcon}
              tone="violet"
              title="Top products"
              description={`Best sellers from completed orders · top ${applied.top}`}
              info="Ranked by units sold, then revenue, across delivered and picked-up orders in the range."
              itemLabel="Product"
              rows={topProducts}
              isLoading={isLoading}
              emptyTitle="No sales in this range"
              emptyDescription="Best sellers appear once orders are delivered or picked up."
            />
            <RankingTable
              key={`categories-${rankingKey}`}
              icon={FolderTreeIcon}
              tone="amber"
              title="Top categories"
              description={`Category performance · top ${applied.top}`}
              info="A product in several categories counts toward each of them, so category totals can overlap."
              itemLabel="Category"
              rows={topCategories}
              isLoading={isLoading}
              emptyTitle="No category sales in this range"
              emptyDescription="Category rankings appear once orders are completed."
            />
          </div>

          <div className="grid gap-6 xl:grid-cols-3">
            <TrendCard
              metric="customers"
              icon={UserPlusIcon}
              tone="violet"
              title="Customer growth"
              description="New customer sign-ups over time"
              total={data ? `${formatCount(data.customerStatistics.newCustomers)} new` : undefined}
              trend={data?.salesTrend}
              isLoading={isLoading}
              emptyTitle="No new customers in this range"
              emptyDescription="Sign-ups appear here as shoppers create accounts."
              className="xl:col-span-2"
            />
            <CustomerStatisticsCard stats={data?.customerStatistics} isLoading={isLoading} />
          </div>

          <LocationStatisticsCard
            key={`locations-${rankingKey}`}
            stats={data?.locationStatistics}
            top={applied.top}
            isLoading={isLoading}
          />

          <SkinStatisticsCard stats={data?.skinStatistics} isLoading={isLoading} />

          <OrderStatusCard ordersByStatus={data?.salesSummary.ordersByStatus} isLoading={isLoading} />
        </div>
      )}
    </div>
  );
}
