"use client";

import { ArrowRight, Truck } from "lucide-react";
import type { Ref } from "react";

import { Button, ButtonLink } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { CouponForm } from "@/features/cart/components/coupon-form";
import { cartSavings } from "@/features/cart/lib/cart";
import { formatCount, formatPrice } from "@/lib/format";
import type { Cart } from "@/types/cart";

export const CONTINUE_SHOPPING_HREF = "/categories";

interface CheckoutButtonProps {
  ready: boolean;
  busy: boolean;
  onProceed: () => void;
  size?: "md" | "lg";
  className?: string;
  describedBy?: string;
  /** Phones show "Checkout" so the sticky bar's total keeps its room. */
  compact?: boolean;
}

/**
 * Disabled outright when the cart cannot be checked out. While a cart change or the pre-checkout
 * re-validation runs it stays focusable but inert, so keyboard focus is not lost.
 */
export function CheckoutButton({ ready, busy, onProceed, size = "lg", className, describedBy, compact = false }: CheckoutButtonProps) {
  return (
    <Button
      size={size}
      onClick={onProceed}
      disabled={!ready}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      aria-label={compact ? "Proceed to checkout" : undefined}
      aria-describedby={describedBy}
      className={className}
    >
      {busy ? <Spinner /> : null}
      {compact ? (
        <>
          <span className="sm:hidden">Checkout</span>
          <span className="max-sm:hidden">Proceed to checkout</span>
        </>
      ) : (
        "Proceed to checkout"
      )}
      {busy ? null : <ArrowRight aria-hidden="true" />}
    </Button>
  );
}

interface OrderSummaryProps {
  cart: Cart;
  ready: boolean;
  busy: boolean;
  onProceed: () => void;
  blockedReason: string | null;
  checkoutRef?: Ref<HTMLDivElement>;
}

/** Totals come straight from the server's cart summary; delivery is priced at checkout. */
export function OrderSummary({ cart, ready, busy, onProceed, blockedReason, checkoutRef }: OrderSummaryProps) {
  const savings = cartSavings(cart);

  return (
    <section
      aria-labelledby="order-summary-heading"
      className="flex flex-col gap-5 rounded-panel border border-line bg-surface p-5 shadow-soft sm:p-6"
    >
      <h2 id="order-summary-heading" className="text-lg font-bold tracking-tight text-ink">
        Order summary
      </h2>

      <dl className="flex flex-col gap-3 text-sm" aria-busy={busy || undefined}>
        <div className="flex items-center justify-between gap-4">
          <dt className="text-muted">Subtotal ({formatCount(cart.summary.totalItems, "item")})</dt>
          <dd className="font-semibold text-ink tabular-nums">{formatPrice(cart.summary.totalPrice)}</dd>
        </div>
        {savings > 0 ? (
          <div className="flex items-center justify-between gap-4">
            <dt className="text-muted">You save</dt>
            <dd className="font-semibold text-success tabular-nums">{formatPrice(savings)}</dd>
          </div>
        ) : null}
        {cart.summary.couponDiscount > 0 && cart.coupon ? (
          <div className="flex items-center justify-between gap-4" data-testid="cart-coupon-discount">
            <dt className="min-w-0 text-muted wrap-anywhere">Coupon ({cart.coupon.code})</dt>
            <dd className="font-semibold text-success tabular-nums">−{formatPrice(cart.summary.couponDiscount)}</dd>
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-4">
          <dt className="text-muted">Delivery fee</dt>
          <dd className="text-right font-medium text-ink-soft">
            {cart.coupon?.status === "APPLIED" && cart.coupon.freeDelivery ? "Free with coupon" : "Calculated at checkout"}
          </dd>
        </div>
        <div aria-hidden="true" className="border-t border-dashed border-line-strong" />
        <div className="flex items-center justify-between gap-4">
          <dt className="text-base font-bold text-ink">Total</dt>
          <dd className="text-xl font-bold text-brand-700 tabular-nums" data-testid="cart-total">
            {formatPrice(cart.summary.total)}
          </dd>
        </div>
      </dl>
      {savings > 0 ? (
        <p className="-mt-2 text-xs text-muted">Savings are already included in your item prices.</p>
      ) : null}

      <CouponForm cart={cart} busy={busy} />


      <div ref={checkoutRef} className="flex flex-col gap-2.5">
        <CheckoutButton
          ready={ready}
          busy={busy}
          onProceed={onProceed}
          className="w-full"
          describedBy={blockedReason ? "checkout-blocked-reason" : undefined}
        />
        {blockedReason ? (
          <p id="checkout-blocked-reason" className="text-center text-xs font-medium text-warning">
            {blockedReason}
          </p>
        ) : null}
        <ButtonLink href={CONTINUE_SHOPPING_HREF} variant="secondary" size="lg" block>
          Continue shopping
        </ButtonLink>
      </div>

      <p className="flex items-center justify-center gap-2 text-xs text-muted">
        <Truck aria-hidden="true" className="size-4 text-brand-500" />
        Delivery and loyalty points are applied at checkout.
      </p>
    </section>
  );
}
