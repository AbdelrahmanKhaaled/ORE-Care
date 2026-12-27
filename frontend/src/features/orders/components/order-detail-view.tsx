"use client";

import Link from "next/link";
import { ArrowLeftIcon, CalendarClockIcon, RotateCwIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { SkeletonCard } from "@/components/ui/loading";
import { SurfaceCard } from "@/design-system/components/cards";
import { OrderStatusBadge } from "@/design-system/components/badges";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { formatDate, formatMoney, formatTime } from "@/lib/format";
import { useOrderDetail } from "../hooks/use-orders";
import { isFinalOrderStatus } from "../utils/order-status";
import { OrderStatusActions } from "./order-status-actions";
import { FulfillmentConfiguration } from "./fulfillment-configuration";
import { OrderProgress } from "./order-progress";
import { OrderItemsCard } from "./order-items-card";
import { OrderTimeline } from "./order-timeline";
import { OrderLifecycleCard, OrderOperationsCard } from "./order-lifecycle-cards";
import { RefundRequestsCard } from "@/features/refund-requests/components/refund-requests-card";
import { ErpApprovalBadge } from "./order-badges";
import { OrderCustomerCard, OrderErpApprovalCard, OrderDeliveryCard, OrderNotesCard, OrderPaymentCard } from "./order-info-cards";

function BackLink() {
  return (
    <Link href="/orders" className={buttonVariants({ variant: "outline", size: "sm" })}>
      <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
      Back to orders
    </Link>
  );
}

export function OrderDetailView({ id }: { id: string }) {
  const { data: order, isPending, error, refetch, isFetching } = useOrderDetail(id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Operations · Orders"
        title={
          order ? (
            <span className="flex flex-wrap items-center gap-3">
              <span className="font-mono">{order.orderNumber}</span>
              <OrderStatusBadge status={order.status} className="text-xs" />
              {order.erpApproval ? <ErpApprovalBadge status={order.erpApproval.status} className="text-xs" /> : null}
            </span>
          ) : (
            "Order details"
          )
        }
        description={
          order
            ? `Placed ${formatDate(order.placedAt)} at ${formatTime(order.placedAt)} · ${formatMoney(order.totalAmount, order.currency)}`
            : undefined
        }
        actions={
          <>
            <BackLink />
            {order ? (
              <BrandButton
                variant="outline"
                size="sm"
                onClick={() => refetch()}
                isLoading={isFetching && !isPending}
                leftIcon={<RotateCwIcon className="size-3.5" />}
              >
                Refresh
              </BrandButton>
            ) : null}
          </>
        }
      />

      {isPending ? (
        <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading order">
          <SkeletonCard className="h-32" />
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
            <div className="flex flex-col gap-6">
              <SkeletonCard className="h-80" />
              <SkeletonCard className="h-56" />
            </div>
            <div className="flex flex-col gap-6">
              <SkeletonCard className="h-44" />
              <SkeletonCard className="h-52" />
              <SkeletonCard className="h-44" />
            </div>
          </div>
        </div>
      ) : error && !order ? (
        <ApiErrorState error={error} resource="this order" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : order ? (
        <div className="flex flex-col gap-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
          <SurfaceCard className="flex flex-col gap-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex flex-col gap-1">
                <h2 className="text-sm font-semibold text-foreground">Fulfilment</h2>
                <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <CalendarClockIcon className="size-3.5" aria-hidden="true" />
                  {isFinalOrderStatus(order.status)
                    ? order.status === "CANCELLED"
                      ? "This order was cancelled and needs no further action."
                      : `Completed ${order.completedAt ? `${formatDate(order.completedAt)} at ${formatTime(order.completedAt)}` : ""}`
                    : "Move the order to its next step once it is ready."}
                </p>
              </div>
              <OrderStatusActions order={order} />
            </div>
            <OrderProgress order={order} />
          </SurfaceCard>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
            <div className="flex min-w-0 flex-col gap-6">
              <FulfillmentConfiguration key={order.id} order={order} />
              <OrderItemsCard order={order} />
              <OrderTimeline history={order.statusHistory} />
              <OrderOperationsCard orderId={order.id} />
              <RefundRequestsCard orderId={order.id} />
            </div>
            <div className="flex min-w-0 flex-col gap-6">
              <OrderCustomerCard customer={order.customer} />
              <OrderDeliveryCard address={order.deliveryAddress} />
              <OrderLifecycleCard order={order} />
              {order.erpApproval ? <OrderErpApprovalCard approval={order.erpApproval} /> : null}
              <OrderPaymentCard order={order} />
              <OrderNotesCard order={order} />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
