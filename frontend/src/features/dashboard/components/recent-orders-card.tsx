"use client";

import Link from "next/link";
import { ArrowRightIcon, ShoppingBagIcon } from "lucide-react";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { OrderStatusBadge } from "@/design-system/components/badges";
import { buttonVariants } from "@/design-system/components/buttons";
import { EmptyState } from "@/components/ui/errors";
import { Can, useCan } from "@/components/shared/can";
import { SkeletonList } from "@/components/ui/loading";
import { formatMoney, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { OrderSummary } from "@/types/admin";

export function RecentOrdersCard({
  orders = [],
  currency = "SAR",
  isLoading,
}: {
  orders?: OrderSummary[];
  currency?: string;
  isLoading?: boolean;
}) {
  const canViewOrders = useCan("orders.view");

  return (
    <SurfaceCard className="flex flex-col justify-between gap-3">
      <div>
        <CardHeading
          icon={ShoppingBagIcon}
          title="Recent Orders"
          description="Latest transactions placed"
          action={
            canViewOrders ? <Link
              href="/orders"
              className="inline-flex items-center gap-1 rounded text-xs font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              View all <ArrowRightIcon className="size-3" aria-hidden="true" />
            </Link> : null
          }
        />

        <div className="mt-2">
          {isLoading ? (
            <SkeletonList rows={4} />
          ) : orders.length === 0 ? (
            <EmptyState compact icon={ShoppingBagIcon} title="No orders yet" description="New customer orders will appear here." />
          ) : (
            <ul className="divide-y divide-border/50">
              {orders.slice(0, 5).map((order) => (
                <li key={order.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex min-w-0 flex-col">
                    {canViewOrders ? (
                      <Link
                        href={`/orders/${order.id}`}
                        className="truncate rounded font-mono text-xs font-bold text-foreground hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {order.orderNumber}
                      </Link>
                    ) : (
                      <span className="truncate font-mono text-xs font-bold text-foreground">{order.orderNumber}</span>
                    )}
                    <span className="text-[11px] text-muted-foreground">
                      {order.itemCount} {order.itemCount === 1 ? "item" : "items"} · {formatTime(order.placedAt)}
                    </span>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-xs font-bold tabular-nums text-foreground">
                      {formatMoney(order.totalAmount, order.currency || currency)}
                    </span>
                    <OrderStatusBadge status={order.status} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <Can permission="orders.view">
        <Link
          href="/orders"
          className={cn(buttonVariants({ variant: "outline", size: "xs" }), "w-full justify-between")}
        >
          Fulfil orders
          <ArrowRightIcon className="size-3.5" aria-hidden="true" />
        </Link>
      </Can>
    </SurfaceCard>
  );
}
