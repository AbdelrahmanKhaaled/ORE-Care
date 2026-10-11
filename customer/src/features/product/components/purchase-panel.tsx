"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ShoppingCart } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useAddToCart } from "@/features/cart/hooks/use-cart";
import { QuantityStepper } from "@/features/product/components/quantity-stepper";
import { VariantSelector } from "@/features/product/components/variant-selector";
import {
  clampQuantity,
  insufficientStock,
  isProductAvailable,
  isPurchasable,
  maxQuantityFor,
  priceSummary,
  variantLabel,
} from "@/features/product/lib/product-detail";
import { formatCount, formatPrice } from "@/lib/format";
import { notifySuccess } from "@/lib/notify";
import { queryKeys } from "@/lib/query-keys";
import { loginPathFor } from "@/lib/safe-redirect";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth.store";
import { errorMessage, isApiError } from "@/types/api-error";
import type { ProductDetail, ProductVariant } from "@/types/catalog";

type Feedback = { tone: "success" | "danger"; text: string } | null;

function StockStatus({ variant, productAvailable }: { variant: ProductVariant | null; productAvailable: boolean }) {
  let text: string;
  let tone: string;
  if (!productAvailable) {
    text = "Currently out of stock";
    tone = "bg-danger-soft text-danger";
  } else if (!variant) {
    text = "Choose a size to see availability";
    tone = "bg-lavender text-brand-700";
  } else if (!isPurchasable(variant)) {
    text = "This size is out of stock";
    tone = "bg-danger-soft text-danger";
  } else if (variant.stockStatus === "LOW_STOCK") {
    text = `Hurry, only ${variant.availableQuantity} left`;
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

interface PurchasePanelProps {
  product: ProductDetail;
  selectedId: string | null;
  onSelectVariant: (variantId: string) => void;
}

/** Size, stock, quantity and Add to Cart. Guests are sent to sign in and returned to this page. */
export function PurchasePanel({ product, selectedId, onSelectVariant }: PurchasePanelProps) {
  const router = useRouter();
  const pathname = usePathname();
  const client = useQueryClient();
  const status = useAuthStore((state) => state.status);
  const addToCart = useAddToCart();

  const [requestedQuantity, setQuantity] = useState(1);
  const [missingSize, setMissingSize] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [ctaVisible, setCtaVisible] = useState(true);
  const ctaRef = useRef<HTMLDivElement>(null);

  const selected = product.variants.find((variant) => variant.id === selectedId) ?? null;
  const productAvailable = isProductAvailable(product);
  const selectedUnavailable = selected !== null && !isPurchasable(selected);
  const max = maxQuantityFor(selected);
  // Stock can drop after a refetch; the chosen quantity never exceeds what is left.
  const quantity = clampQuantity(requestedQuantity, max);
  const summary = priceSummary(product, selected);
  const total = selected ? selected.price * quantity : null;

  useEffect(() => {
    const node = ctaRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setCtaVisible(entry?.isIntersecting ?? true), {
      rootMargin: "0px 0px -80px 0px",
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const selectVariant = (variantId: string) => {
    onSelectVariant(variantId);
    setMissingSize(false);
    setFeedback(null);
  };

  const refreshStock = () => void client.invalidateQueries({ queryKey: queryKeys.catalog.product(product.slug) });

  const onAdd = () => {
    if (addToCart.isPending || status === "unknown") return;
    if (status !== "authenticated") {
      router.push(loginPathFor(pathname, window.location.search));
      return;
    }
    if (!selected) {
      setMissingSize(true);
      return;
    }
    if (!isPurchasable(selected)) return;

    setFeedback(null);
    const label = variantLabel(selected, product.variants.indexOf(selected));
    addToCart.mutate(
      { variantId: selected.id, quantity },
      {
        onSuccess: (cart) => {
          const text = `Added ${quantity} × ${product.name} (${label}). Your cart now has ${formatCount(cart.summary.totalItems, "item")}.`;
          setFeedback({ tone: "success", text });
          notifySuccess("Added to your cart", `${quantity} × ${product.name}`);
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
                  ? `Only ${stock.available} of this size are in stock, including any already in your cart.`
                  : "This size has just sold out.",
            });
            return;
          }
          if (isApiError(error) && error.status === 404) {
            refreshStock();
            setFeedback({ tone: "danger", text: "This size is no longer available." });
            return;
          }
          setFeedback({ tone: "danger", text: errorMessage(error, "We couldn't add this to your cart. Please try again.") });
        },
      },
    );
  };

  const ctaLabel = !productAvailable ? "Out of stock" : selectedUnavailable ? "Size unavailable" : "Add to cart";
  const ctaDisabled = !productAvailable || selectedUnavailable || status === "unknown";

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
      {product.variants.length > 1 ? (
        <VariantSelector variants={product.variants} selectedId={selectedId} onSelect={selectVariant} invalid={missingSize} />
      ) : selected ? (
        <p className="text-sm text-muted">
          Size <span className="font-bold text-ink">{variantLabel(selected)}</span>
        </p>
      ) : null}

      <StockStatus variant={selected} productAvailable={productAvailable} />

      <div ref={ctaRef} className="flex flex-wrap items-start gap-3">
        <QuantityStepper
          value={quantity}
          max={max}
          onChange={setQuantity}
          disabled={!productAvailable || !selected || selectedUnavailable}
        />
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
              <span className="text-[0.6875rem] font-semibold text-muted">{total !== null ? "Total" : summary?.from ? "From" : "Price"}</span>
              <span className="truncate text-lg leading-tight font-bold text-brand-700">
                {formatPrice(total ?? summary?.price ?? 0)}
              </span>
            </div>
            {addButton({ size: "md", className: "ml-auto" })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
