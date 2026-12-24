"use client";

import Link from "next/link";
import * as React from "react";
import { RotateCwIcon } from "lucide-react";
import { useOrders } from "../hooks/use-orders";
import { OrderStatusTabs } from "./order-status-tabs";
import { OrderFilters } from "./order-filters";
import { OrdersTable } from "./orders-table";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { BrandButton } from "@/design-system/components/buttons";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import type { OrderListQuery } from "@/services/api/orders.api";
import { orderFiltersSchema } from "../schemas/order.schema";
import type { OrderFilterValues } from "../types/order.types";
import { EMPTY_ORDER_FILTERS, hasActiveOrderFilters, toDateRange } from "../utils/order-query";

const PAGE_SIZE = 10;

export function OrdersView() {
  const [filters, setFilters] = React.useState<OrderFilterValues>(EMPTY_ORDER_FILTERS);
  const [applied, setApplied] = React.useState<OrderFilterValues>(EMPTY_ORDER_FILTERS);
  const [fulfillmentType, setFulfillmentType] = React.useState<"DELIVERY" | "PICKUP" | undefined>();
  const [page, setPage] = React.useState(1);
  const debouncedSearch = useDebouncedValue(applied.search.trim());

  const validation = orderFiltersSchema.safeParse(filters);
  const filterErrors = validation.success
    ? {}
    : Object.fromEntries(validation.error.issues.map((issue) => [String(issue.path[0]), issue.message]));

  function handleFiltersChange(next: OrderFilterValues) {
    setFilters(next);
    // An invalid range keeps the last valid results on screen while the error is shown.
    if (orderFiltersSchema.safeParse(next).success) {
      setApplied(next);
      setPage(1);
    }
  }

  const query = React.useMemo<OrderListQuery>(
    () => ({
      page,
      fulfillmentType,
      limit: PAGE_SIZE,
      status: applied.status || undefined,
      search: debouncedSearch || undefined,
      ...toDateRange(applied.from, applied.to),
    }),
    [page, fulfillmentType, applied.status, applied.from, applied.to, debouncedSearch]
  );

  const { data, isPending, error, refetch, isFetching, isPlaceholderData } = useOrders(query);
  const hasFilters = hasActiveOrderFilters(applied);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Operations"
        title="Orders"
        description="Track customer orders, confirm new requests and move them through delivery."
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

      <div className="flex flex-wrap gap-4">
        <Link href="/orders/returns" className="w-fit text-sm font-semibold underline">Return Requests</Link>
        <Link href="/orders/refunds" className="w-fit text-sm font-semibold underline">Refund Requests</Link>
      </div>
      <div className="flex flex-wrap gap-2" aria-label="Fulfillment filter">
        {([undefined, "DELIVERY", "PICKUP"] as const).map((type) => <BrandButton key={type ?? "all"} size="sm"
          variant={fulfillmentType === type ? "primary" : "outline"} aria-pressed={fulfillmentType === type}
          onClick={() => { setFulfillmentType(type); setPage(1); }}>
          {type === undefined ? "All fulfillment" : type === "PICKUP" ? "Pickup" : "Delivery"}
        </BrandButton>)}
      </div>
      <OrderStatusTabs
        selectedStatus={filters.status}
        onSelectStatus={(status) => handleFiltersChange({ ...filters, status })}
        counts={data?.statusCounts}
        isLoading={isPending}
      />

      <OrderFilters value={filters} onChange={handleFiltersChange} errors={filterErrors} />

      {error && !data ? (
        <ApiErrorState error={error} resource="orders" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <OrdersTable
          orders={data?.items ?? []}
          isLoading={isPending}
          isRefreshing={isPlaceholderData}
          currentPage={data?.pagination?.page ?? 1}
          totalPages={data?.pagination?.totalPages ?? 1}
          totalItems={data?.pagination?.total ?? 0}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          emptyTitle={hasFilters ? "No matching orders" : "No orders yet"}
          emptyDescription={
            hasFilters
              ? "No orders match your search, status or date range. Try widening the filters."
              : "Orders placed by customers on the storefront will appear here."
          }
          emptyAction={
            hasFilters ? (
              <BrandButton variant="outline" size="sm" onClick={() => handleFiltersChange(EMPTY_ORDER_FILTERS)}>
                Clear filters
              </BrandButton>
            ) : undefined
          }
        />
      )}
    </div>
  );
}
