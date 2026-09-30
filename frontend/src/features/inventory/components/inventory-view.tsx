"use client";

import * as React from "react";
import { AlertCircleIcon, RotateCwIcon } from "lucide-react";
import { useInventory } from "../hooks/use-inventory";
import { InventoryTable } from "./inventory-table";
import { StockAdjustModal } from "./stock-adjust-modal";
import { MovementsDrawer } from "./movements-drawer";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { SearchInput } from "@/design-system/components/inputs";
import { BrandButton } from "@/design-system/components/buttons";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import type { InventoryItem } from "@/types/admin";

const PAGE_SIZE = 10;

export function InventoryView() {
  const [search, setSearch] = React.useState("");
  const [lowStockOnly, setLowStockOnly] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const debouncedSearch = useDebouncedValue(search.trim());

  const [adjustingItem, setAdjustingItem] = React.useState<InventoryItem | null>(null);
  const [movementVariantId, setMovementVariantId] = React.useState<string | null>(null);

  const query = React.useMemo(
    () => ({
      page,
      limit: PAGE_SIZE,
      search: debouncedSearch || undefined,
      lowStock: lowStockOnly || undefined,
    }),
    [page, debouncedSearch, lowStockOnly]
  );

  const { data, isPending, error, refetch, isFetching, isPlaceholderData } = useInventory(query);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Catalog"
        title="Inventory"
        description="Monitor stock levels per variant, restock items, and review movement history."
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

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <SearchInput
          value={search}
          onChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          placeholder="Search by SKU or product name"
          wrapperClassName="w-full md:max-w-md"
        />

        <button
          type="button"
          aria-pressed={lowStockOnly}
          onClick={() => {
            setLowStockOnly((prev) => !prev);
            setPage(1);
          }}
          className={cn(
            "inline-flex items-center gap-2 self-start rounded-lg border px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:self-auto",
            lowStockOnly
              ? "border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
              : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
          )}
        >
          <AlertCircleIcon className="size-3.5 text-amber-600" aria-hidden="true" />
          Low stock only
        </button>
      </div>

      {error && !data ? (
        <ApiErrorState error={error} resource="inventory" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <InventoryTable
          items={data?.items ?? []}
          isLoading={isPending}
          isRefreshing={isPlaceholderData}
          currentPage={data?.pagination?.page ?? 1}
          totalPages={data?.pagination?.totalPages ?? 1}
          totalItems={data?.pagination?.total ?? 0}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          onAdjust={setAdjustingItem}
          onViewMovements={setMovementVariantId}
        />
      )}

      <StockAdjustModal item={adjustingItem} onClose={() => setAdjustingItem(null)} />
      <MovementsDrawer variantId={movementVariantId} onClose={() => setMovementVariantId(null)} />
    </div>
  );
}
