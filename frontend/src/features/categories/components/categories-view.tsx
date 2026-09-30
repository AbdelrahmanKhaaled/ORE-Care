"use client";

import * as React from "react";
import Link from "next/link";
import { FolderPlusIcon, RotateCwIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Can } from "@/components/shared/can";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { notifyWarning } from "@/lib/notify";
import type { CategoryListQuery } from "@/services/api/catalog.api";
import type { CategoryItem } from "@/types/admin";
import { useCategories } from "../hooks/use-categories";
import { useDeleteCategory } from "../hooks/use-category-mutations";
import type { CategoryFilterValues } from "../types/category.types";
import { CategoryFilters, EMPTY_CATEGORY_FILTERS } from "./category-filters";
import { CategoryTable } from "./category-table";
import { CategoryDetailSheet } from "./category-detail-sheet";

const PAGE_SIZE = 10;

function CreateCategoryLink() {
  return (
    <Can permission="categories.create">
      <Link href="/categories/create" className={buttonVariants({ variant: "primary", size: "sm" })}>
        <FolderPlusIcon className="size-3.5" aria-hidden="true" />
        Add category
      </Link>
    </Can>
  );
}

export function CategoriesView() {
  const [filters, setFilters] = React.useState<CategoryFilterValues>(EMPTY_CATEGORY_FILTERS);
  const [page, setPage] = React.useState(1);
  const debouncedSearch = useDebouncedValue(filters.search.trim());
  const [viewing, setViewing] = React.useState<CategoryItem | null>(null);
  const [deleting, setDeleting] = React.useState<CategoryItem | null>(null);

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
  const deleteMutation = useDeleteCategory();
  const hasFilters = Boolean(debouncedSearch || filters.status);

  function requestDelete(category: CategoryItem) {
    if (category.childCount > 0) {
      notifyWarning(
        `"${category.name}" has ${category.childCount} sub-${category.childCount === 1 ? "category" : "categories"}. Move or delete them first.`
      );
      return;
    }
    setDeleting(category);
  }

  function handleDelete() {
    if (!deleting) return;
    const id = deleting.id;
    deleteMutation.mutate(id, {
      onSuccess: () => setViewing((current) => (current?.id === id ? null : current)),
      onSettled: () => setDeleting(null),
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Catalog"
        title="Categories"
        description="Organize products into a navigable skincare category hierarchy."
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
            <CreateCategoryLink />
          </>
        }
      />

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
          onDelete={requestDelete}
          emptyTitle={hasFilters ? "No matching categories" : "No categories yet"}
          emptyDescription={
            hasFilters ? "Try a different search term or status." : "Create your first skincare category."
          }
          emptyAction={hasFilters ? undefined : <CreateCategoryLink />}
        />
      )}

      <CategoryDetailSheet category={viewing} onClose={() => setViewing(null)} />

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete category"
        description={
          deleting && deleting.productCount > 0
            ? `"${deleting.name}" is assigned to ${deleting.productCount} ${deleting.productCount === 1 ? "product" : "products"}. Deleting it removes it from navigation; the products stay in the catalog.`
            : `"${deleting?.name ?? "This category"}" will be removed from the catalog.`
        }
        confirmLabel="Delete"
        pending={deleteMutation.isPending}
        onConfirm={handleDelete}
      />
    </div>
  );
}
