"use client";

import { ShoppingCart } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useAddToCart } from "@/features/cart/hooks/use-cart";
import { displayName } from "@/features/catalog/lib/localized-text";
import { isPurchasable } from "@/features/product/lib/product-detail";
import { addToCartProblem } from "@/features/wishlist/lib/wishlist";
import { notifyError, notifySuccess } from "@/lib/notify";
import { loginPathFor } from "@/lib/safe-redirect";
import { useAuthStore } from "@/stores/auth.store";
import type { ProductListItem } from "@/types/catalog";

/**
 * One-tap Add to Cart for listing cards: adds one unit of the product (INBUCO products have no sizes).
 * Guests sign in first; out-of-stock products show a disabled "Out of stock" button.
 */
export function QuickAddButton({ product }: { product: ProductListItem }) {
  const router = useRouter();
  const pathname = usePathname();
  const status = useAuthStore((state) => state.status);
  const addToCart = useAddToCart();
  const [loading, setLoading] = useState(false);
  const busy = loading || addToCart.isPending;
  const purchasable = isPurchasable(product);
  const name = displayName(product);

  const onClick = async () => {
    if (busy || !purchasable) return;
    if (status !== "authenticated") {
      router.push(loginPathFor(pathname));
      return;
    }

    setLoading(true);
    try {
      await addToCart.mutateAsync({ productId: product.id, quantity: 1 });
      notifySuccess("Added to your cart", name);
    } catch (error) {
      notifyError(error, addToCartProblem(error).message);
    } finally {
      setLoading(false);
    }
  };

  const label = purchasable ? "Add to Cart" : "Out of stock";

  return (
    <Button
      size="sm"
      variant="primary"
      block
      onClick={() => void onClick()}
      disabled={!purchasable}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      aria-label={`${busy ? "Adding…" : label}: ${name}`}
      className="group h-10 rounded-full px-5 text-xs font-bold sm:text-sm shadow-soft hover:shadow-glow transition-all"
    >
      {busy ? <Spinner className="size-4 text-white" /> : null}
      <span>{busy ? "Adding…" : label}</span>
      {!busy && purchasable ? (
        <ShoppingCart
          aria-hidden="true"
          className="size-4 shrink-0 transition-transform duration-200 group-hover:scale-110"
        />
      ) : null}
    </Button>
  );
}
