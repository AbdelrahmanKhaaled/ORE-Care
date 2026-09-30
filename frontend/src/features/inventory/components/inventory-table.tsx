"use client";

import { BoxesIcon, HistoryIcon, SlidersHorizontalIcon } from "lucide-react";
import {
  DataTableContainer,
  TableEmptyState,
  TablePagination,
  TableSkeletonRows,
  TableStateRow,
  tableHeadClass,
} from "@/design-system/components/tables";
import { StatusBadge } from "@/design-system/components/badges";
import { BrandButton } from "@/design-system/components/buttons";
import type { InventoryItem } from "@/types/admin";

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
  onViewMovements: (variantId: string) => void;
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
  onViewMovements,
}: InventoryTableProps) {
  return (
    <DataTableContainer label="Inventory" isRefreshing={isRefreshing}>
      <table className="w-full min-w-[860px] text-left text-xs">
        <thead className={tableHeadClass}>
          <tr>
            <th scope="col" className="p-4">SKU</th>
            <th scope="col" className="p-4">Product</th>
            <th scope="col" className="p-4">Size</th>
            <th scope="col" className="p-4">On hand</th>
            <th scope="col" className="p-4">Alert level</th>
            <th scope="col" className="p-4">Status</th>
            <th scope="col" className="p-4 text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>

        {isLoading ? (
          <TableSkeletonRows cols={7} rows={6} />
        ) : items.length === 0 ? (
          <TableStateRow colSpan={7}>
            <TableEmptyState
              icon={BoxesIcon}
              title="No inventory records found"
              description="No variants match your search or stock filter."
            />
          </TableStateRow>
        ) : (
          <tbody className="divide-y divide-border/60">
            {items.map((item) => (
              <tr key={item.variantId} className="transition-colors hover:bg-primary/[0.03]">
                <td className="p-4 font-mono font-bold text-foreground">{item.sku}</td>

                <td className="max-w-[260px] truncate p-4 font-semibold text-foreground">{item.product.name}</td>

                <td className="p-4 text-muted-foreground">
                  {item.sizeValue ? `${item.sizeValue} ${item.sizeUnit ?? ""}` : "Standard"}
                </td>

                <td className="p-4">
                  <span
                    className={`font-mono text-sm font-bold tabular-nums ${
                      item.quantityOnHand === 0
                        ? "text-rose-700 dark:text-rose-400"
                        : item.isLowStock
                          ? "text-amber-700 dark:text-amber-400"
                          : "text-foreground"
                    }`}
                  >
                    {item.quantityOnHand}
                  </span>
                  <span className="ms-1 text-muted-foreground">units</span>
                </td>

                <td className="p-4 text-muted-foreground">≤ {item.lowStockThreshold} units</td>

                <td className="p-4">
                  {item.quantityOnHand === 0 ? (
                    <StatusBadge variant="outOfStock">Out of stock</StatusBadge>
                  ) : item.isLowStock ? (
                    <StatusBadge variant="lowStock">Low stock</StatusBadge>
                  ) : (
                    <StatusBadge variant="inStock">In stock</StatusBadge>
                  )}
                </td>

                <td className="p-4 text-right">
                  <div className="flex items-center justify-end gap-1.5">
                    <BrandButton
                      variant="primary"
                      size="xs"
                      onClick={() => onAdjust(item)}
                      leftIcon={<SlidersHorizontalIcon className="size-3" />}
                      aria-label={`Adjust stock for ${item.sku}`}
                    >
                      Adjust
                    </BrandButton>
                    <BrandButton
                      variant="outline"
                      size="xs"
                      onClick={() => onViewMovements(item.variantId)}
                      leftIcon={<HistoryIcon className="size-3" />}
                      aria-label={`View stock history for ${item.sku}`}
                    >
                      History
                    </BrandButton>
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
