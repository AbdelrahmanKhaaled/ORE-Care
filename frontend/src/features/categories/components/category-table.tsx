"use client";

import type { ReactNode } from "react";
import { CornerDownRightIcon, EyeIcon, FolderTreeIcon } from "lucide-react";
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
import { formatDate } from "@/lib/format";
import type { CategoryItem } from "@/types/admin";

const COLUMN_COUNT = 8;

interface CategoryTableProps {
  categories: CategoryItem[];
  isLoading: boolean;
  isRefreshing?: boolean;
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onView: (category: CategoryItem) => void;
  emptyTitle: string;
  emptyDescription: string;
  emptyAction?: ReactNode;
}

export function CategoryStatusBadge({ isActive }: { isActive: boolean }) {
  return <StatusBadge variant={isActive ? "active" : "archived"}>{isActive ? "Active" : "Inactive"}</StatusBadge>;
}

export function CategoryTable({
  categories,
  isLoading,
  isRefreshing,
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  onView,
  emptyTitle,
  emptyDescription,
  emptyAction,
}: CategoryTableProps) {
  return (
    <DataTableContainer label="Categories" isRefreshing={isRefreshing}>
      <table className="w-full min-w-[960px] text-left text-xs">
        <thead className={tableHeadClass}>
          <tr>
            <th scope="col" className="p-4">Name</th>
            <th scope="col" className="p-4">ERP id · Code</th>
            <th scope="col" className="p-4">Parent category</th>
            <th scope="col" className="p-4 text-right">Sub-categories</th>
            <th scope="col" className="p-4 text-right">Products</th>
            <th scope="col" className="p-4">Status</th>
            <th scope="col" className="p-4">ERP updated</th>
            <th scope="col" className="p-4 text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>

        {isLoading ? (
          <TableSkeletonRows cols={COLUMN_COUNT} rows={6} />
        ) : categories.length === 0 ? (
          <TableStateRow colSpan={COLUMN_COUNT}>
            <TableEmptyState icon={FolderTreeIcon} title={emptyTitle} description={emptyDescription} action={emptyAction} />
          </TableStateRow>
        ) : (
          <tbody className="divide-y divide-border/60">
            {categories.map((category) => (
              <tr key={category.id} className="transition-colors hover:bg-primary/[0.03]">
                <td className="p-4">
                  <button
                    type="button"
                    onClick={() => onView(category)}
                    className="flex max-w-[260px] flex-col rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="truncate font-semibold text-foreground hover:text-primary">{category.name}</span>
                    {category.nameAr && category.nameAr !== category.name ? (
                      <span dir="rtl" className="truncate text-[11px] text-muted-foreground">
                        {category.nameAr}
                      </span>
                    ) : null}
                  </button>
                </td>
                <td className="p-4 font-mono text-[11px] text-foreground">
                  {category.erpExternalId ?? <span className="font-sans text-muted-foreground">Local</span>}
                  <span className="block text-muted-foreground">{category.erpCode ?? "—"}</span>
                </td>
                <td className="p-4">
                  {category.parent ? (
                    <span className="inline-flex items-center gap-1 font-medium text-foreground">
                      <CornerDownRightIcon className="size-3 text-muted-foreground" aria-hidden="true" />
                      {category.parent.name}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">Top level</span>
                  )}
                </td>
                <td className="p-4 text-right tabular-nums text-foreground">{category.childCount}</td>
                <td className="p-4 text-right font-semibold tabular-nums text-foreground">{category.productCount}</td>
                <td className="p-4">
                  <CategoryStatusBadge isActive={category.isActive} />
                </td>
                <td className="whitespace-nowrap p-4 text-muted-foreground">{formatDate(category.erpUpdatedAt)}</td>
                <td className="p-4 text-right">
                  <BrandButton
                    variant="outline"
                    size="iconSm"
                    onClick={() => onView(category)}
                    title={`View ${category.name}`}
                    aria-label={`View ${category.name}`}
                  >
                    <EyeIcon className="size-3.5" aria-hidden="true" />
                  </BrandButton>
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
