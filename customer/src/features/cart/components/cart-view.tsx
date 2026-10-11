"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ShoppingCart, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { CartLine } from "@/features/cart/components/cart-line";
import { CheckoutButton, CONTINUE_SHOPPING_HREF, OrderSummary } from "@/features/cart/components/order-summary";
import {
  fetchFreshCart,
  useCart,
  useCartMutating,
  useClearCart,
  useRemoveCartItem,
} from "@/features/cart/hooks/use-cart";
import { CHECKOUT_PATH, cartItemSize, hasInvalidCoupon, invalidItems, isCheckoutReady } from "@/features/cart/lib/cart";
import { formatCount, formatPrice } from "@/lib/format";
import { notifyError } from "@/lib/notify";
import { errorMessage } from "@/types/api-error";
import type { Cart, CartItem } from "@/types/cart";

/**
 * The signed-in customer's cart. Remove and clear live here rather than on the lines: both are
 * optimistic, so the line (or the whole list) unmounts before the server answers.
 */
export function CartView() {
  const cart = useCart();
  const removeItem = useRemoveCartItem();
  const clear = useClearCart();
  const [announcement, setAnnouncement] = useState("");

  const onRemove = (item: CartItem) => {
    const name = `${item.product.name} (${cartItemSize(item)})`;
    setAnnouncement(`Removing ${name}…`);
    removeItem.mutate(item.id, {
      onSuccess: () => setAnnouncement(`${name} was removed from your cart.`),
      onError: (error) => {
        const message = errorMessage(error, `We couldn't remove ${name}. Please try again.`);
        setAnnouncement(message);
        notifyError(error, `We couldn't remove ${name}. Please try again.`);
      },
    });
    document.getElementById("cart-heading")?.focus();
  };

  const onClear = (onDone: () => void) => {
    if (clear.isPending) return;
    setAnnouncement("Clearing your cart…");
    clear.mutate(undefined, {
      onSuccess: () => setAnnouncement("Your cart is now empty."),
      onError: (error) => {
        setAnnouncement(errorMessage(error, "We couldn't clear your cart. Please try again."));
        notifyError(error, "We couldn't clear your cart. Please try again.");
      },
      onSettled: onDone,
    });
  };

  let content: ReactNode;
  if (cart.data) {
    content =
      cart.data.items.length === 0 ? (
        <CartEmpty />
      ) : (
        <CartContent cart={cart.data} onRemove={onRemove} onClear={onClear} clearing={clear.isPending} />
      );
  } else if (cart.isError) {
    content = (
      <div className="container-page py-12">
        <ErrorState
          title="Your cart didn't load"
          description="We couldn't load your cart right now. Please try again."
          onRetry={() => void cart.refetch()}
          retrying={cart.isFetching}
        />
      </div>
    );
  } else {
    content = <CartSkeleton />;
  }

  return (
    <>
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {content}
    </>
  );
}

interface CartContentProps {
  cart: Cart;
  onRemove: (item: CartItem) => void;
  onClear: (onDone: () => void) => void;
  clearing: boolean;
}

