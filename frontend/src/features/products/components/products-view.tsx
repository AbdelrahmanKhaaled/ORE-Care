"use client";

import * as React from "react";
import Link from "next/link";
import { PackagePlusIcon, RotateCwIcon } from "lucide-react";
import { useProducts } from "../hooks/use-products";
import { ProductTable } from "./product-table";
import { ProductFilters, EMPTY_PRODUCT_FILTERS } from "./product-filters";
import { ProductDetailSheet } from "./product-detail-sheet";
import { DeleteProductDialog } from "./delete-product-dialog";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { Can } from "@/components/shared/can";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import type { ProductListQuery } from "@/services/api/products.api";
import type { ProductSummary } from "@/types/admin";
import type { ProductFilterValues } from "../types/product.types";

const PAGE_SIZE = 10;

function CreateProductLink() {
  return (
    <Can permission="products.create">
      <Link href="/products/create" className={buttonVariants({ variant: "primary", size: "sm" })}>
        <PackagePlusIcon className="size-3.5" aria-hidden="true" />
        Create product
      </Link>
    </Can>
  );
}

export function ProductsView() {
  const [filters, setFilters] = React.useState<ProductFilterValues>(EMPTY_PRODUCT_FILTERS);
  const [page, setPage] = React.useState(1);
  const debouncedSearch = useDebouncedValue(filters.search.trim());

  const [viewing, setViewing] = React.useState<ProductSummary | null>(null);
  const [deleting, setDeleting] = React.useState<ProductSummary | null>(null);

  const query = React.useMemo<ProductListQuery>(
    () => ({
      page,
      limit: PAGE_SIZE,
      search: debouncedSearch || undefined,
      status: filters.status || undefined,
      brandId: filters.brandId || undefined,
      categoryId: filters.categoryId || undefined,
      // Deleting soft-deletes (and archives), so deleted products only appear under the Archived filter.
      includeDeleted: filters.status === "ARCHIVED" ? true : undefined,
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
        description="Manage your skincare catalog, variants, pricing, and publication status."
        actions={
          <>
            <BrandButton
              variant="outline"
              size="sm"
              onClick={() => refetch()}
              isLoading={isFetching && !isPending}
              leftIcon={<RotateCwIcon className="size-3.5" />}
            >
              Refresh
            </BrandButton>
            <CreateProductLink />
          </>
        }
      />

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
          onView={setViewing}
          onDelete={setDeleting}
          emptyTitle={hasFilters ? "No matching products" : "No products yet"}
          emptyDescription={
            hasFilters
              ? "No products match your search or filters. Try a different SKU, name or filter."
              : "Create your first product to start selling."
          }
          emptyAction={hasFilters ? undefined : <CreateProductLink />}
        />
      )}

      <ProductDetailSheet product={viewing} onClose={() => setViewing(null)} />

      <DeleteProductDialog
        product={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => setViewing((current) => (current?.id === deleting?.id ? null : current))}
      />
    </div>
  );
}
