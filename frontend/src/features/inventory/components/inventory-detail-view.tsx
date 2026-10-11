"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeftIcon, ExternalLinkIcon, RotateCwIcon, SlidersHorizontalIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Can } from "@/components/shared/can";
import { ApiErrorState } from "@/components/ui/errors";
import { SkeletonCard } from "@/components/ui/loading";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { ProductThumbnail } from "@/features/products/components/product-thumbnail";
import { useInventoryMovements } from "../hooks/use-inventory";
import { variantLabel } from "../utils/inventory-stock";
import { InventoryAccessGate } from "./inventory-access-gate";
import { MovementHistory } from "./movement-history";
import { StockAdjustDialog } from "./stock-adjust-dialog";
import { VariantStockOverview } from "./stock-overview";

const PAGE_SIZE = 15;

function BackLink() {
  return (
    <Link href="/inventory" className={buttonVariants({ variant: "outline", size: "sm" })}>
      <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
      Back to inventory
    </Link>
  );
}

export function InventoryDetailView({ variantId }: { variantId: string }) {
  return (
    <InventoryAccessGate>
      <VariantInventory variantId={variantId} />
    </InventoryAccessGate>
  );
}

function VariantInventory({ variantId }: { variantId: string }) {
  const [page, setPage] = React.useState(1);
  const [isAdjusting, setIsAdjusting] = React.useState(false);
  const query = React.useMemo(() => ({ page, limit: PAGE_SIZE }), [page]);
  const { data, isPending, error, refetch, isFetching, isPlaceholderData } = useInventoryMovements(variantId, query);
  const variant = data?.variant;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Catalog · Inventory"
        title={
          variant ? (
            <span className="flex min-w-0 items-center gap-3">
              <ProductThumbnail src={variant.product.imageUrl} alt={variant.product.name} className="size-12 rounded-xl" />
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{variant.product.name}</span>
                <span className="font-mono text-xs font-semibold tracking-normal text-muted-foreground">
                  {variant.sku} · {variantLabel(variant)}
                </span>
              </span>
            </span>
          ) : (
            "Variant stock"
          )
        }
        actions={
          <>
            <BackLink />
            {variant ? (
              <>
                <Can permission="products.update">
                  <Link
                    href={`/products/${variant.product.id}`}
                    className={buttonVariants({ variant: "ghost", size: "sm" })}
                  >
                    <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
                    Product
                  </Link>
                </Can>
                <BrandButton
                  variant="outline"
                  size="sm"
                  onClick={() => refetch()}
                  isLoading={isFetching && !isPending}
                  leftIcon={<RotateCwIcon className="size-3.5" />}
                >
                  Refresh
                </BrandButton>
                <Can permission="inventory.update">
                  <BrandButton
                    variant="primary"
                    size="sm"
                    onClick={() => setIsAdjusting(true)}
                    leftIcon={<SlidersHorizontalIcon className="size-3.5" />}
                  >
                    Adjust stock
                  </BrandButton>
                </Can>
              </>
            ) : null}
          </>
        }
      />

      {isPending ? (
        <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading variant stock">
          <SkeletonCard className="h-44" />
          <SkeletonCard className="h-96" />
        </div>
      ) : error && !variant ? (
        <ApiErrorState error={error} resource="this variant" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : variant ? (
        <div className="flex flex-col gap-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
          <VariantStockOverview item={variant} />
          <MovementHistory
            movements={data.items}
            isLoading={false}
            isRefreshing={isPlaceholderData}
            error={error}
            onRetry={() => refetch()}
            isRetrying={isFetching}
            currentPage={data.pagination.page}
            totalPages={data.pagination.totalPages}
            totalItems={data.pagination.total}
            pageSize={PAGE_SIZE}
            onPageChange={setPage}
          />
        </div>
      ) : null}

      <StockAdjustDialog item={isAdjusting && variant ? variant : null} onClose={() => setIsAdjusting(false)} />
    </div>
  );
}
