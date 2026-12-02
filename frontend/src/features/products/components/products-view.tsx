"use client";

import * as React from "react";
import { RotateCwIcon } from "lucide-react";
import { useProducts } from "../hooks/use-products";
import { ProductTable } from "./product-table";
import { ProductFilters, EMPTY_PRODUCT_FILTERS } from "./product-filters";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { BrandButton } from "@/design-system/components/buttons";
import { ErpSyncIndicator } from "@/features/erp/components/erp-sync-indicator";
import { ManagedByInbucoNotice } from "@/features/erp/components/managed-by-inbuco";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import type { ProductListQuery } from "@/services/api/products.api";
import type { ProductFilterValues } from "../types/product.types";

const PAGE_SIZE = 10;

export function ProductsView() {
  const [filters, setFilters] = React.useState<ProductFilterValues>(EMPTY_PRODUCT_FILTERS);
  const [page, setPage] = React.useState(1);
  const debouncedSearch = useDebouncedValue(filters.search.trim());

  const query = React.useMemo<ProductListQuery>(
    () => ({
      page,
      limit: PAGE_SIZE,
      search: debouncedSearch || undefined,
      status: filters.status || undefined,
      brandId: filters.brandId || undefined,
      categoryId: filters.categoryId || undefined,
    }),
    [page, debouncedSearch, filters.status, filters.brandId, filters.categoryId]
  );

  const { data, isPending, error, refetch, isFetching, isPlaceholderData } = useProducts(query);

  function handleFiltersChange(next: ProductFilterValues) {
    setFilters(next);
    setPage(1);
  }

  const hasFilters = Boolean(debouncedSearch || filters.status || filters.brandId || filters.categoryId);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Catalog"
        title="Products"
        description="Products, prices and stock synchronised from INBUCO. Add local details such as usage, ingredients and skin targeting."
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
        Names, SKUs, barcodes, prices, brands, categories, images, status and stock come from INBUCO and cannot be
        edited here. Only the local enrichment (how to use, ingredients, tags, skin targeting, featured) is editable.
      </ManagedByInbucoNotice>

      <ProductFilters value={filters} onChange={handleFiltersChange} />

      {error && !data ? (
        <ApiErrorState error={error} resource="products" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <ProductTable
          products={data?.items ?? []}
          isLoading={isPending}
          isRefreshing={isPlaceholderData}
          currentPage={data?.pagination?.page ?? 1}
          totalPages={data?.pagination?.totalPages ?? 1}
          totalItems={data?.pagination?.total ?? 0}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          emptyTitle={hasFilters ? "No matching products" : "No products yet"}
          emptyDescription={
            hasFilters
              ? "No products match your search or filters. Try a different name, SKU, barcode or filter."
              : "Products appear here after an INBUCO synchronisation."
          }
        />
      )}
    </div>
  );
}
