"use client";

import * as React from "react";
import { RotateCwIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { BrandButton } from "@/design-system/components/buttons";
import { ErpSyncIndicator } from "@/features/erp/components/erp-sync-indicator";
import { ManagedByInbucoNotice } from "@/features/erp/components/managed-by-inbuco";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import type { CatalogListQuery } from "@/services/api/catalog.api";
import type { BrandItem } from "@/types/admin";
import { useBrands } from "../hooks/use-brands";
import type { BrandFilterValues } from "../types/brand.types";
import { BrandFilters, EMPTY_BRAND_FILTERS } from "./brand-filters";
import { BrandTable } from "./brand-table";
import { BrandDetailSheet } from "./brand-detail-sheet";

const PAGE_SIZE = 10;

export function BrandsView() {
  const [filters, setFilters] = React.useState<BrandFilterValues>(EMPTY_BRAND_FILTERS);
  const [page, setPage] = React.useState(1);
  const debouncedSearch = useDebouncedValue(filters.search.trim());
  const [viewing, setViewing] = React.useState<BrandItem | null>(null);

  const query = React.useMemo<CatalogListQuery>(
    () => ({
      page,
      limit: PAGE_SIZE,
      search: debouncedSearch || undefined,
      isActive: filters.status === "" ? undefined : filters.status === "active",
    }),
    [page, debouncedSearch, filters.status]
  );

  const { data, isPending, error, refetch, isFetching, isPlaceholderData } = useBrands(query);
  const hasFilters = Boolean(debouncedSearch || filters.status);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Catalog"
        title="Brands"
        description="Brands derived from the products synchronised from INBUCO, with their product counts."
        actions={
          <>
            <ErpSyncIndicator />
            <BrandButton
              variant="outline"
              size="sm"
              onClick={() => refetch()}
              isLoading={isFetching && !isPending}
              leftIcon={<RotateCwIcon className="size-3.5" />}
            >
              Refresh
            </BrandButton>
          </>
        }
      />

      <ManagedByInbucoNotice>
        Brands are created automatically from the brand names INBUCO sends with products. They cannot be created,
        edited or deleted here.
      </ManagedByInbucoNotice>

      <BrandFilters
        value={filters}
        onChange={(next) => {
          setFilters(next);
          setPage(1);
        }}
      />

      {error && !data ? (
        <ApiErrorState error={error} resource="brands" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <BrandTable
          brands={data?.items ?? []}
          isLoading={isPending}
          isRefreshing={isPlaceholderData}
          currentPage={data?.pagination.page ?? 1}
          totalPages={data?.pagination.totalPages ?? 1}
          totalItems={data?.pagination.total ?? 0}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          onView={setViewing}
          emptyTitle={hasFilters ? "No matching brands" : "No brands yet"}
          emptyDescription={
            hasFilters ? "Try a different search term or status." : "Brands appear here after an INBUCO synchronisation."
          }
        />
      )}

      <BrandDetailSheet brand={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}
