"use client";

import { RotateCwIcon } from "lucide-react";
import { useAnalytics } from "../hooks/use-analytics";
import { SalesSummaryCards } from "./sales-summary-cards";
import { OrderStatusCard } from "./order-status-card";
import { TopProductsTable } from "./top-products-table";
import { SkinIntelligenceCard } from "./skin-intelligence-card";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { BrandButton } from "@/design-system/components/buttons";

export function AnalyticsView() {
  const { data, isPending, error, refetch, isFetching } = useAnalytics();

  const refreshButton = (
    <BrandButton
      variant="outline"
      size="sm"
      onClick={() => refetch()}
      isLoading={isFetching && !isPending}
      leftIcon={<RotateCwIcon className="size-3.5" />}
    >
      Refresh
    </BrandButton>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Overview"
        title="Analytics"
        description="Sales performance, best-selling products, and customer skin insights."
        actions={refreshButton}
      />

      {error && !data ? (
        <ApiErrorState error={error} resource="analytics" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <>
          {error ? (
            <ApiErrorState error={error} resource="analytics" onRetry={() => refetch()} isRetrying={isFetching} compact />
          ) : null}

          <SalesSummaryCards data={data} isLoading={isPending} />

          <OrderStatusCard ordersByStatus={data?.salesSummary.ordersByStatus} isLoading={isPending} />

          <div className="grid gap-6 lg:grid-cols-2">
            <TopProductsTable products={data?.topProducts} isLoading={isPending} />
            <SkinIntelligenceCard
              stats={data?.skinStatistics}
              customerStats={data?.customerStatistics}
              isLoading={isPending}
            />
          </div>
        </>
      )}
    </div>
  );
}
