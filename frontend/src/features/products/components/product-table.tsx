"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { EyeIcon, PackageIcon, PencilIcon, StarIcon, Trash2Icon } from "lucide-react";
import {
  DataTableContainer,
  TableEmptyState,
  TablePagination,
  TableSkeletonRows,
  TableStateRow,
  tableHeadClass,
} from "@/design-system/components/tables";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { Can } from "@/components/shared/can";
import { formatDate } from "@/lib/format";
import type { ProductSummary } from "@/types/admin";
import { ProductThumbnail } from "./product-thumbnail";
import { ProductStatusBadge, StockStatusBadge, formatPriceRange } from "./product-badges";

const COLUMN_COUNT = 11;

interface ProductTableProps {
  products: ProductSummary[];
  isLoading: boolean;
  isRefreshing?: boolean;
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onView: (product: ProductSummary) => void;
  onDelete: (product: ProductSummary) => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
}

function Overflow({ items }: { items: string[] }) {
  if (items.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="inline-flex max-w-[160px] items-center gap-1" title={items.join(", ")}>
      <span className="truncate">{items[0]}</span>
      {items.length > 1 ? (
        <span className="shrink-0 rounded-full bg-muted px-1.5 text-[10px] font-semibold text-muted-foreground">
          +{items.length - 1}
        </span>
      ) : null}
    </span>
  );
}

export function ProductTable({
  products,
  isLoading,
  isRefreshing,
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  onView,
  onDelete,
  emptyTitle = "No products yet",
  emptyDescription = "Create your first product to start selling.",
  emptyAction,
}: ProductTableProps) {
  return (
    <DataTableContainer label="Products" isRefreshing={isRefreshing}>
      <table className="w-full min-w-[1180px] text-left text-xs">
        <thead className={tableHeadClass}>
          <tr>
            <th scope="col" className="w-14 p-4">
              <span className="sr-only">Image</span>
            </th>
            <th scope="col" className="p-4">Name</th>
            <th scope="col" className="p-4">SKU</th>
            <th scope="col" className="p-4">Brand</th>
            <th scope="col" className="p-4">Category</th>
            <th scope="col" className="p-4">Price</th>
            <th scope="col" className="p-4">Stock</th>
            <th scope="col" className="p-4">Status</th>
            <th scope="col" className="p-4 text-center">Featured</th>
            <th scope="col" className="p-4">Created</th>
            <th scope="col" className="p-4 text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>

        {isLoading ? (
          <TableSkeletonRows cols={COLUMN_COUNT} rows={6} leading="media" />
        ) : products.length === 0 ? (
          <TableStateRow colSpan={COLUMN_COUNT}>
            <TableEmptyState icon={PackageIcon} title={emptyTitle} description={emptyDescription} action={emptyAction} />
          </TableStateRow>
        ) : (
          <tbody className="divide-y divide-border/60">
            {products.map((product) => {
              const isDeleted = Boolean(product.deletedAt);
              return (
                <tr key={product.id} className="transition-colors hover:bg-primary/[0.03]">
                  <td className="p-4">
                    <ProductThumbnail src={product.primaryImage} alt={product.name} />
                  </td>
                  <td className="p-4">
                    <button
                      type="button"
                      onClick={() => onView(product)}
                      className="flex max-w-[240px] flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                    >
                      <span className="truncate font-semibold text-foreground hover:text-primary">{product.name}</span>
                      <span className="text-[11px] text-muted-foreground">
                        {product.variantCount} {product.variantCount === 1 ? "variant" : "variants"}
                      </span>
                    </button>
                  </td>
                  <td className="p-4 font-mono text-[11px] text-foreground">
                    <Overflow items={product.skus} />
                  </td>
                  <td className="p-4 font-medium text-foreground">{product.brand.name}</td>
                  <td className="p-4 text-foreground">
                    <Overflow items={product.categories.map((c) => c.name)} />
                  </td>
                  <td className="whitespace-nowrap p-4 font-semibold tabular-nums text-foreground">
                    {formatPriceRange(product.minPrice, product.maxPrice)}
                  </td>
                  <td className="whitespace-nowrap p-4">
                    <StockStatusBadge totalStock={product.totalStock} />
                  </td>
                  <td className="p-4">
                    <ProductStatusBadge status={product.status} isDeleted={isDeleted} />
                  </td>
                  <td className="p-4 text-center">
                    {product.isFeatured ? (
                      <StarIcon
                        className="mx-auto size-4 fill-[#8B5CF6] text-[#8B5CF6]"
                        aria-label="Featured"
                        role="img"
                      />
                    ) : (
                      <span className="text-muted-foreground" aria-label="Not featured">—</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap p-4 text-muted-foreground">{formatDate(product.createdAt)}</td>
                  <td className="p-4 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <BrandButton variant="outline" size="iconSm" onClick={() => onView(product)} title={`View ${product.name}`}>
                        <EyeIcon className="size-3.5" aria-hidden="true" />
                      </BrandButton>
                      {isDeleted ? null : (
                        <>
                          <Can permission="products.update">
                            <Link
                              href={`/products/${product.id}`}
                              className={buttonVariants({ variant: "outline", size: "iconSm" })}
                              aria-label={`Edit ${product.name}`}
                              title={`Edit ${product.name}`}
                            >
                              <PencilIcon className="size-3.5" aria-hidden="true" />
                            </Link>
                          </Can>
                          <Can permission="products.delete">
                            <BrandButton
                              variant="dangerOutline"
                              size="iconSm"
                              onClick={() => onDelete(product)}
                              title={`Delete ${product.name}`}
                              aria-label={`Delete ${product.name}`}
                            >
                              <Trash2Icon className="size-3.5" aria-hidden="true" />
                            </BrandButton>
                          </Can>
                        </>
                      )}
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
