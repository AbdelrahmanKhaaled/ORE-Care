"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { EyeIcon, GemIcon, PencilIcon, Trash2Icon } from "lucide-react";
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
import type { BrandItem } from "@/types/admin";

const COLUMN_COUNT = 6;

interface BrandTableProps {
  brands: BrandItem[];
  isLoading: boolean;
  isRefreshing?: boolean;
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onView: (brand: BrandItem) => void;
  onDelete: (brand: BrandItem) => void;
  emptyTitle: string;
  emptyDescription: string;
  emptyAction?: ReactNode;
}

export function BrandStatusBadge({ isActive }: { isActive: boolean }) {
  return <StatusBadge variant={isActive ? "active" : "draft"}>{isActive ? "Active" : "Inactive"}</StatusBadge>;
}

export function BrandTable({
  brands,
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
}: BrandTableProps) {
  return (
    <DataTableContainer label="Brands" isRefreshing={isRefreshing}>
      <table className="w-full min-w-[760px] text-left text-xs">
        <thead className={tableHeadClass}>
          <tr>
            <th scope="col" className="w-16 p-4">
              <span className="sr-only">Logo</span>
            </th>
            <th scope="col" className="p-4">Name</th>
            <th scope="col" className="p-4">Slug</th>
            <th scope="col" className="p-4 text-right">Products</th>
            <th scope="col" className="p-4">Status</th>
            <th scope="col" className="p-4 text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>

        {isLoading ? (
          <TableSkeletonRows cols={COLUMN_COUNT} rows={6} leading="media" />
        ) : brands.length === 0 ? (
          <TableStateRow colSpan={COLUMN_COUNT}>
            <TableEmptyState icon={GemIcon} title={emptyTitle} description={emptyDescription} action={emptyAction} />
          </TableStateRow>
        ) : (
          <tbody className="divide-y divide-border/60">
            {brands.map((brand) => (
              <tr key={brand.id} className="transition-colors hover:bg-primary/[0.03]">
                <td className="p-4">
                  <ImagePreview src={brand.logoUrl} alt={`${brand.name} logo`} className="size-10 bg-white dark:bg-card" fit="contain" />
                </td>
                <td className="p-4">
                  <button
                    type="button"
                    onClick={() => onView(brand)}
                    className="flex max-w-[280px] flex-col rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="truncate font-semibold text-foreground hover:text-primary">{brand.name}</span>
                    {brand.tagline ? (
                      <span className="truncate text-[11px] italic text-muted-foreground">{brand.tagline}</span>
                    ) : null}
                  </button>
                </td>
                <td className="p-4 font-mono text-[11px] text-muted-foreground">{brand.slug}</td>
                <td className="p-4 text-right font-semibold tabular-nums text-foreground">{brand.productCount}</td>
                <td className="p-4">
                  <BrandStatusBadge isActive={brand.isActive} />
                </td>
                <td className="p-4 text-right">
                  <div className="flex items-center justify-end gap-1.5">
                    <BrandButton variant="outline" size="iconSm" onClick={() => onView(brand)} title={`View ${brand.name}`}>
                      <EyeIcon className="size-3.5" aria-hidden="true" />
                    </BrandButton>
                    <Can permission="brands.update">
                      <Link
                        href={`/brands/${brand.id}`}
                        className={buttonVariants({ variant: "outline", size: "iconSm" })}
                        aria-label={`Edit ${brand.name}`}
                        title={`Edit ${brand.name}`}
                      >
                        <PencilIcon className="size-3.5" aria-hidden="true" />
                      </Link>
                    </Can>
                    <Can permission="brands.delete">
                      <BrandButton
                        variant="dangerOutline"
                        size="iconSm"
                        onClick={() => onDelete(brand)}
                        title={`Delete ${brand.name}`}
                      >
                        <Trash2Icon className="size-3.5" aria-hidden="true" />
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
