"use client";

import * as React from "react";
import { RotateCwIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { BrandButton } from "@/design-system/components/buttons";
import { ErpSyncIndicator } from "@/features/erp/components/erp-sync-indicator";
import { ManagedByInbucoNotice } from "@/features/erp/components/managed-by-inbuco";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import type { CategoryListQuery } from "@/services/api/catalog.api";
import type { CategoryItem } from "@/types/admin";
import { useCategories } from "../hooks/use-categories";
import type { CategoryFilterValues } from "../types/category.types";
import { CategoryFilters, EMPTY_CATEGORY_FILTERS } from "./category-filters";
import { CategoryHierarchy } from "./category-hierarchy";
import { CategoryTable } from "./category-table";
import { CategoryDetailSheet } from "./category-detail-sheet";

const PAGE_SIZE = 10;

export function CategoriesView() {
  const [filters, setFilters] = React.useState<CategoryFilterValues>(EMPTY_CATEGORY_FILTERS);
  const [page, setPage] = React.useState(1);
  const debouncedSearch = useDebouncedValue(filters.search.trim());
  const [viewing, setViewing] = React.useState<CategoryItem | null>(null);

  const query = React.useMemo<CategoryListQuery>(
    () => ({
      page,
      limit: PAGE_SIZE,
      search: debouncedSearch || undefined,
      isActive: filters.status === "" ? undefined : filters.status === "active",
    }),
    [page, debouncedSearch, filters.status]
  );

  const { data, isPending, error, refetch, isFetching, isPlaceholderData } = useCategories(query);
  const hasFilters = Boolean(debouncedSearch || filters.status);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Catalog"
        title="Categories"
        description="The category hierarchy imported from INBUCO, with product counts."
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
        Categories, their names and hierarchy are synchronised from INBUCO and are read-only here.
      </ManagedByInbucoNotice>

      <CategoryFilters
        value={filters}
        onChange={(next) => {
          setFilters(next);
          setPage(1);
        }}
      />

      {error && !data ? (
        <ApiErrorState error={error} resource="categories" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <CategoryTable
          categories={data?.items ?? []}
          isLoading={isPending}
          isRefreshing={isPlaceholderData}
          currentPage={data?.pagination.page ?? 1}
          totalPages={data?.pagination.totalPages ?? 1}
          totalItems={data?.pagination.total ?? 0}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          onView={setViewing}
          emptyTitle={hasFilters ? "No matching categories" : "No categories yet"}
          emptyDescription={
            hasFilters ? "Try a different search term or status." : "Categories appear here after an INBUCO synchronisation."
          }
        />
      )}

      <CategoryHierarchy onView={setViewing} />

      <CategoryDetailSheet category={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}
