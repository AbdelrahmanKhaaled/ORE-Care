"use client";

import * as React from "react";
import Link from "next/link";
import { PlusIcon, RotateCwIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Can } from "@/components/shared/can";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { notifyWarning } from "@/lib/notify";
import type { CatalogListQuery } from "@/services/api/catalog.api";
import type { BrandItem } from "@/types/admin";
import { useBrands } from "../hooks/use-brands";
import { useDeleteBrand } from "../hooks/use-brand-mutations";
import type { BrandFilterValues } from "../types/brand.types";
import { BrandFilters, EMPTY_BRAND_FILTERS } from "./brand-filters";
import { BrandTable } from "./brand-table";
import { BrandDetailSheet } from "./brand-detail-sheet";

const PAGE_SIZE = 10;

function CreateBrandLink() {
  return (
    <Can permission="brands.create">
      <Link href="/brands/create" className={buttonVariants({ variant: "primary", size: "sm" })}>
        <PlusIcon className="size-3.5" aria-hidden="true" />
        Add brand
      </Link>
    </Can>
  );
}

export function BrandsView() {
  const [filters, setFilters] = React.useState<BrandFilterValues>(EMPTY_BRAND_FILTERS);
  const [page, setPage] = React.useState(1);
  const debouncedSearch = useDebouncedValue(filters.search.trim());
  const [viewing, setViewing] = React.useState<BrandItem | null>(null);
  const [deleting, setDeleting] = React.useState<BrandItem | null>(null);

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
  const deleteMutation = useDeleteBrand();
  const hasFilters = Boolean(debouncedSearch || filters.status);

  function requestDelete(brand: BrandItem) {
    if (brand.productCount > 0) {
      notifyWarning(
        `"${brand.name}" still has ${brand.productCount} ${brand.productCount === 1 ? "product" : "products"}. Move or archive them first.`
      );
      return;
    }
    setDeleting(brand);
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
        title="Brands"
        description="Manage the beauty brands, logos and banners featured in your catalog."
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
            <CreateBrandLink />
          </>
        }
      />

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
          onDelete={requestDelete}
          emptyTitle={hasFilters ? "No matching brands" : "No brands yet"}
          emptyDescription={
            hasFilters ? "Try a different search term or status." : "Add your first brand to start building the catalog."
          }
          emptyAction={hasFilters ? undefined : <CreateBrandLink />}
        />
      )}

      <BrandDetailSheet brand={viewing} onClose={() => setViewing(null)} />

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete brand"
        description={`"${deleting?.name ?? "This brand"}" will be removed from the catalog.`}
        confirmLabel="Delete"
        pending={deleteMutation.isPending}
        onConfirm={handleDelete}
      />
    </div>
  );
}
