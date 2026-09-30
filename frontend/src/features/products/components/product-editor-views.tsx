"use client";

import Link from "next/link";
import { ArrowLeftIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { SkeletonCard } from "@/components/ui/loading";
import { buttonVariants } from "@/design-system/components/buttons";
import { useProductDetail } from "../hooks/use-products";
import { ProductForm } from "./product-form";
import { ArchivedNotice } from "./product-detail-sheet";

function BackLink() {
  return (
    <Link href="/products" className={buttonVariants({ variant: "outline", size: "sm" })}>
      <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
      Back to products
    </Link>
  );
}

export function ProductCreateView() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Catalog · Products"
        title="Create product"
        description="Add the product details, at least one variant, images, and skin targeting."
        actions={<BackLink />}
      />
      <ProductForm mode="create" />
    </div>
  );
}

export function ProductEditView({ id }: { id: string }) {
  const { data: product, isPending, error, refetch, isFetching } = useProductDetail(id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Catalog · Products"
        title={product ? `Edit ${product.name}` : "Edit product"}
        description="Update product information, variants, images, and targeting."
        actions={<BackLink />}
      />
      {isPending ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]" aria-busy="true">
          <div className="flex flex-col gap-6">
            <SkeletonCard className="h-72" />
            <SkeletonCard className="h-64" />
          </div>
          <div className="flex flex-col gap-6">
            <SkeletonCard className="h-56" />
            <SkeletonCard className="h-40" />
          </div>
        </div>
      ) : error ? (
        <ApiErrorState error={error} resource="product" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : product.deletedAt ? (
        <ArchivedNotice deletedAt={product.deletedAt} />
      ) : (
        <ProductForm key={product.updatedAt} mode="edit" product={product} />
      )}
    </div>
  );
}
