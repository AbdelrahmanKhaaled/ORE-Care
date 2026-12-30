"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { EyeIcon, PackageIcon, StarIcon } from "lucide-react";
import {
  DataTableContainer,
  TableEmptyState,
  TablePagination,
  TableSkeletonRows,
  TableStateRow,
  tableHeadClass,
} from "@/design-system/components/tables";
import { buttonVariants } from "@/design-system/components/buttons";
import { formatDate } from "@/lib/format";
import { IntelligenceCell, type ProductSelection } from "@/features/product-intelligence/components/product-list";
import { useIntelligenceLanguage } from "@/features/product-intelligence/language";
import type { ProductSummary } from "@/types/admin";
import type { IntelligenceSummary } from "@/types/product-intelligence";
import { ProductThumbnail } from "./product-thumbnail";
import { AvailabilityBadge, ProductPrice, ProductStatusBadge } from "./product-badges";

const COLUMN_COUNT = 12;

interface ProductTableProps {
  products: ProductSummary[];
  isLoading: boolean;
  isRefreshing?: boolean;
  summaries: { items: IntelligenceSummary[]; isLoading: boolean };
  /** Left out for admins who cannot edit products. */
  selection?: { selected: ProductSelection; onToggle: (products: ProductSummary[], selected: boolean) => void };
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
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
  summaries,
  selection,
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  emptyTitle = "No products yet",
  emptyDescription = "Products appear here after an INBUCO synchronisation.",
  emptyAction,
}: ProductTableProps) {
  const { t } = useIntelligenceLanguage();
  const columns = COLUMN_COUNT + (selection ? 1 : 0);
  const selectable = products.filter((product) => !product.deletedAt);
  return (
    <DataTableContainer label="Products" isRefreshing={isRefreshing}>
      <table className="w-full min-w-[1440px] text-left text-xs">
        <thead className={tableHeadClass}>
          <tr>
            {selection ? (
              <th scope="col" className="w-10 p-4 pe-0">
                <input
                  type="checkbox"
                  aria-label={t.list.selectAll}
                  className="size-4 accent-primary"
                  disabled={selectable.length === 0}
                  checked={selectable.length > 0 && selectable.every((product) => selection.selected.has(product.id))}
                  onChange={(event) => selection.onToggle(selectable, event.target.checked)}
                />
              </th>
            ) : null}
            <th scope="col" className="w-14 p-4">
              <span className="sr-only">Image</span>
            </th>
            <th scope="col" className="p-4">Name</th>
            <th scope="col" className="p-4">SKU · Barcode</th>
            <th scope="col" className="p-4">Brand</th>
            <th scope="col" className="p-4">Category</th>
            <th scope="col" className="p-4">Price</th>
            <th scope="col" className="p-4">Availability</th>
            <th scope="col" className="p-4">Status</th>
            <th scope="col" className="p-4">{t.list.column}</th>
            <th scope="col" className="p-4 text-center">Featured</th>
            <th scope="col" className="p-4">ERP synced</th>
            <th scope="col" className="p-4 text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>

        {isLoading ? (
          <TableSkeletonRows cols={columns} rows={6} leading="media" />
        ) : products.length === 0 ? (
          <TableStateRow colSpan={columns}>
            <TableEmptyState icon={PackageIcon} title={emptyTitle} description={emptyDescription} action={emptyAction} />
          </TableStateRow>
        ) : (
          <tbody className="divide-y divide-border/60">
            {products.map((product) => (
              <tr key={product.id} className="transition-colors hover:bg-primary/[0.03]">
                {selection ? (
                  <td className="p-4 pe-0">
                    <input
                      type="checkbox"
                      aria-label={t.list.select(product.name)}
                      className="size-4 accent-primary"
                      disabled={Boolean(product.deletedAt)}
                      checked={selection.selected.has(product.id)}
                      onChange={(event) => selection.onToggle([product], event.target.checked)}
                    />
                  </td>
                ) : null}
                <td className="p-4">
                  <ProductThumbnail src={product.primaryImage} alt={product.name} />
                </td>
                <td className="p-4">
                  <Link
                    href={`/products/${product.id}`}
                    className="flex max-w-[260px] flex-col rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="truncate font-semibold text-foreground hover:text-primary">{product.name}</span>
                    {product.nameAr && product.nameAr !== product.name ? (
                      <span dir="rtl" className="truncate text-[11px] text-muted-foreground">
                        {product.nameAr}
                      </span>
                    ) : null}
                    <span className="font-mono text-[10px] text-muted-foreground">ERP {product.erpExternalId}</span>
                  </Link>
                </td>
                <td className="p-4 font-mono text-[11px] text-foreground">
                  {product.sku ?? "—"}
                  <span className="block text-muted-foreground">{product.barcode ?? "—"}</span>
                </td>
                <td className="p-4 font-medium text-foreground">
                  {product.brand?.name ?? <span className="text-muted-foreground">No brand</span>}
                </td>
                <td className="p-4 text-foreground">
                  <Overflow items={product.categories.map((c) => c.name)} />
                </td>
                <td className="whitespace-nowrap p-4">
                  <ProductPrice product={product} />
                </td>
                <td className="whitespace-nowrap p-4">
                  <AvailabilityBadge availability={product.availability} />
                  <span className="mt-1 block text-[10px] tabular-nums text-muted-foreground">
                    ERP {product.availability.erpAvailable.toLocaleString()} · reserved{" "}
                    {product.availability.reservedQuantity.toLocaleString()}
                  </span>
                </td>
                <td className="p-4">
                  <ProductStatusBadge status={product.status} isDeleted={Boolean(product.deletedAt)} />
                </td>
                <td className="p-4">
                  <IntelligenceCell summary={summaries.items.find((item) => item.productId === product.id)} isLoading={summaries.isLoading} />
                </td>
                <td className="p-4 text-center">
                  {product.isFeatured ? (
                    <StarIcon className="mx-auto size-4 fill-[#8B5CF6] text-[#8B5CF6]" aria-label="Featured" role="img" />
                  ) : (
                    <span className="text-muted-foreground" aria-label="Not featured">—</span>
                  )}
                </td>
                <td className="whitespace-nowrap p-4 text-muted-foreground">{formatDate(product.erpSyncedAt)}</td>
                <td className="p-4 text-right">
                  <Link
                    href={`/products/${product.id}`}
                    className={buttonVariants({ variant: "outline", size: "iconSm" })}
                    aria-label={`View ${product.name}`}
                    title={`View ${product.name}`}
                  >
                    <EyeIcon className="size-3.5" aria-hidden="true" />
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
