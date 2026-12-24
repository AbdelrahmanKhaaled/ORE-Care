"use client";

import { Check, ChevronDown, PackageSearch, Sparkles } from "lucide-react";
import { useState } from "react";

import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { CONTINUE_SHOPPING_HREF } from "@/features/cart/components/order-summary";
import { useOrder } from "@/features/checkout/hooks/use-checkout";
import { PAYMENT_METHOD_LABELS, addressLine, orderAddressRegion } from "@/features/checkout/lib/checkout";
import { formatPoints } from "@/features/loyalty/lib/loyalty";
import { orderPath, pickupAddress } from "@/features/orders/lib/orders";
import { formatCount, formatPrice } from "@/lib/format";
import { formatPhoneForDisplay } from "@/lib/phone";
import { isApiError } from "@/types/api-error";
import type { OrderDetail, OrderStatus } from "@/types/order";

const STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING: "Awaiting confirmation",
  CONFIRMED: "Confirmed",
  PREPARING: "Being prepared",
  READY_FOR_PICKUP: "Ready for pickup",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  PICKED_UP: "Picked up",
  CANCELLED: "Cancelled",
};

export function OrderSuccessView({ orderId }: { orderId: string }) {
  const order = useOrder(orderId);

  if (order.data) return <OrderSuccess order={order.data} />;

  if (order.isError) {
    if (isApiError(order.error) && order.error.status === 404) {
      return (
        <div className="container-page py-10 sm:py-16">
          <h1 className="sr-only">Order not found</h1>
          <EmptyState
            icon={PackageSearch}
            title="We couldn't find this order"
            description="It may belong to another account, or the link may be incomplete."
            action={
              <ButtonLink href={CONTINUE_SHOPPING_HREF} size="lg">
                Continue shopping
              </ButtonLink>
            }
          />
        </div>
      );
    }
    return (
      <div className="container-page py-12">
        <ErrorState
          title="Your order details didn't load"
          description="Your order may still have been placed. Please try loading it again."
          onRetry={() => void order.refetch()}
          retrying={order.isFetching}
        />
      </div>
    );
  }

  return <OrderSuccessSkeleton />;
}

export function OrderSuccessSkeleton() {
  return (
    <div role="status" aria-label="Loading your order" className="container-page flex max-w-xl flex-col items-center gap-5 py-10 sm:py-16">
      <Skeleton className="size-36 rounded-full" />
      <Skeleton className="h-8 w-72 max-w-full" />
      <Skeleton className="h-4 w-80 max-w-full" />
      <Skeleton className="h-36 w-full rounded-panel" />
      <Skeleton className="h-14 w-full rounded-full" />
    </div>
  );
}

function SuccessMark() {
  return (
    <div aria-hidden="true" className="relative flex size-40 items-center justify-center rounded-full bg-success-soft sm:size-44">
      <Sparkles className="absolute top-5 right-6 size-6 text-success/60" />
      <Sparkles className="absolute bottom-7 left-5 size-4 text-brand-400" />
      <span className="flex size-24 items-center justify-center rounded-full bg-success text-white shadow-[0_18px_36px_-14px_rgb(22_163_74/0.7)] sm:size-28">
        <Check className="size-12 stroke-[3] sm:size-14" />
      </span>
    </div>
  );
}

