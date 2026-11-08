"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { CheckIcon, PackageIcon, TruckIcon, XIcon, type LucideIcon } from "lucide-react";
import { BrandButton } from "@/design-system/components/buttons";
import { useCan } from "@/components/shared/can";
import { cn } from "@/lib/utils";
import type { OrderStatus } from "@/types/admin";
import type { AdminOrderTransition } from "@/services/api/orders.api";
import { getOrderActions } from "../utils/order-status";
import type { OrderStatusAction } from "../types/order.types";
import { OrderStatusDialog } from "./order-status-dialog";

const ACTION_ICON: Record<AdminOrderTransition, LucideIcon> = {
  CONFIRMED: CheckIcon,
  PREPARING: PackageIcon,
  OUT_FOR_DELIVERY: TruckIcon,
  DELIVERED: CheckIcon,
  CANCELLED: XIcon,
  READY_FOR_PICKUP: PackageIcon,
  PICKED_UP: CheckIcon,
};

const TONE_VARIANT = {
  primary: "primary",
  violet: "violet",
  danger: "dangerOutline",
} as const;

interface OrderStatusActionsProps {
  order: { id: string; orderNumber: string; status: OrderStatus; fulfillmentType?: "DELIVERY" | "PICKUP" };
  /** `compact` fits a table cell: small buttons and an icon-only cancel. */
  variant?: "default" | "compact";
  className?: string;
  /** Rendered when the viewer has no available action (final status or missing permission). */
  emptyFallback?: React.ReactNode;
  /** When set, the Confirm action is disabled and this explains why (e.g. missing shipping quote). */
  confirmBlockedReason?: string;
}

export function OrderStatusActions({ order, variant = "default", className, emptyFallback = null, confirmBlockedReason }: OrderStatusActionsProps) {
  const router = useRouter();
  const canUpdate = useCan("orders.update");
  const canCancel = useCan("orders.cancel");
  const [active, setActive] = React.useState<OrderStatusAction | null>(null);

  const actions = getOrderActions(order.status, order.fulfillmentType).filter((action) =>
    action.permission === "orders.cancel" ? canCancel : canUpdate
  );

  if (actions.length === 0) return <>{emptyFallback}</>;

  const compact = variant === "compact";

  return (
    <>
      <div className={cn("flex flex-wrap items-center gap-2", compact && "flex-nowrap justify-end gap-1.5", className)}>
        {actions.map((action) => {
          const Icon = ACTION_ICON[action.target];
          const iconOnly = compact && action.tone === "danger";
          const blocked = action.target === "CONFIRMED" && !compact ? confirmBlockedReason : undefined;
          return (
            <BrandButton
              key={action.target}
              variant={TONE_VARIANT[action.tone]}
              size={iconOnly ? "iconSm" : compact ? "xs" : "sm"}
              className={cn(iconOnly && "size-7")}
              title={iconOnly ? `${action.label} ${order.orderNumber}` : blocked}
              disabled={!!blocked}
              onClick={() => action.target === "CONFIRMED" && compact ? router.push(`/orders/${order.id}`) : setActive(action)}
              leftIcon={<Icon className={compact ? "size-3" : "size-3.5"} aria-hidden="true" />}
            >
              {iconOnly ? null : action.label}
            </BrandButton>
          );
        })}
      </div>
      {confirmBlockedReason && !compact && actions.some((action) => action.target === "CONFIRMED") ? (
        <p role="status" className="mt-2 text-xs text-muted-foreground">{confirmBlockedReason}</p>
      ) : null}

      {active ? (
        <OrderStatusDialog key={active.target} order={order} action={active} onClose={() => setActive(null)} />
      ) : null}
    </>
  );
}
