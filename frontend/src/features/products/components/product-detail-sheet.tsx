"use client";

import Link from "next/link";
import { PencilIcon } from "lucide-react";
import { SlideOver } from "@/design-system/components/modals";
import { buttonVariants } from "@/design-system/components/buttons";
import { StatusBadge } from "@/design-system/components/badges";
import { ApiErrorState } from "@/components/ui/errors";
import { SkeletonList } from "@/components/ui/loading";
import { Can } from "@/components/shared/can";
import { formatDate, formatMoney } from "@/lib/format";
import type { ProductDetail, ProductSummary } from "@/types/admin";
import type { ReactNode } from "react";
import { useProductDetail } from "../hooks/use-products";
import { ProductThumbnail } from "./product-thumbnail";
import { ProductStatusBadge, StockStatusBadge, formatPriceRange } from "./product-badges";

export function ProductDetailSheet({
  product,
  onClose,
}: {
  product: ProductSummary | null;
  onClose: () => void;
}) {
  const isDeleted = Boolean(product?.deletedAt);
  const detailQuery = useProductDetail(product?.id ?? null);

  return (
    <SlideOver
      isOpen={Boolean(product)}
      onClose={onClose}
      title={product?.name ?? "Product"}
      description={product ? `${product.brand.name} · created ${formatDate(product.createdAt)}` : undefined}
      footer={
        product && !isDeleted ? (
          <Can permission="products.update">
            <Link href={`/products/${product.id}`} className={buttonVariants({ variant: "primary", size: "sm" })}>
              <PencilIcon className="size-3.5" aria-hidden="true" />
              Edit product
            </Link>
          </Can>
        ) : undefined
      }
    >
      {!product ? null : detailQuery.isPending ? (
        <SkeletonList rows={6} />
      ) : detailQuery.error ? (
        <ApiErrorState
          error={detailQuery.error}
          resource="product"
          onRetry={() => detailQuery.refetch()}
          isRetrying={detailQuery.isFetching}
          compact
        />
      ) : (
        <DetailBody product={detailQuery.data} />
      )}
    </SlideOver>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

export function ArchivedNotice({ deletedAt }: { deletedAt: string | null }) {
  return (
    <p className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
      Archived {formatDate(deletedAt)}. Archived products are read-only and hidden from the storefront; their order
      history is preserved.
    </p>
  );
}

function DetailBody({ product }: { product: ProductDetail }) {
  const images = [...product.images].sort((a, b) => a.sortOrder - b.sortOrder);
  const isDeleted = Boolean(product.deletedAt);
  const targeting = [
    { label: "Skin types", items: product.skinTypes },
    { label: "Skin concerns", items: product.skinConcerns },
    { label: "Beauty goals", items: product.beautyGoals },
  ];

  return (
    <div className="flex flex-col gap-6 text-xs">
      {isDeleted ? <ArchivedNotice deletedAt={product.deletedAt} /> : null}
      <div className="flex flex-wrap items-center gap-2">
        <ProductStatusBadge status={product.status} isDeleted={isDeleted} />
        <StockStatusBadge totalStock={product.totalStock} />
        {product.isFeatured ? <StatusBadge variant="superAdmin">Featured</StatusBadge> : null}
        <span className="ms-auto font-semibold tabular-nums text-foreground">
          {formatPriceRange(product.minPrice, product.maxPrice)}
        </span>
      </div>

      {images.length > 0 ? (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {images.map((image) => (
            <ProductThumbnail key={image.id} src={image.url} alt={image.altText ?? product.name} className="size-20" />
          ))}
        </div>
      ) : null}

      {product.shortDescription ? <p className="text-sm text-foreground">{product.shortDescription}</p> : null}

      <Section title={`Variants (${product.variants.length})`}>
        <div className="overflow-hidden rounded-lg border border-border">
          <table className="w-full text-left text-[11px]">
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2 font-semibold">SKU</th>
                <th scope="col" className="px-3 py-2 font-semibold">Size</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Price</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Stock</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {product.variants.map((variant) => (
                <tr key={variant.id} className={variant.isActive ? undefined : "opacity-60"}>
                  <td className="px-3 py-2 font-mono text-foreground">
                    {variant.sku}
                    {variant.isActive ? null : <span className="ms-1.5 font-sans text-muted-foreground">(inactive)</span>}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {variant.sizeValue !== null ? `${variant.sizeValue} ${variant.sizeUnit?.toLowerCase() ?? ""}` : "—"}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-foreground">
                    {formatMoney(variant.price)}
                    {variant.compareAtPrice !== null ? (
                      <span className="ms-1 text-muted-foreground line-through">{formatMoney(variant.compareAtPrice)}</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-foreground">{variant.quantityOnHand}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Categories">
        <p className="text-foreground">{product.categories.map((c) => c.name).join(", ") || "—"}</p>
      </Section>

      {targeting.map((group) => (
        <Section key={group.label} title={group.label}>
          {group.items.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {group.items.map((item) => (
                <span key={item.id} className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-primary">
                  {item.name}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-muted-foreground">Not targeted</p>
          )}
        </Section>
      ))}

      <Section title="Record">
        <dl className="grid grid-cols-2 gap-2 text-[11px]">
          <dt className="text-muted-foreground">Slug</dt>
          <dd className="truncate font-mono text-foreground">{product.slug}</dd>
          <dt className="text-muted-foreground">Published</dt>
          <dd className="text-foreground">{formatDate(product.publishedAt)}</dd>
          <dt className="text-muted-foreground">Last updated</dt>
          <dd className="text-foreground">{formatDate(product.updatedAt)}</dd>
        </dl>
      </Section>
    </div>
  );
}
