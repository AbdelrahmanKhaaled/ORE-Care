"use client";

import { ArrowRight, ShieldCheck } from "lucide-react";
import type { Ref } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { formatCount, formatPrice } from "@/lib/format";
import type { Cart } from "@/types/cart";
import type { OrderPreview } from "@/types/order";

interface ActionButtonProps {
  label: string;
  compactLabel: string;
  busy: boolean;
  disabled?: boolean;
  onClick: () => void;
  size?: "md" | "lg";
  className?: string;
}

/** Stays focusable while busy (inert via the click guard) so keyboard focus is not lost. */
export function CheckoutActionButton({ label, compactLabel, busy, disabled, onClick, size = "lg", className }: ActionButtonProps) {
  return (
    <Button
      size={size}
      onClick={onClick}
      disabled={disabled}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      className={className}
    >
      {busy ? <Spinner /> : null}
      <span className="sm:hidden">{compactLabel}</span>
      <span className="max-sm:hidden">{label}</span>
      {busy ? null : <ArrowRight aria-hidden="true" />}
    </Button>
  );
}

function Row({ term, children, emphasis, testId }: { term: string; children: React.ReactNode; emphasis?: "success"; testId?: string }) {
  return (
    <div className="flex items-center justify-between gap-4" data-testid={testId}>
      <dt className="min-w-0 text-muted wrap-anywhere">{term}</dt>
      <dd className={emphasis === "success" ? "font-semibold text-success tabular-nums" : "font-semibold text-ink tabular-nums"}>
        {children}
      </dd>
    </div>
  );
}

interface CheckoutSummaryProps {
  cart: Cart;
  /** The backend's pricing for the chosen address; absent on the address step or while it loads. */
  preview: OrderPreview | null;
  pricing: boolean;
  action: React.ReactNode;
  actionRef?: Ref<HTMLDivElement>;
  /** The coupon form; shown between the totals and the action. */
  coupon?: React.ReactNode;
}

export function CheckoutSummary({ cart, preview, pricing, action, actionRef, coupon }: CheckoutSummaryProps) {
  return (
    <section
      aria-labelledby="checkout-summary-heading"
      className="flex flex-col gap-5 rounded-panel border border-line bg-surface p-5 shadow-soft sm:p-6"
    >
      <h2 id="checkout-summary-heading" className="text-lg font-bold tracking-tight text-ink">
        Order summary
      </h2>

      {pricing ? (
        <div role="status" aria-label="Calculating totals" className="flex flex-col gap-3">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-6 w-full" />
        </div>
      ) : preview ? (
        <dl className="flex flex-col gap-3 text-sm">
          <Row term={`Subtotal (${formatCount(preview.itemCount, "item")})`}>{formatPrice(preview.subtotalAmount)}</Row>
          {preview.coupon && preview.coupon.discountAmount > 0 ? (
            <Row term={`Coupon (${preview.coupon.code})`} emphasis="success" testId="checkout-coupon-discount">
              −{formatPrice(preview.coupon.discountAmount)}
            </Row>
          ) : null}
          {preview.loyaltyDiscountAmount > 0 ? (
            <Row term="Loyalty discount" emphasis="success">
              −{formatPrice(preview.loyaltyDiscountAmount)}
            </Row>
          ) : null}
          <Row term="Shipping">
            {/* The server's shipping fee for this order (shipping settings, after any free-shipping coupon): final, never re-quoted. */}
            {preview.coupon && preview.coupon.deliveryDiscountAmount > 0 && preview.deliveryFee === 0
              ? `${formatPrice(0)} (free shipping coupon ${preview.coupon.code})`
              : formatPrice(preview.deliveryFee)}
          </Row>
          <div aria-hidden="true" className="border-t border-dashed border-line-strong" />
          <div className="flex items-center justify-between gap-4">
            <dt className="text-base font-bold text-ink">Grand total</dt>
            <dd className="text-xl font-bold text-brand-700 tabular-nums" data-testid="checkout-total">
              {formatPrice(preview.totalAmount)}
            </dd>
          </div>
        </dl>
      ) : (
        <dl className="flex flex-col gap-3 text-sm">
          <Row term={`Subtotal (${formatCount(cart.summary.totalItems, "item")})`}>{formatPrice(cart.summary.totalPrice)}</Row>
          {cart.coupon && cart.summary.couponDiscount > 0 ? (
            <Row term={`Coupon (${cart.coupon.code})`} emphasis="success" testId="checkout-coupon-discount">
              −{formatPrice(cart.summary.couponDiscount)}
            </Row>
          ) : null}
          <div className="flex items-center justify-between gap-4">
            <dt className="text-muted">Shipping</dt>
            <dd className="text-right font-medium text-ink-soft">Calculated for your address</dd>
          </div>
        </dl>
      )}

      {coupon}

      <div ref={actionRef} className="flex flex-col gap-2.5">
        {action}
      </div>

      <p className="flex items-center justify-center gap-2 text-center text-xs text-muted">
        <ShieldCheck aria-hidden="true" className="size-4 shrink-0 text-brand-500" />
        Pay in cash when your order arrives.
      </p>
    </section>
  );
}
