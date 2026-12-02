"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeftIcon, ExternalLinkIcon, RotateCwIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Can } from "@/components/shared/can";
import { ApiErrorState } from "@/components/ui/errors";
import { SkeletonCard } from "@/components/ui/loading";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { ErpSyncIndicator } from "@/features/erp/components/erp-sync-indicator";
import { ManagedByInbucoNotice } from "@/features/erp/components/managed-by-inbuco";
import { ProductThumbnail } from "@/features/products/components/product-thumbnail";
import { useInventoryMovements } from "../hooks/use-inventory";
import { InventoryAccessGate } from "./inventory-access-gate";
import { MovementHistory } from "./movement-history";
import { ProductStockOverview } from "./stock-overview";

const PAGE_SIZE = 15;

function BackLink() {
  return (
    <Link href="/inventory" className={buttonVariants({ variant: "outline", size: "sm" })}>
      <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
      Back to inventory
    </Link>
  );
}

export function InventoryDetailView({ productId }: { productId: string }) {
  return (
    <InventoryAccessGate>
      <ProductInventory productId={productId} />
    </InventoryAccessGate>
  );
}

function ProductInventory({ productId }: { productId: string }) {
  const [page, setPage] = React.useState(1);
  const query = React.useMemo(() => ({ page, limit: PAGE_SIZE }), [page]);
  const { data, isPending, error, refetch, isFetching, isPlaceholderData } = useInventoryMovements(productId, query);
  const product = data?.product;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Catalog · Inventory"
        title={
          product ? (
            <span className="flex min-w-0 items-center gap-3">
              <ProductThumbnail src={product.imageUrl} alt={product.name} className="size-12 rounded-xl" />
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{product.name}</span>
                <span className="font-mono text-xs font-semibold tracking-normal text-muted-foreground">
                  {product.sku ?? "No SKU"}
                  {product.barcode ? ` · ${product.barcode}` : ""}
                </span>
              </span>
            </span>
          ) : (
            "Product stock"
          )
        }
        actions={
          <>
            <ErpSyncIndicator />
            <BackLink />
            {product ? (
              <>
                <Can permission="products.view">
                  <Link href={`/products/${product.productId}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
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
              </>
            ) : null}
          </>
        }
      />

      {isPending ? (
        <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading product stock">
          <SkeletonCard className="h-44" />
          <SkeletonCard className="h-96" />
        </div>
      ) : error && !product ? (
        <ApiErrorState error={error} resource="this product" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : product ? (
        <div className="flex flex-col gap-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
          <ManagedByInbucoNotice>
            ERP quantities are updated only by the INBUCO synchronisation. Reservations are created by orders and
            released when an order is cancelled.
          </ManagedByInbucoNotice>
          <ProductStockOverview item={product} />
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
    </div>
  );
}
