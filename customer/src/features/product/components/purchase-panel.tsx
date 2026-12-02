"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ShoppingCart } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useAddToCart } from "@/features/cart/hooks/use-cart";
import { displayName } from "@/features/catalog/lib/localized-text";
import { QuantityStepper } from "@/features/product/components/quantity-stepper";
import {
  clampQuantity,
  insufficientStock,
  isPurchasable,
  maxQuantityFor,
  sizeLabel,
} from "@/features/product/lib/product-detail";
import { formatCount, formatPrice } from "@/lib/format";
import { notifySuccess } from "@/lib/notify";
import { queryKeys } from "@/lib/query-keys";
import { loginPathFor } from "@/lib/safe-redirect";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth.store";
import { errorMessage, isApiError } from "@/types/api-error";
import type { ProductDetail } from "@/types/catalog";

type Feedback = { tone: "success" | "danger"; text: string } | null;

function StockStatus({ product }: { product: ProductDetail }) {
  let text: string;
  let tone: string;
  if (!isPurchasable(product)) {
    text = "Currently out of stock";
    tone = "bg-danger-soft text-danger";
  } else if (product.stockStatus === "LOW_STOCK") {
    text = `Hurry, only ${product.availableQuantity} left`;
    tone = "bg-warning-soft text-warning";
  } else {
    text = "In stock, ready to ship";
    tone = "bg-success-soft text-success";
  }
  return (
    <p aria-live="polite" className={cn("inline-flex w-fit items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold", tone)}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {text}
    </p>
  );
}

/**
 * Stock, quantity and Add to Cart for one product (INBUCO products have no sizes to choose).
 * Out-of-stock products cannot be added; the quantity never exceeds the sellable stock.
 * Guests are sent to sign in and returned to this page.
 */
export function PurchasePanel({ product }: { product: ProductDetail }) {
  const router = useRouter();
  const pathname = usePathname();
  const client = useQueryClient();
  const status = useAuthStore((state) => state.status);
  const addToCart = useAddToCart();

  const [requestedQuantity, setQuantity] = useState(1);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [ctaVisible, setCtaVisible] = useState(true);
  const ctaRef = useRef<HTMLDivElement>(null);

  const purchasable = isPurchasable(product);
  const max = maxQuantityFor(product);
  // Stock can drop after a refetch; the chosen quantity never exceeds what is left.
  const quantity = clampQuantity(requestedQuantity, max);
  const total = product.price * quantity;
  const size = sizeLabel(product);
  const name = displayName(product);

  useEffect(() => {
    const node = ctaRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setCtaVisible(entry?.isIntersecting ?? true), {
      rootMargin: "0px 0px -80px 0px",
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const refreshStock = () => void client.invalidateQueries({ queryKey: queryKeys.catalog.product(product.slug) });

  const onAdd = () => {
    if (addToCart.isPending || status === "unknown" || !purchasable) return;
    if (status !== "authenticated") {
      router.push(loginPathFor(pathname, window.location.search));
      return;
    }

    setFeedback(null);
    addToCart.mutate(
      { productId: product.id, quantity },
      {
        onSuccess: (cart) => {
          const text = `Added ${quantity} × ${name}. Your cart now has ${formatCount(cart.summary.totalItems, "item")}.`;
          setFeedback({ tone: "success", text });
          notifySuccess("Added to your cart", `${quantity} × ${name}`);
          setQuantity(1);
        },
        onError: (error) => {
          const stock = insufficientStock(error);
          if (stock) {
            refreshStock();
            setFeedback({
              tone: "danger",
              text:
                stock.available > 0
                  ? `Only ${stock.available} of this product are in stock, including any already in your cart.`
                  : "This product has just sold out.",
            });
            return;
          }
          if (isApiError(error) && error.status === 404) {
            refreshStock();
            setFeedback({ tone: "danger", text: "This product is no longer available." });
            return;
          }
          setFeedback({ tone: "danger", text: errorMessage(error, "We couldn't add this to your cart. Please try again.") });
        },
      },
    );
  };

  const ctaLabel = purchasable ? "Add to cart" : "Out of stock";
  const ctaDisabled = !purchasable || status === "unknown";

  const addButton = (props: { className?: string; size?: "md" | "lg" }) => (
    <Button
      size={props.size ?? "lg"}
      onClick={onAdd}
      // Stays focusable while the request runs, so keyboard focus is not lost mid-submit.
      aria-disabled={addToCart.isPending || undefined}
      aria-busy={addToCart.isPending || undefined}
      disabled={ctaDisabled}
      className={props.className}
    >
      {addToCart.isPending ? <Spinner /> : null}
      {addToCart.isPending ? "Adding…" : ctaLabel}
      {addToCart.isPending || ctaDisabled ? null : <ShoppingCart aria-hidden="true" />}
    </Button>
  );

  return (
    <div className="flex flex-col gap-5">
      {size || product.sku ? (
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted">
          {size ? (
            <div className="flex gap-1.5">
              <dt>Size</dt>
              <dd className="font-bold text-ink">{size}</dd>
            </div>
          ) : null}
          {product.sku ? (
            <div className="flex gap-1.5">
              <dt>SKU</dt>
              <dd className="font-semibold text-ink">{product.sku}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}

      <StockStatus product={product} />

      <div ref={ctaRef} className="flex flex-wrap items-start gap-3">
        <QuantityStepper value={quantity} max={max} onChange={setQuantity} disabled={!purchasable} />
        {addButton({ className: "min-w-0 flex-1 basis-48" })}
      </div>

      {feedback ? (
        <Alert tone={feedback.tone} className="animate-fade-in">
          {feedback.text}
        </Alert>
      ) : null}

      {!ctaVisible ? (
        <div className="fixed inset-x-3 bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+4.75rem)] z-30 animate-fade-up md:bottom-4 lg:hidden">
          <div className="mx-auto flex max-w-xl items-center gap-4 rounded-full border border-line bg-surface/95 py-2 pr-2 pl-5 shadow-float backdrop-blur-xl">
            <div className="flex min-w-0 flex-col">
              <span className="text-[0.6875rem] font-semibold text-muted">{purchasable ? "Total" : "Price"}</span>
              <span className="truncate text-lg leading-tight font-bold text-brand-700">
                {formatPrice(purchasable ? total : product.price)}
              </span>
            </div>
            {addButton({ size: "md", className: "ml-auto" })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
