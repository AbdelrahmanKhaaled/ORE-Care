"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ShoppingCart } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useAddToCart } from "@/features/cart/hooks/use-cart";
import { productHref } from "@/features/catalog/lib/catalog-routes";
import { isPurchasable } from "@/features/product/lib/product-detail";
import { addToCartProblem } from "@/features/wishlist/lib/wishlist";
import { notifyError, notifyInfo, notifySuccess } from "@/lib/notify";
import { queryKeys } from "@/lib/query-keys";
import { loginPathFor } from "@/lib/safe-redirect";
import { getProduct } from "@/services/catalog.service";
import { useAuthStore } from "@/stores/auth.store";
import type { ProductListItem } from "@/types/catalog";

/**
 * One-tap Add to Cart for listing cards. Guests sign in first; products with several sizes open the
 * product page so the size is chosen there.
 */
export function QuickAddButton({ product }: { product: ProductListItem }) {
  const router = useRouter();
  const pathname = usePathname();
  const client = useQueryClient();
  const status = useAuthStore((state) => state.status);
  const addToCart = useAddToCart();
  const [loading, setLoading] = useState(false);
  const busy = loading || addToCart.isPending;

  const onClick = async () => {
    if (busy) return;
    if (status !== "authenticated") {
      router.push(loginPathFor(pathname));
      return;
    }
    if (product.hasMultipleVariants) {
      router.push(productHref(product.slug));
      return;
    }

    setLoading(true);
    try {
      const detail = await client.fetchQuery({
        queryKey: queryKeys.catalog.product(product.slug),
        queryFn: () => getProduct(product.slug),
      });
      const variant = detail.variants.length === 1 ? detail.variants[0] : undefined;
      if (!variant) {
        router.push(productHref(product.slug));
        return;
      }
      if (!isPurchasable(variant)) {
        notifyInfo("Out of stock", `${product.name} is sold out right now.`);
        return;
      }
      await addToCart.mutateAsync({ variantId: variant.id, quantity: 1 });
      notifySuccess("Added to your cart", product.name);
    } catch (error) {
      notifyError(error, addToCartProblem(error).message);
    } finally {
      setLoading(false);
    }
  };

  const label = product.hasMultipleVariants ? "Choose Size" : "Add to Cart";

  return (
    <Button
      size="sm"
      variant="primary"
      block
      onClick={() => void onClick()}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      aria-label={`${busy ? "Adding…" : label}: ${product.name}`}
      className="group h-10 rounded-full px-5 text-xs font-bold sm:text-sm shadow-soft hover:shadow-glow transition-all"
    >
      {busy ? <Spinner className="size-4 text-white" /> : null}
      <span>{busy ? "Adding…" : label}</span>
      {!busy ? (
        <ShoppingCart
          aria-hidden="true"
          className="size-4 shrink-0 transition-transform duration-200 group-hover:scale-110"
        />
      ) : null}
    </Button>
  );
}
