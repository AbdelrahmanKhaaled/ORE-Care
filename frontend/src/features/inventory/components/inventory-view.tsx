"use client";

import * as React from "react";
import { RotateCwIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { BrandButton } from "@/design-system/components/buttons";
import { ErpSyncIndicator } from "@/features/erp/components/erp-sync-indicator";
import { ManagedByInbucoNotice } from "@/features/erp/components/managed-by-inbuco";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import type { InventoryListQuery } from "@/services/api/inventory.api";
import { useInventory, useInventorySummary } from "../hooks/use-inventory";
import { inventoryFiltersSchema } from "../schemas/inventory.schema";
import type { InventoryFilterValues } from "../types/inventory.types";
import { EMPTY_INVENTORY_FILTERS, hasActiveInventoryFilters, toStockQuery } from "../utils/inventory-stock";
import { InventoryAccessGate } from "./inventory-access-gate";
import { InventoryFilters } from "./inventory-filters";
import { InventoryTable } from "./inventory-table";
import { InventorySummaryCards } from "./stock-overview";

const PAGE_SIZE = 10;

export function InventoryView() {
  return (
    <InventoryAccessGate>
      <InventoryList />
    </InventoryAccessGate>
  );
}

function InventoryList() {
  const [filters, setFilters] = React.useState<InventoryFilterValues>(EMPTY_INVENTORY_FILTERS);
  const [page, setPage] = React.useState(1);

  const validation = inventoryFiltersSchema.safeParse(filters);
  const searchError = validation.success ? undefined : validation.error.issues[0]?.message;
  const debouncedSearch = useDebouncedValue(validation.success ? validation.data.search : "");

  const query = React.useMemo<InventoryListQuery>(
    () => ({
      page,
      limit: PAGE_SIZE,
      search: debouncedSearch || undefined,
      ...toStockQuery(filters.stock),
    }),
    [page, debouncedSearch, filters.stock]
  );

  const { data, isPending, error, refetch, isFetching, isPlaceholderData } = useInventory(query);
  const summary = useInventorySummary();
  const hasFilters = hasActiveInventoryFilters(filters);

  function handleFiltersChange(next: InventoryFilterValues) {
    setFilters(next);
    setPage(1);
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Catalog"
        title="Inventory"
        description="Stock per product: INBUCO stock, units reserved by local orders and what customers can still buy."
        actions={
          <>
          <ErpSyncIndicator />
          <BrandButton
            variant="outline"
            size="sm"
            onClick={() => {
              refetch();
              summary.refetch();
            }}
            isLoading={isFetching && !isPending}
            leftIcon={<RotateCwIcon className="size-3.5" />}
          >
            Refresh
          </BrandButton>
          </>
        }
      />

      <ManagedByInbucoNotice>
        Stock is owned by INBUCO and updated by the synchronisation; it cannot be adjusted here. Sellable = ERP
        available − reserved (local orders not yet reflected in INBUCO).
      </ManagedByInbucoNotice>

      <InventorySummaryCards
        counts={summary.counts}
        isLoading={summary.isPending}
        isError={summary.isError}
        onRetry={() => summary.refetch()}
      />

      <InventoryFilters
        value={filters}
        onChange={handleFiltersChange}
        counts={{ all: summary.counts.total, low: summary.counts.low, out: summary.counts.out }}
        isCountLoading={summary.isPending}
        error={searchError}
      />

      {error && !data ? (
        <ApiErrorState error={error} resource="inventory" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <InventoryTable
          items={data?.items ?? []}
          isLoading={isPending}
          isRefreshing={isPlaceholderData}
          currentPage={data?.pagination.page ?? 1}
          totalPages={data?.pagination.totalPages ?? 1}
          totalItems={data?.pagination.total ?? 0}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          emptyTitle={hasFilters ? "No matching products" : "No inventory yet"}
          emptyDescription={
            hasFilters
              ? "No products match your search or stock filter. Try a different name, SKU or barcode, or clear the filters."
              : "Products appear here after an INBUCO synchronisation."
          }
          emptyAction={
            hasFilters ? (
              <BrandButton variant="outline" size="sm" onClick={() => handleFiltersChange(EMPTY_INVENTORY_FILTERS)}>
                Clear filters
              </BrandButton>
            ) : undefined
          }
        />
      )}
    </div>
  );
}