function CartContent({ cart, onRemove, onClear, clearing }: CartContentProps) {
  const router = useRouter();
  const client = useQueryClient();
  const mutating = useCartMutating();
  const [checking, setChecking] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [summaryVisible, setSummaryVisible] = useState(true);
  const checkoutRef = useRef<HTMLDivElement>(null);

  const couponBlocked = hasInvalidCoupon(cart);
  const ready = isCheckoutReady(cart) && !couponBlocked;
  const busy = mutating || checking;
  const blocked = invalidItems(cart).length;
  const blockedReason = ready
    ? null
    : blocked > 0
      ? `${formatCount(blocked, "item needs", "items need")} your attention before checkout.`
      : couponBlocked
        ? "Remove the coupon that no longer applies to continue."
        : null;

  useEffect(() => {
    const node = checkoutRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setSummaryVisible(entry?.isIntersecting ?? true), {
      rootMargin: "0px 0px -80px 0px",
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  /** The cart may have changed in another tab or since stock last moved: re-check it on the server first. */
  const proceed = async () => {
    if (busy || !ready) return;
    setChecking(true);
    setCheckoutError(null);
    try {
      const fresh = await fetchFreshCart(client);
      if (isCheckoutReady(fresh) && !hasInvalidCoupon(fresh)) {
        router.push(CHECKOUT_PATH);
        return;
      }
      setCheckoutError(
        fresh.items.length === 0
          ? "Your cart is empty now."
          : isCheckoutReady(fresh)
            ? "Your coupon no longer applies. Remove it to continue to checkout."
            : "Some items changed since you opened your cart. Review the highlighted items before checkout.",
      );
    } catch (error) {
      setCheckoutError(errorMessage(error, "We couldn't check your cart. Please try again."));
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="container-page flex flex-col gap-6 pt-6 pb-44 sm:gap-8 sm:pt-10 md:pb-32 lg:pb-20">
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="flex flex-col gap-1">
          <h1 id="cart-heading" tabIndex={-1} className="text-2xl font-bold tracking-tight text-ink outline-none sm:text-3xl">
            My cart
          </h1>
          <p className="text-sm text-muted">
            {formatCount(cart.summary.totalItems, "item")} in your bag
          </p>
        </div>
        <ClearCartControl itemCount={cart.items.length} onClear={onClear} clearing={clearing} />
      </header>

      {blocked > 0 ? (
        <Alert tone="warning" title="Some items need your attention">
          Stock or availability changed for {formatCount(blocked, "item")}. Update or remove{" "}
          {blocked === 1 ? "it" : "them"} to continue to checkout.
        </Alert>
      ) : null}
      {checkoutError ? (
        <Alert tone="danger" className="animate-fade-in">
          {checkoutError}
        </Alert>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-12 lg:gap-8">
        <section aria-labelledby="cart-items-heading" className="lg:col-span-7 xl:col-span-8">
          <h2 id="cart-items-heading" className="sr-only">
            Items in your cart
          </h2>
          <ul className="flex flex-col gap-3.5 sm:gap-4">
            {cart.items.map((item, index) => (
              <CartLine key={item.id} item={item} onRemove={onRemove} eager={index < 2} />
            ))}
          </ul>
        </section>
        <div className="min-w-0 lg:sticky lg:top-28 lg:col-span-5 xl:col-span-4">
          <OrderSummary
            cart={cart}
            ready={ready}
            busy={busy}
            onProceed={() => void proceed()}
            blockedReason={blockedReason}
            checkoutRef={checkoutRef}
          />
        </div>
      </div>

      {!summaryVisible ? (
        <div className="fixed inset-x-3 bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+4.75rem)] z-30 animate-fade-up md:bottom-4 lg:hidden">
          <div className="mx-auto flex max-w-xl items-center gap-4 rounded-full border border-line bg-surface/95 py-2 pr-2 pl-5 shadow-float backdrop-blur-xl">
            <div className="flex min-w-0 flex-col">
              <span className="text-[0.6875rem] font-semibold text-muted">Total</span>
              <span className="truncate text-lg leading-tight font-bold text-brand-700">
                {formatPrice(cart.summary.total)}
              </span>
            </div>
            <CheckoutButton
              ready={ready}
              busy={busy}
              onProceed={() => void proceed()}
              size="md"
              compact
              className="ml-auto px-5"
              describedBy={blockedReason ? "checkout-blocked-reason" : undefined}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

interface ClearCartControlProps {
  itemCount: number;
  onClear: (onDone: () => void) => void;
  clearing: boolean;
}

/** Clearing is irreversible, so it asks first; focus moves into the question and back out after. */
function ClearCartControl({ itemCount, onClear, clearing }: ClearCartControlProps) {
  const [confirming, setConfirming] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (confirming) cancelRef.current?.focus();
  }, [confirming]);

  const close = () => {
    setConfirming(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  if (!confirming) {
    return (
      <Button ref={triggerRef} variant="ghost" size="sm" onClick={() => setConfirming(true)} className="text-danger hover:bg-danger-soft hover:text-danger">
        <Trash2 aria-hidden="true" />
        Clear cart
      </Button>
    );
  }

  return (
    <div
      role="group"
      aria-labelledby="clear-cart-question"
      onKeyDown={(event) => {
        if (event.key === "Escape") close();
      }}
      className="flex w-full animate-fade-in flex-wrap items-center gap-3 rounded-card border border-danger/20 bg-danger-soft px-4 py-3 sm:w-auto"
    >
      <p id="clear-cart-question" className="text-sm font-semibold text-[#7f1d1d]">
        Remove all {formatCount(itemCount, "item")} from your cart?
      </p>
      <div className="ml-auto flex gap-2">
        <Button ref={cancelRef} variant="light" size="sm" onClick={close}>
          Keep items
        </Button>
        <Button
          size="sm"
          variant="danger"
          onClick={() => onClear(() => setConfirming(false))}
          aria-disabled={clearing || undefined}
          aria-busy={clearing || undefined}
          className="bg-danger text-white hover:brightness-110"
        >
          Clear cart
        </Button>
      </div>
    </div>
  );
}

function CartEmpty() {
  return (
    <div className="container-page py-10 sm:py-16">
      <h1 id="cart-heading" tabIndex={-1} className="sr-only">
        My cart
      </h1>
      <EmptyState
        icon={ShoppingCart}
        title="Your cart is waiting for beauty picks"
        description="Browse our curated collection and find your perfect routine."
        action={
          <ButtonLink href={CONTINUE_SHOPPING_HREF} size="lg">
            Explore products
          </ButtonLink>
        }
      />
    </div>
  );
}

export function CartSkeleton() {
  return (
    <div role="status" aria-label="Loading your cart" className="container-page flex flex-col gap-6 pt-6 pb-44 sm:gap-8 sm:pt-10 lg:pb-20">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-28" />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-12 lg:gap-8">
        <div className="flex flex-col gap-3.5 sm:gap-4 lg:col-span-7 xl:col-span-8">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="flex gap-3.5 rounded-panel border border-line bg-surface p-3.5 sm:gap-5 sm:p-4">
              <Skeleton className="size-24 shrink-0 rounded-card sm:size-28" />
              <div className="flex flex-1 flex-col gap-2.5">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-5 w-3/4" />
                <Skeleton className="h-3 w-1/2" />
                <Skeleton className="h-5 w-24" />
                <Skeleton className="h-10 w-28 rounded-full" />
              </div>
            </div>
          ))}
        </div>
        <Skeleton className="h-96 rounded-panel lg:col-span-5 xl:col-span-4" />
      </div>
    </div>
  );
}
