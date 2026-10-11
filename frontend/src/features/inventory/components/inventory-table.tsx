"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { BoxesIcon, HistoryIcon, SlidersHorizontalIcon } from "lucide-react";
import {
  DataTableContainer,
  TableEmptyState,
  TablePagination,
  TableSkeletonRows,
  TableStateRow,
  tableHeadClass,
} from "@/design-system/components/tables";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { StatusBadge } from "@/design-system/components/badges";
import { Can } from "@/components/shared/can";
import { ProductThumbnail } from "@/features/products/components/product-thumbnail";
import { formatDate, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { InventoryItem } from "@/types/admin";
import { variantLabel } from "../utils/inventory-stock";
import { StockMeter, StockStatusBadge } from "./inventory-badges";

const COLUMN_COUNT = 9;

const QUANTITY_TONE: Record<InventoryItem["stockStatus"], string> = {
  IN_STOCK: "text-foreground",
  LOW_STOCK: "text-amber-700 dark:text-amber-400",
  OUT_OF_STOCK: "text-rose-700 dark:text-rose-400",
};

interface InventoryTableProps {
  items: InventoryItem[];
  isLoading: boolean;
  isRefreshing?: boolean;
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onAdjust: (item: InventoryItem) => void;
  emptyTitle: string;
  emptyDescription: string;
  emptyAction?: ReactNode;
}

export function InventoryTable({
  items,
  isLoading,
  isRefreshing,
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  onAdjust,
  emptyTitle,
  emptyDescription,
  emptyAction,
}: InventoryTableProps) {
  return (
    <DataTableContainer label="Inventory" isRefreshing={isRefreshing}>
      <table className="w-full min-w-[1080px] text-left text-xs">
        <thead className={tableHeadClass}>
          <tr>
            <th scope="col" className="w-14 py-4 ps-4">
              <span className="sr-only">Product image</span>
            </th>
            <th scope="col" className="p-4">Product</th>
            <th scope="col" className="p-4">Variant</th>
            <th scope="col" className="p-4">SKU</th>
            <th scope="col" className="p-4">Current stock</th>
            <th scope="col" className="p-4">Low stock at</th>
            <th scope="col" className="p-4">Status</th>
            <th scope="col" className="p-4">Last updated</th>
            <th scope="col" className="p-4 text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>

        {isLoading ? (
          <TableSkeletonRows cols={COLUMN_COUNT} rows={6} />
        ) : items.length === 0 ? (
          <TableStateRow colSpan={COLUMN_COUNT}>
            <TableEmptyState icon={BoxesIcon} title={emptyTitle} description={emptyDescription} action={emptyAction} />
          </TableStateRow>
        ) : (
          <tbody className="divide-y divide-border/60">
            {items.map((item, index) => (
              <tr
                key={item.variantId}
                className="group transition-colors animate-in fade-in hover:bg-primary/[0.03]"
                style={{ animationDelay: `${Math.min(index, 10) * 25}ms`, animationFillMode: "backwards" }}
              >
                <td className="py-3 ps-4">
                  <ProductThumbnail
                    src={item.product.imageUrl}
                    alt={item.product.name}
                    className="transition-transform duration-200 group-hover:scale-105"
                  />
                </td>

                <td className="max-w-[260px] p-4">
                  <Link
                    href={`/inventory/${item.variantId}`}
                    className="block truncate font-semibold text-foreground underline-offset-2 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {item.product.name}
                  </Link>
                  {!item.isActive || item.product.status !== "ACTIVE" ? (
                    <div className="mt-1 flex gap-1">
                      {!item.isActive ? (
                        <StatusBadge variant="archived" dot={false} className="px-1.5 text-[10px]">
                          Variant inactive
                        </StatusBadge>
                      ) : null}
                      {item.product.status !== "ACTIVE" ? (
                        <StatusBadge variant="draft" dot={false} className="px-1.5 text-[10px] capitalize">
                          {item.product.status.toLowerCase()}
                        </StatusBadge>
                      ) : null}
                    </div>
                  ) : null}
                </td>

                <td className="whitespace-nowrap p-4 text-muted-foreground">{variantLabel(item)}</td>

                <td className="whitespace-nowrap p-4 font-mono text-[11px] font-semibold text-foreground">{item.sku}</td>

                <td className="p-4">
                  <div className="flex w-28 flex-col gap-1.5">
                    <span className={cn("font-mono text-sm font-bold tabular-nums", QUANTITY_TONE[item.stockStatus])}>
                      {item.quantityOnHand.toLocaleString()}
                      <span className="ms-1 font-sans text-[11px] font-normal text-muted-foreground">units</span>
                    </span>
                    <StockMeter
                      quantityOnHand={item.quantityOnHand}
                      lowStockThreshold={item.lowStockThreshold}
                      status={item.stockStatus}
                    />
                  </div>
                </td>

                <td className="whitespace-nowrap p-4 tabular-nums text-muted-foreground">
                  {item.lowStockThreshold.toLocaleString()} units
                </td>

                <td className="p-4">
                  <StockStatusBadge status={item.stockStatus} />
                </td>

                <td className="whitespace-nowrap p-4 text-muted-foreground">
                  {item.updatedAt ? (
                    <time dateTime={item.updatedAt} className="flex flex-col">
                      <span className="text-foreground/85">{formatDate(item.updatedAt)}</span>
                      <span className="text-[11px]">{formatTime(item.updatedAt)}</span>
                    </time>
                  ) : (
                    <span>Never stocked</span>
                  )}
                </td>

                <td className="p-4 text-right">
                  <div className="flex items-center justify-end gap-1.5">
                    <Link
                      href={`/inventory/${item.variantId}`}
                      className={buttonVariants({ variant: "outline", size: "xs" })}
                      aria-label={`View stock history for ${item.sku}`}
                    >
                      <HistoryIcon className="size-3" aria-hidden="true" />
                      History
                    </Link>
                    <Can permission="inventory.update">
                      <BrandButton
                        variant="primary"
                        size="xs"
                        onClick={() => onAdjust(item)}
                        leftIcon={<SlidersHorizontalIcon className="size-3" />}
                        aria-label={`Adjust stock for ${item.sku}`}
                      >
                        Adjust
                      </BrandButton>
                    </Can>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        )}
      </table>

      {!isLoading && totalItems > 0 && (
        <TablePagination
          currentPage={currentPage}
          totalPages={totalPages}
          totalItems={totalItems}
          pageSize={pageSize}
          onPageChange={onPageChange}
        />
      )}
    </DataTableContainer>
  );
}
