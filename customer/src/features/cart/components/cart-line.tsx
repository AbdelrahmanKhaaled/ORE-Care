"use client";

import { Trash2 } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { CatalogImage } from "@/features/catalog/components/catalog-image";
import { productHref } from "@/features/catalog/lib/catalog-routes";
import { useUpdateCartItem } from "@/features/cart/hooks/use-cart";
import {
  canEditQuantity,
  cartItemSize,
  cartMutationProblem,
  maxQuantityForItem,
  unavailableMessage,
} from "@/features/cart/lib/cart";
import { QuantityStepper } from "@/features/product/components/quantity-stepper";
import { MAX_QUANTITY_PER_LINE } from "@/features/product/lib/product-detail";
import { discountPercent, formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import { errorMessage } from "@/types/api-error";
import type { CartItem } from "@/types/cart";

function quantityErrorText(error: unknown): string {
  const problem = cartMutationProblem(error);
  switch (problem.kind) {
    case "stock":
      return problem.available > 0
        ? `Only ${problem.available} available right now. Your cart has been refreshed.`
        : "This product just sold out. Your cart has been refreshed.";
    case "limit":
      return `You can order up to ${MAX_QUANTITY_PER_LINE} of one item.`;
    case "gone":
      return "This item changed or is no longer sold. Your cart has been refreshed.";
    default:
      return errorMessage(error, "We couldn't update the quantity. Please try again.");
  }
}

interface CartLineProps {
  item: CartItem;
  onRemove: (item: CartItem) => void;
  /** The first lines are above the fold. */
  eager?: boolean;
}

/**
 * One cart line. Quantity changes go to the server one at a time: clicks made while a request
 * is running are coalesced into a single follow-up request for the latest value.
 */
export function CartLine({ item, onRemove, eager = false }: CartLineProps) {
  const update = useUpdateCartItem();
  const [target, setTarget] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const inFlight = useRef(false);
  const queued = useRef<number | null>(null);

  const size = cartItemSize(item);
  const label = size ? `${item.product.name}, ${size}` : item.product.name;
  const max = maxQuantityForItem(item);
  const quantity = target ?? item.quantity;
  const editable = canEditQuantity(item);
  const notice = unavailableMessage(item);
  const onSale = discountPercent(item.unitPrice, item.compareAtPrice) !== null;
  const pending = target !== null;

  const send = (next: number) => {
    inFlight.current = true;
    let failed = false;
    update.mutate(
      { itemId: item.id, quantity: next },
      {
        onError: (error) => {
          failed = true;
          queued.current = null;
          setProblem(quantityErrorText(error));
        },
        onSettled: () => {
          inFlight.current = false;
          const latest = queued.current;
          queued.current = null;
          if (!failed && latest !== null && latest !== next) {
            send(latest);
            return;
          }
          setTarget(null);
        },
      },
    );
  };

  const changeQuantity = (next: number) => {
    if (next === quantity) return;
    setProblem(null);
    setTarget(next);
    if (inFlight.current) {
      queued.current = next;
      return;
    }
    send(next);
  };

  return (
    <li>
      <article
        aria-labelledby={`cart-line-${item.id}`}
        className={cn(
          "flex gap-3.5 rounded-panel border bg-surface p-3.5 shadow-soft transition-colors sm:gap-5 sm:p-4",
          item.isAvailable ? "border-line" : "border-warning/40",
        )}
      >
        <Link
          href={productHref(item.product.slug)}
          tabIndex={-1}
          aria-hidden="true"
          className={cn(
            "relative size-24 shrink-0 overflow-hidden rounded-card bg-lavender sm:size-28",
            !item.isAvailable && "opacity-60 grayscale",
          )}
        >
          <CatalogImage src={item.image} alt="" sizes="112px" eager={eager} />
        </Link>

        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <div className="flex items-start gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              {item.brand ? (
                <p className="truncate text-xs font-semibold tracking-wide text-muted uppercase">{item.brand.name}</p>
              ) : null}
              <h3 id={`cart-line-${item.id}`} className="text-[0.9375rem] leading-snug font-bold text-ink sm:text-base">
                <Link
                  href={productHref(item.product.slug)}
                  className="line-clamp-2 rounded-sm hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
                >
                  {item.product.name}
                </Link>
              </h3>
              {size || item.sku ? (
                <p className="flex flex-wrap gap-x-2 text-xs text-muted">
                  {size ? (
                    <span>
                      <span className="sr-only">Size: </span>
                      {size}
                    </span>
                  ) : null}
                  {item.sku ? (
                    <span className="break-all">
                      {size ? (
                        <span aria-hidden="true" className="mr-2">
                          •
                        </span>
                      ) : null}
                      <span className="sr-only">SKU: </span>
                      <span aria-hidden="true">SKU </span>
                      {item.sku}
                    </span>
                  ) : null}
                </p>
              ) : null}
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => onRemove(item)}
              aria-label={`Remove ${label} from cart`}
              className="-mt-1 -mr-1 text-danger hover:bg-danger-soft hover:text-danger"
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </div>

          <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-base font-bold text-brand-700">
              {onSale ? <span className="sr-only">Sale price </span> : null}
              {formatPrice(item.unitPrice)}
              <span className="sr-only"> each</span>
            </span>
            {onSale && item.compareAtPrice ? (
              <span className="text-xs font-medium text-subtle line-through">
                <span className="sr-only">Original price </span>
                {formatPrice(item.compareAtPrice)}
              </span>
            ) : null}
          </p>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <QuantityStepper
              size="sm"
              value={quantity}
              max={max}
              onChange={changeQuantity}
              disabled={!editable}
              busy={pending}
              itemLabel={label}
            />
            <p className="flex items-center gap-2 text-sm text-muted" aria-live="polite">
              {pending ? <Spinner className="size-3.5 text-brand-600" label="Updating quantity" /> : null}
              <span>Subtotal</span>
              <span className={cn("font-bold text-ink tabular-nums", pending && "opacity-50")}>{formatPrice(item.subtotal)}</span>
            </p>
          </div>

          {notice ? (
            <Alert tone="warning" className="p-3 text-xs">
              <span>{notice}</span>
              {item.unavailableReason === "INSUFFICIENT_STOCK" && item.availableQuantity > 0 ? (
                <Button
                  variant="link"
                  onClick={() => changeQuantity(max)}
                  aria-disabled={pending || undefined}
                  className="ml-1 text-xs"
                >
                  Update to {max}
                </Button>
              ) : null}
            </Alert>
          ) : null}

          {problem ? (
            <Alert tone="danger" className="animate-fade-in p-3 text-xs">
              {problem}
            </Alert>
          ) : null}
        </div>
      </article>
    </li>
  );
}
