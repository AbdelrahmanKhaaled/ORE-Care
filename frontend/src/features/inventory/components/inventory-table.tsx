"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { BoxesIcon, HistoryIcon } from "lucide-react";
import {
  DataTableContainer,
  TableEmptyState,
  TablePagination,
  TableSkeletonRows,
  TableStateRow,
  tableHeadClass,
} from "@/design-system/components/tables";
import { buttonVariants } from "@/design-system/components/buttons";
import { StatusBadge } from "@/design-system/components/badges";
import { ProductThumbnail } from "@/features/products/components/product-thumbnail";
import { formatDate, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { InventoryItem } from "@/types/admin";
import { StockMeter, StockStatusBadge } from "./inventory-badges";

const COLUMN_COUNT = 10;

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
  emptyTitle,
  emptyDescription,
  emptyAction,
}: InventoryTableProps) {
  return (
    <DataTableContainer label="Inventory" isRefreshing={isRefreshing}>
      <table className="w-full min-w-[1140px] text-left text-xs">
        <thead className={tableHeadClass}>
          <tr>
            <th scope="col" className="w-14 py-4 ps-4">
              <span className="sr-only">Product image</span>
            </th>
            <th scope="col" className="p-4">Product</th>
            <th scope="col" className="p-4">SKU · Barcode</th>
            <th scope="col" className="p-4 text-right" title="Stock reported by INBUCO (sum of branches)">
              ERP available
            </th>
            <th scope="col" className="p-4 text-right" title="Reserved locally by orders INBUCO has not reflected yet">
              Reserved (local)
            </th>
            <th scope="col" className="p-4" title="ERP available minus reserved">
              Sellable
            </th>
            <th scope="col" className="p-4 text-right">Low stock at</th>
            <th scope="col" className="p-4">Status</th>
            <th scope="col" className="p-4">ERP synced</th>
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
                key={item.productId}
                className="group transition-colors animate-in fade-in hover:bg-primary/[0.03]"
                style={{ animationDelay: `${Math.min(index, 10) * 25}ms`, animationFillMode: "backwards" }}
              >
                <td className="py-3 ps-4">
                  <ProductThumbnail
                    src={item.imageUrl}
                    alt={item.name}
                    className="transition-transform duration-200 group-hover:scale-105"
                  />
                </td>

                <td className="max-w-[260px] p-4">
                  <Link
                    href={`/inventory/${item.productId}`}
                    className="block truncate font-semibold text-foreground underline-offset-2 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {item.name}
                  </Link>
                  {item.status !== "ACTIVE" ? (
                    <StatusBadge variant="archived" dot={false} className="mt-1 px-1.5 text-[10px]">
                      Inactive in ERP
                    </StatusBadge>
                  ) : null}
                </td>

                <td className="whitespace-nowrap p-4 font-mono text-[11px] text-foreground">
                  <span className="font-semibold">{item.sku ?? "—"}</span>
                  <span className="block text-muted-foreground">{item.barcode ?? "—"}</span>
                </td>

                <td className="p-4 text-right font-mono tabular-nums text-foreground">{item.erpAvailable.toLocaleString()}</td>
                <td className="p-4 text-right font-mono tabular-nums text-muted-foreground">
                  {item.reservedQuantity.toLocaleString()}
                </td>

                <td className="p-4">
                  <div className="flex w-28 flex-col gap-1.5">
                    <span className={cn("font-mono text-sm font-bold tabular-nums", QUANTITY_TONE[item.stockStatus])}>
                      {item.sellable.toLocaleString()}
                      <span className="ms-1 font-sans text-[11px] font-normal text-muted-foreground">units</span>
                    </span>
                    <StockMeter quantity={item.sellable} lowStockThreshold={item.lowStockThreshold} status={item.stockStatus} />
                  </div>
                </td>

                <td className="whitespace-nowrap p-4 text-right tabular-nums text-muted-foreground">
                  {item.lowStockThreshold.toLocaleString()}
                </td>

                <td className="p-4">
                  <StockStatusBadge status={item.stockStatus} />
                </td>

                <td className="whitespace-nowrap p-4 text-muted-foreground">
                  {item.erpSyncedAt ? (
                    <time dateTime={item.erpSyncedAt} className="flex flex-col">
                      <span className="text-foreground/85">{formatDate(item.erpSyncedAt)}</span>
                      <span className="text-[11px]">{formatTime(item.erpSyncedAt)}</span>
                    </time>
                  ) : (
                    <span>Never synced</span>
                  )}
                </td>

                <td className="p-4 text-right">
                  <Link
                    href={`/inventory/${item.productId}`}
                    className={buttonVariants({ variant: "outline", size: "xs" })}
                    aria-label={`View stock details for ${item.sku ?? item.name}`}
                  >
                    <HistoryIcon className="size-3" aria-hidden="true" />
                    Details
                  </Link>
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
