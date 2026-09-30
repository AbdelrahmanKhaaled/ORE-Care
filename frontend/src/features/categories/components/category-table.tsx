"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { CornerDownRightIcon, EyeIcon, FolderTreeIcon, PencilIcon, Trash2Icon } from "lucide-react";
import {
  DataTableContainer,
  TableEmptyState,
  TablePagination,
  TableSkeletonRows,
  TableStateRow,
  tableHeadClass,
} from "@/design-system/components/tables";
import { StatusBadge } from "@/design-system/components/badges";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { Can } from "@/components/shared/can";
import { ImagePreview } from "@/components/shared/image-url-field";
import type { CategoryItem } from "@/types/admin";

const COLUMN_COUNT = 7;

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
  onDelete: (category: CategoryItem) => void;
  emptyTitle: string;
  emptyDescription: string;
  emptyAction?: ReactNode;
}

export function CategoryStatusBadge({ isActive }: { isActive: boolean }) {
  return <StatusBadge variant={isActive ? "active" : "draft"}>{isActive ? "Active" : "Hidden"}</StatusBadge>;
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
  onDelete,
  emptyTitle,
  emptyDescription,
  emptyAction,
}: CategoryTableProps) {
  return (
    <DataTableContainer label="Categories" isRefreshing={isRefreshing}>
      <table className="w-full min-w-[860px] text-left text-xs">
        <thead className={tableHeadClass}>
          <tr>
            <th scope="col" className="w-16 p-4">
              <span className="sr-only">Image</span>
            </th>
            <th scope="col" className="p-4">Name</th>
            <th scope="col" className="p-4">Slug</th>
            <th scope="col" className="p-4">Parent category</th>
            <th scope="col" className="p-4 text-right">Products</th>
            <th scope="col" className="p-4">Status</th>
            <th scope="col" className="p-4 text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>

        {isLoading ? (
          <TableSkeletonRows cols={COLUMN_COUNT} rows={6} leading="media" />
        ) : categories.length === 0 ? (
          <TableStateRow colSpan={COLUMN_COUNT}>
            <TableEmptyState icon={FolderTreeIcon} title={emptyTitle} description={emptyDescription} action={emptyAction} />
          </TableStateRow>
        ) : (
          <tbody className="divide-y divide-border/60">
            {categories.map((category) => {
              const hasChildren = category.childCount > 0;
              return (
                <tr key={category.id} className="transition-colors hover:bg-primary/[0.03]">
                  <td className="p-4">
                    <ImagePreview src={category.imageUrl} alt={category.name} className="size-10" />
                  </td>
                  <td className="p-4">
                    <button
                      type="button"
                      onClick={() => onView(category)}
                      className="flex max-w-[260px] flex-col rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="truncate font-semibold text-foreground hover:text-primary">{category.name}</span>
                      <span className="text-[11px] text-muted-foreground">
                        {hasChildren
                          ? `${category.childCount} sub-${category.childCount === 1 ? "category" : "categories"}`
                          : category.description
                            ? <span className="line-clamp-1">{category.description}</span>
                            : "No sub-categories"}
                      </span>
                    </button>
                  </td>
                  <td className="p-4 font-mono text-[11px] text-muted-foreground">{category.slug}</td>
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
                  <td className="p-4 text-right font-semibold tabular-nums text-foreground">{category.productCount}</td>
                  <td className="p-4">
                    <CategoryStatusBadge isActive={category.isActive} />
                  </td>
                  <td className="p-4 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <BrandButton variant="outline" size="iconSm" onClick={() => onView(category)} title={`View ${category.name}`}>
                        <EyeIcon className="size-3.5" aria-hidden="true" />
                      </BrandButton>
                      <Can permission="categories.update">
                        <Link
                          href={`/categories/${category.id}`}
                          className={buttonVariants({ variant: "outline", size: "iconSm" })}
                          aria-label={`Edit ${category.name}`}
                          title={`Edit ${category.name}`}
                        >
                          <PencilIcon className="size-3.5" aria-hidden="true" />
                        </Link>
                      </Can>
                      <Can permission="categories.delete">
                        <BrandButton
                          variant="dangerOutline"
                          size="iconSm"
                          onClick={() => onDelete(category)}
                          title={`Delete ${category.name}`}
                        >
                          <Trash2Icon className="size-3.5" aria-hidden="true" />
                        </BrandButton>
                      </Can>
                    </div>
                  </td>
                </tr>
              );
            })}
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
