"use client";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useDeleteProduct } from "../hooks/use-products";

/** Deleting is a soft delete: the product leaves the catalog and storefront, past orders keep it. */
export function DeleteProductDialog({
  product,
  onClose,
  onDeleted,
}: {
  product: { id: string; name: string } | null;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const mutation = useDeleteProduct();

  return (
    <ConfirmDialog
      open={Boolean(product)}
      onOpenChange={(open) => !open && !mutation.isPending && onClose()}
      title="Delete product"
      description={`"${product?.name ?? "This product"}" will be removed from the catalog and the storefront, and can't be edited anymore. Orders that include it keep their history.`}
      confirmLabel="Delete product"
      destructive
      pending={mutation.isPending}
      onConfirm={() => {
        if (!product) return;
        mutation.mutate(product.id, {
          onSuccess: () => onDeleted?.(),
          onSettled: onClose,
        });
      }}
    />
  );
}
