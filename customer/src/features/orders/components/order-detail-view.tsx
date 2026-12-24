"use client";

import { Banknote, ChevronLeft, CircleSlash, MapPin, NotebookPen, PackageCheck, PackageSearch, Truck } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { CONTINUE_SHOPPING_HREF } from "@/features/cart/components/order-summary";
import { CatalogImage } from "@/features/catalog/components/catalog-image";
import { useOrder } from "@/features/checkout/hooks/use-checkout";
import { PAYMENT_METHOD_LABELS, addressLine, orderAddressRegion } from "@/features/checkout/lib/checkout";
import { formatPoints, formatPointsDelta } from "@/features/loyalty/lib/loyalty";
import { RequestReturn } from "./request-return";
import { RefundRequests } from "./refund-requests";
import { ConfirmReceipt } from "./confirm-receipt";
import { CancelOrder } from "@/features/orders/components/cancel-order";
import { OrderHistory, OrderTracker } from "@/features/orders/components/order-tracker";
import { OrderItemReview, OrderReviewCard, RateOrder } from "@/features/orders/components/rate-order";
import { ReorderButton } from "@/features/orders/components/reorder-button";
import { RTL_FONT, startsRtl } from "@/features/orders/components/user-text";
import {
  ORDERS_PATH,
  ORDER_STATUS,
  PAYMENT_STATUS_LABELS,
  REORDERABLE_STATUSES,
  buildTracker,
  formatOrderDate,
  formatOrderDateTime,
  pickupAddress,
} from "@/features/orders/lib/orders";
import { formatCount, formatPrice } from "@/lib/format";
import { formatPhoneForDisplay } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { isApiError } from "@/types/api-error";
import type { OrderDetail, OrderStatus } from "@/types/order";

const STATUS_DETAIL: Record<OrderStatus, string> = {
  PENDING: "We'll confirm it shortly. You can cancel while it's still pending.",
  CONFIRMED: "Your products are reserved and will be prepared soon.",
  PREPARING: "Our team is packing your products with care.",
  READY_FOR_PICKUP: "Your order is waiting for you at the branch.",
  OUT_FOR_DELIVERY: "Your courier is on the way to your address.",
  DELIVERED: "We hope you love your products.",
  PICKED_UP: "We hope you love your products.",
  CANCELLED: "Nothing will be delivered or charged for this order.",
};

function Panel({ title, id, children, className }: { title: string; id: string; children: ReactNode; className?: string }) {
  return (
    <section aria-labelledby={id} className={cn("flex flex-col gap-4 rounded-panel border border-line bg-surface p-5 shadow-soft sm:p-6", className)}>
      <h2 id={id} className="text-lg font-bold tracking-tight text-ink">
        {title}
      </h2>
      {children}
    </section>
  );
}

function InfoRow({ icon: Icon, title, children }: { icon: typeof MapPin; title: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 border-b border-line pb-4 last:border-0 last:pb-0">
      <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-brand-600" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <h3 className="text-sm font-bold text-ink">{title}</h3>
        <div className="text-sm break-words text-muted">{children}</div>
      </div>
    </div>
  );
}

export function PickupDetails({ pickup }: { pickup: NonNullable<OrderDetail["pickup"]> }) {
  const address = pickupAddress(pickup);
  const phone = pickup.branch?.phone;
  const branchName = pickup.branch?.name || pickup.branchName || "";
  return (
    <>
      <p dir="auto" className={cn("font-bold break-words", startsRtl(branchName) && RTL_FONT)}>{branchName}</p>
      {address ? <p dir="auto" className={cn("break-words", startsRtl(address) && RTL_FONT)} data-testid="pickup-branch-address">{address}</p> : <p className="text-muted" data-testid="pickup-branch-address">Branch address not available</p>}
      {phone ? <p>Branch phone: <span className="whitespace-nowrap">{formatPhoneForDisplay(phone)}</span></p> : null}
      <p>Collection code: {pickup.pickupCode}</p>
      {pickup.estimatedReadyAt ? <p>Expected ready: {formatOrderDateTime(pickup.estimatedReadyAt)}</p> : null}
    </>
  );
}

export function OrderDetailView({ orderId }: { orderId: string }) {
  const order = useOrder(orderId);

  if (order.data) return <OrderDetailContent order={order.data} />;

  if (order.isError) {
    // A malformed id (422) is as unknown as a missing or foreign order (404).
    if (isApiError(order.error) && (order.error.status === 404 || order.error.status === 422)) {
      return (
        <div className="container-page py-10 sm:py-16">
          <h1 className="sr-only">Order not found</h1>
          <EmptyState
            icon={PackageSearch}
            title="We couldn't find this order"
            description="It may belong to another account, or the link may be incomplete."
            action={
              <ButtonLink href={ORDERS_PATH} size="lg">
                Back to my orders
              </ButtonLink>
            }
          />
        </div>
      );
    }
    return (
      <div className="container-page py-12">
        <h1 className="sr-only">Order details</h1>
        <ErrorState
          title="This order didn't load"
          description="We couldn't load your order right now. Please try again."
          onRetry={() => void order.refetch()}
          retrying={order.isFetching}
        />
      </div>
    );
  }

  return <OrderDetailSkeleton />;
}

