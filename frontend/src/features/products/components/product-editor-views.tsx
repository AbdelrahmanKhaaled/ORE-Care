"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeftIcon, Trash2Icon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Can } from "@/components/shared/can";
import { ApiErrorState } from "@/components/ui/errors";
import { SkeletonCard } from "@/components/ui/loading";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { useProductDetail } from "../hooks/use-products";
import { ProductForm } from "./product-form";
import { ArchivedNotice } from "./product-detail-sheet";
import { DeleteProductDialog } from "./delete-product-dialog";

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
  const router = useRouter();
  const { data: product, isPending, error, refetch, isFetching } = useProductDetail(id);
  const [confirming, setConfirming] = React.useState(false);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Catalog · Products"
        title={product ? `Edit ${product.name}` : "Edit product"}
        description="Update product information, variants, images, and targeting."
        actions={
          <>
            {product && !product.deletedAt ? (
              <Can permission="products.delete">
                <BrandButton
                  variant="dangerOutline"
                  size="sm"
                  onClick={() => setConfirming(true)}
                  leftIcon={<Trash2Icon className="size-3.5" />}
                >
                  Delete product
                </BrandButton>
              </Can>
            ) : null}
            <BackLink />
          </>
        }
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

      <DeleteProductDialog
        product={confirming && product ? product : null}
        onClose={() => setConfirming(false)}
        onDeleted={() => router.push("/products")}
      />
    </div>
  );
}
