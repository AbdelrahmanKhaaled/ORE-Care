"use client";

import { RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";

import { Button, type ButtonProps } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useReorder } from "@/features/orders/hooks/use-orders";
import { reorderSummary } from "@/features/orders/lib/orders";
import { notifyError, notifyInfo, notifySuccess } from "@/lib/notify";

const CART_PATH = "/cart";

/** Puts the order's products back in the cart at today's prices, then opens the cart to check out. */
export function ReorderButton({
  orderId,
  orderNumber,
  className,
  block,
  size,
}: {
  orderId: string;
  orderNumber: string;
  className?: string;
  block?: boolean;
  size?: ButtonProps["size"];
}) {
  const router = useRouter();
  const reorder = useReorder(orderId);

  const start = () => {
    if (reorder.isPending) return;
    reorder.mutate(undefined, {
      onSuccess: (result) => {
        const { title, description } = reorderSummary(result);
        const notify = result.priceChangedCount > 0 || result.items.some((item) => item.status !== "ADDED") ? notifyInfo : notifySuccess;
        notify(title, description);
        router.push(CART_PATH);
      },
      onError: (failure) => notifyError(failure, "We couldn't add this order to your cart. Please try again."),
    });
  };

  return (
    <Button
      variant="outline"
      size={size}
      block={block}
      className={className}
      onClick={start}
      aria-label={`Reorder #${orderNumber}`}
      aria-disabled={reorder.isPending || undefined}
      aria-busy={reorder.isPending || undefined}
    >
      {reorder.isPending ? <Spinner /> : <RotateCcw aria-hidden="true" />}
      {reorder.isPending ? "Adding…" : "Reorder"}
    </Button>
  );
}