function OrderSuccess({ order }: { order: OrderDetail }) {
  const [open, setOpen] = useState(false);
  const address = order.deliveryAddress;
  const itemCount = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const payment = order.payment ? PAYMENT_METHOD_LABELS[order.payment.method].title : null;

  return (
    <div className="container-page flex max-w-xl flex-col items-center gap-6 pt-8 pb-32 text-center sm:pt-14 md:pb-20">
      <SuccessMark />
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">Order placed successfully!</h1>
        <p className="text-[0.9375rem] text-muted">
          {order.fulfillmentType === "PICKUP" ? "We will confirm your order and notify you of your collection branch." : "Your beauty products are being prepared with care. We?ll confirm your order and deliver it to you soon."}
        </p>
      </div>

      <dl className="flex w-full flex-col gap-3 rounded-panel border border-brand-300 bg-lavender p-5 text-left text-sm">
        <div className="flex items-center justify-between gap-4">
          <dt className="text-muted">Order number</dt>
          <dd className="font-bold break-all text-ink" data-testid="order-number">
            #{order.orderNumber}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt className="text-muted">Status</dt>
          <dd className="font-semibold text-ink">{STATUS_LABELS[order.status]}</dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt className="text-muted">Total</dt>
          <dd className="font-bold text-brand-700 tabular-nums">{formatPrice(order.totalAmount)}</dd>
        </div>
        {payment ? (
          <div className="flex items-center justify-between gap-4">
            <dt className="text-muted">Payment</dt>
            <dd className="font-semibold text-ink">{payment}</dd>
          </div>
        ) : null}
        {address ? (
          <div className="flex flex-col gap-1 border-t border-dashed border-line-strong pt-3">
            <dt className="text-muted">Delivering to</dt>
            <dd className="flex flex-col gap-0.5 text-ink">
              <span className="font-semibold">
                {address.recipientName} · <span className="whitespace-nowrap">{formatPhoneForDisplay(address.recipientPhone)}</span>
              </span>
              <span className="break-words text-ink-soft">{addressLine(address)}</span>
              <span className="text-muted">{orderAddressRegion(address)}</span>
            </dd>
          </div>
        ) : null}
        {order.fulfillmentType === "PICKUP" && order.pickup ? (
          <div className="flex flex-col gap-1 border-t border-dashed border-line-strong pt-3" data-testid="success-pickup">
            <dt className="text-muted">Collect from</dt>
            <dd className="flex flex-col gap-0.5 text-ink">
              <span className="font-semibold">{order.pickup.branch?.name || order.pickup.branchName}</span>
              <span className="break-words text-ink-soft">{pickupAddress(order.pickup) ?? "Branch address not available"}</span>
              {order.pickup.branch?.phone ? <span className="text-muted">{formatPhoneForDisplay(order.pickup.branch.phone)}</span> : null}
            </dd>
          </div>
        ) : null}
      </dl>

      <div className="flex w-full flex-col gap-3">
        <Button size="lg" block onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-controls="order-details">
          {open ? "Hide order" : "View order"}
          <ChevronDown aria-hidden="true" className={open ? "rotate-180 transition-transform" : "transition-transform"} />
        </Button>
        {open ? (
          <section
            id="order-details"
            aria-label="Order details"
            className="flex animate-fade-in flex-col gap-4 rounded-panel border border-line bg-surface p-5 text-left shadow-soft"
          >
            <ul className="flex flex-col gap-3">
              {order.items.map((item) => (
                <li key={item.id} className="flex items-start justify-between gap-4 text-sm">
                  <span className="flex min-w-0 flex-col">
                    <span className="font-semibold text-ink">{item.productName}</span>
                    <span className="text-muted">
                      {[item.brandName, item.sizeLabel, `Qty ${item.quantity}`].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="shrink-0 font-semibold text-ink tabular-nums">{formatPrice(item.lineTotal)}</span>
                </li>
              ))}
            </ul>
            <dl className="flex flex-col gap-2 border-t border-dashed border-line-strong pt-3 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-muted">Subtotal ({formatCount(itemCount, "item")})</dt>
                <dd className="font-semibold text-ink tabular-nums">{formatPrice(order.subtotalAmount)}</dd>
              </div>
              {order.discountAmount > 0 || order.coupon ? (
                <div className="flex justify-between gap-4">
                  <dt className="min-w-0 text-muted wrap-anywhere">{order.coupon ? `Coupon (${order.coupon.code})` : "Discount"}</dt>
                  <dd className="font-semibold text-success tabular-nums">
                    {order.discountAmount > 0 ? `−${formatPrice(order.discountAmount)}` : "Free delivery"}
                  </dd>
                </div>
              ) : null}
              {order.loyaltyDiscountAmount > 0 ? (
                <div className="flex justify-between gap-4">
                  <dt className="text-muted">Loyalty discount ({formatPoints(order.loyaltyPointsRedeemed)})</dt>
                  <dd className="font-semibold text-success tabular-nums">−{formatPrice(order.loyaltyDiscountAmount)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between gap-4">
                <dt className="text-muted">Delivery fee</dt>
                <dd className="font-semibold text-ink tabular-nums">
                  {order.deliveryFee === 0 ? "Free" : formatPrice(order.deliveryFee)}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="font-bold text-ink">Total</dt>
                <dd className="font-bold text-brand-700 tabular-nums">{formatPrice(order.totalAmount)}</dd>
              </div>
            </dl>
            {order.notes ? <p className="text-sm break-words text-muted">Notes: {order.notes}</p> : null}
          </section>
        ) : null}
        <ButtonLink href={orderPath(order.id)} variant="outline" size="lg" block>
          Track order
        </ButtonLink>
        <ButtonLink href={CONTINUE_SHOPPING_HREF} variant="secondary" size="lg" block>
          Continue shopping
        </ButtonLink>
      </div>
    </div>
  );
}