function OrderDetailContent({ order }: { order: OrderDetail }) {
  const [announcement, setAnnouncement] = useState("");
  const status = ORDER_STATUS[order.status];
  const tracker = buildTracker(order);
  const cancelled = order.status === "CANCELLED";
  const reorderable = REORDERABLE_STATUSES.includes(order.status);
  const itemCount = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const address = order.deliveryAddress;

  return (
    <div className="container-page flex flex-col gap-6 pt-6 pb-32 sm:gap-8 sm:pt-10 md:pb-20">
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      <header className="flex flex-col gap-3">
        <Link
          href={ORDERS_PATH}
          className="inline-flex w-fit items-center gap-1 rounded-full text-sm font-semibold text-muted hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
          My orders
        </Link>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="text-2xl font-bold tracking-tight [overflow-wrap:anywhere] text-ink sm:text-3xl">Order #{order.orderNumber}</h1>
          <Badge tone={status.tone}>
            <span className="sr-only">Status: </span>
            {status.label}
          </Badge>
        </div>
        <p className="text-sm text-muted">
          Placed on <time dateTime={order.placedAt}>{formatOrderDateTime(order.placedAt)}</time>
        </p>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-12 lg:gap-8">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-7 xl:col-span-8">
          <div
            className={cn(
              "flex items-center gap-4 rounded-panel p-5 text-white sm:p-6",
              cancelled ? "bg-[linear-gradient(135deg,#9f1d2c,#dc3c45)]" : "bg-brand-gradient shadow-glow",
            )}
          >
            <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-card bg-white/20">
              {cancelled ? <CircleSlash className="size-6" /> : order.status === "DELIVERED" ? <PackageCheck className="size-6" /> : <Truck className="size-6" />}
            </span>
            <div className="flex min-w-0 flex-col">
              <p className="text-lg font-bold">{status.headline}</p>
              <p className="text-sm text-white/85">{STATUS_DETAIL[order.status]}</p>
            </div>
          </div>

          {cancelled ? (
            <section aria-labelledby="cancellation-heading" className="flex flex-col gap-1 rounded-panel border border-danger/20 bg-danger-soft p-5">
              <h2 id="cancellation-heading" className="text-base font-bold text-[#7f1d1d]">
                Cancellation details
              </h2>
              {order.cancelledAt ? (
                <p className="text-sm text-[#7f1d1d]">
                  Cancelled on <time dateTime={order.cancelledAt}>{formatOrderDateTime(order.cancelledAt)}</time>
                </p>
              ) : null}
              {order.cancelReason ? <p className="text-sm text-[#7f1d1d]">Reason: {order.cancelReason}</p> : null}
            </section>
          ) : null}

          <Panel title="Order progress" id="order-progress-heading">
            <OrderTracker tracker={tracker} />
          </Panel>

          {order.fulfillmentType === "PICKUP" ? <Panel title="Pickup information" id="pickup-information-heading">
            {order.pickup ? <PickupDetails pickup={order.pickup} /> : <p>Our team will confirm your collection branch shortly.</p>}
          </Panel> : null}
          <RefundRequests order={order} />
          <RequestReturn order={order} />
          <ConfirmReceipt order={order} />
          <Panel title="Items ordered" id="order-items-heading">
            <ul className="flex flex-col">
              {order.items.map((item, index) => (
                <li key={item.id} className="flex items-center gap-3.5 border-b border-line py-3.5 first:pt-0 last:border-0 last:pb-0 sm:gap-4">
                  <span className="relative size-18 shrink-0 overflow-hidden rounded-card bg-lavender sm:size-20">
                    <CatalogImage src={item.imageUrl} alt="" sizes="80px" eager={index < 2} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    {item.brandName ? <span className="truncate text-xs font-semibold tracking-wide text-muted uppercase">{item.brandName}</span> : null}
                    <span className="line-clamp-2 text-[0.9375rem] leading-snug font-bold text-ink">{item.productName}</span>
                    <span className="text-xs text-muted">{[item.sizeLabel, `SKU ${item.sku}`].filter(Boolean).join(" • ")}</span>
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 pt-0.5">
                      <span className="text-base font-bold text-brand-700 tabular-nums">
                        {formatPrice(item.unitPrice)}
                        <span className="sr-only"> each</span>
                      </span>
                      <span className="text-sm font-semibold text-ink-soft">Qty: {item.quantity}</span>
                    </span>
                    {item.review ? (
                      <span className="block pt-1.5">
                        <OrderItemReview review={item.review} />
                      </span>
                    ) : null}
                  </span>
                  <span className="hidden shrink-0 text-right text-sm font-bold text-ink tabular-nums sm:block">
                    <span className="sr-only">Line total </span>
                    {formatPrice(item.lineTotal)}
                  </span>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel title="Status history" id="order-history-heading">
            <OrderHistory history={order.statusHistory} />
          </Panel>
        </div>

        <aside className="flex min-w-0 flex-col gap-6 lg:sticky lg:top-28 lg:col-span-5 xl:col-span-4" aria-label="Order summary and actions">
          <Panel title="Payment summary" id="order-summary-heading">
            <dl className="flex flex-col gap-3 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-muted">Subtotal ({formatCount(itemCount, "item")})</dt>
                <dd className="font-semibold text-ink tabular-nums">{formatPrice(order.subtotalAmount)}</dd>
              </div>
              {order.discountAmount > 0 || order.coupon ? (
                <div className="flex justify-between gap-4" data-testid="order-coupon">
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
                <dd className={cn("font-semibold tabular-nums", order.deliveryFee === 0 ? "text-success" : "text-ink")}>
                  {order.deliveryFee === 0 ? "Free" : formatPrice(order.deliveryFee)}
                </dd>
              </div>
              {order.codFee && order.codFee > 0 ? (
                <div className="flex justify-between gap-4">
                  <dt className="text-muted">Cash-on-delivery fee</dt>
                  <dd className="font-semibold tabular-nums text-ink">{formatPrice(order.codFee)}</dd>
                </div>
              ) : null}
              <div aria-hidden="true" className="border-t border-dashed border-line-strong" />
              <div className="flex items-center justify-between gap-4">
                <dt className="text-base font-bold text-ink">Total</dt>
                <dd className="text-xl font-bold text-brand-700 tabular-nums" data-testid="order-total">
                  {formatPrice(order.totalAmount)}
                </dd>
              </div>
              {order.loyaltyPointsEarned > 0 ? (
                <div className="flex justify-between gap-4 pt-1">
                  <dt className="text-muted">Loyalty points earned</dt>
                  <dd className="font-semibold text-brand-700 tabular-nums">{formatPointsDelta(order.loyaltyPointsEarned)}</dd>
                </div>
              ) : null}
            </dl>
          </Panel>

          <Panel title="Delivery information" id="order-delivery-heading">
            <div className="flex flex-col gap-4">
              {address ? (
                <InfoRow icon={MapPin} title="Shipping address">
                  <p className="font-medium text-ink-soft">
                    {address.recipientName} · <span className="whitespace-nowrap">{formatPhoneForDisplay(address.recipientPhone)}</span>
                  </p>
                  <p>{addressLine(address)}</p>
                  <p>{orderAddressRegion(address)}</p>
                  {address.landmark ? <p>Landmark: {address.landmark}</p> : null}
                  {address.shortAddress ? <p>Short address: {address.shortAddress}</p> : null}
                </InfoRow>
              ) : null}
              <InfoRow icon={Truck} title="Delivery method">
                {order.fulfillmentType === "DELIVERY" ? "Home delivery" : "Store pickup"}
                {order.fulfillmentType === "DELIVERY" ? ` (${order.deliveryFee === 0 ? "Free" : formatPrice(order.deliveryFee)})` : ""}
              </InfoRow>
              <InfoRow icon={Banknote} title="Payment method">
                {order.payment ? (
                  <>
                    {PAYMENT_METHOD_LABELS[order.payment.method].title} ·{" "}
                    <span data-testid="payment-status">{PAYMENT_STATUS_LABELS[order.payment.status]}</span>
                  </>
                ) : (
                  "Not recorded"
                )}
              </InfoRow>
              {order.notes ? (
                <InfoRow icon={NotebookPen} title="Your notes">
                  {order.notes}
                </InfoRow>
              ) : null}
            </div>
          </Panel>

          {order.review && !order.items.some((item) => item.review) ? <OrderReviewCard review={order.review} /> : null}

          {order.canCancel || order.canReview || reorderable ? (
            <div className="flex flex-col gap-3">
              {order.canReview ? <RateOrder order={order} onAnnounce={setAnnouncement} /> : null}
              {reorderable ? <ReorderButton orderId={order.id} orderNumber={order.orderNumber} size="lg" block /> : null}
              {order.canCancel ? <CancelOrder order={order} onAnnounce={setAnnouncement} /> : null}
            </div>
          ) : null}

          <ButtonLink href={CONTINUE_SHOPPING_HREF} variant="secondary" size="lg" block>
            Continue shopping
          </ButtonLink>
          {order.completedAt && !cancelled ? (
            <p className="text-center text-xs text-muted">Completed on {formatOrderDate(order.completedAt)}</p>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

export function OrderDetailSkeleton() {
  return (
    <div role="status" aria-label="Loading your order" className="container-page flex flex-col gap-6 pt-6 pb-32 sm:gap-8 sm:pt-10">
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-80 max-w-full" />
        <Skeleton className="h-4 w-48" />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-12 lg:gap-8">
        <div className="flex flex-col gap-6 lg:col-span-7 xl:col-span-8">
          <Skeleton className="h-24 rounded-panel" />
          <Skeleton className="h-40 rounded-panel" />
          <Skeleton className="h-64 rounded-panel" />
        </div>
        <div className="flex flex-col gap-6 lg:col-span-5 xl:col-span-4">
          <Skeleton className="h-56 rounded-panel" />
          <Skeleton className="h-64 rounded-panel" />
        </div>
      </div>
    </div>
  );
}
