import { ChevronRight } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CatalogImage } from "@/features/catalog/components/catalog-image";
import { ReorderButton } from "@/features/orders/components/reorder-button";
import { ORDER_STATUS, REORDERABLE_STATUSES, formatOrderDate, orderPath } from "@/features/orders/lib/orders";
import { formatCount, formatPrice } from "@/lib/format";
import type { OrderSummary } from "@/types/order";

/** Thumbnails like the app: up to three, or two plus a "+N" tile when there are more lines. */
function Thumbnails({ order, eager }: { order: OrderSummary; eager: boolean }) {
  const overflow = order.itemCount > 3;
  const shown = overflow ? order.itemPreviews.slice(0, 2) : order.itemPreviews;
  return (
    <ul aria-label="Products in this order" className="flex items-center gap-2">
      {shown.map((item, index) => (
        <li key={`${item.productName}-${index}`} className="relative size-14 shrink-0 overflow-hidden rounded-sm bg-lavender sm:size-16">
          <CatalogImage src={item.imageUrl} alt={item.productName} sizes="64px" eager={eager} />
        </li>
      ))}
      {overflow ? (
        <li className="flex size-14 shrink-0 items-center justify-center rounded-sm bg-lavender text-sm font-bold text-brand-700 sm:size-16">
          <span aria-hidden="true">+{order.itemCount - 2}</span>
          <span className="sr-only">and {formatCount(order.itemCount - 2, "more product")}</span>
        </li>
      ) : null}
    </ul>
  );
}

export function OrderCard({ order, eager = false }: { order: OrderSummary; eager?: boolean }) {
  const status = ORDER_STATUS[order.status];
  const headingId = `order-${order.id}-heading`;
  const finished = REORDERABLE_STATUSES.includes(order.status);

  return (
    <article
      aria-labelledby={headingId}
      className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-4 shadow-soft transition-shadow hover:shadow-lift sm:p-5"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id={headingId} className="truncate text-lg font-bold tracking-tight text-ink">
            #{order.orderNumber}
          </h2>
          <p className="text-sm text-muted">Ordered on {formatOrderDate(order.placedAt)}</p>
        </div>
        <Badge tone={status.tone} className="shrink-0">
          <span className="sr-only">Status: </span>
          {status.label}
        </Badge>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3 border-y border-line py-3.5">
        <Thumbnails order={order} eager={eager} />
        <p className="text-[0.9375rem] text-ink-soft">{formatCount(order.itemCount, "product")} total</p>
      </div>

      <footer className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col">
          <span className="text-xs text-muted">Total amount</span>
          <span className="text-2xl font-bold text-brand-700 tabular-nums">{formatPrice(order.totalAmount)}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {finished ? <ReorderButton orderId={order.id} orderNumber={order.orderNumber} /> : null}
          <ButtonLink
            href={orderPath(order.id)}
            variant={finished ? "secondary" : "outline"}
            aria-label={`${finished ? "View" : "Track"} order #${order.orderNumber}`}
          >
            {finished ? "View order" : "Track order"}
            <ChevronRight aria-hidden="true" />
          </ButtonLink>
        </div>
      </footer>
    </article>
  );
}

export function OrderCardSkeleton() {
  return (
    <div className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-4 sm:p-5">
      <div className="flex justify-between gap-3">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-36" />
        </div>
        <Skeleton className="h-7 w-24 rounded-full" />
      </div>
      <div className="flex items-center gap-2 border-y border-line py-3.5">
        <Skeleton className="size-14 rounded-sm sm:size-16" />
        <Skeleton className="size-14 rounded-sm sm:size-16" />
        <Skeleton className="ml-auto h-4 w-28" />
      </div>
      <div className="flex items-end justify-between">
        <div className="flex flex-col gap-1.5">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-7 w-28" />
        </div>
        <Skeleton className="h-12 w-36 rounded-full" />
      </div>
    </div>
  );
}
