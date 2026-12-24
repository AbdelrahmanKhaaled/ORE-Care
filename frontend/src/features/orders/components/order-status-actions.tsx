"use client";

import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import { CheckIcon, PackageIcon, TruckIcon, XIcon, type LucideIcon } from "lucide-react";
import { BrandButton } from "@/design-system/components/buttons";
import { useCan } from "@/components/shared/can";
import { cn } from "@/lib/utils";
import { adminKeys } from "@/lib/query-keys";
import type { ErpApproval, OrderStatus } from "@/types/admin";
import type { AdminOrderTransition } from "@/services/api/orders.api";
import { getOrderActions } from "../utils/order-status";
import type { OrderStatusAction } from "../types/order.types";
import { ErpApprovalRequiredDialog } from "./erp-approval-required-dialog";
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
  order: { id: string; orderNumber: string; status: OrderStatus; fulfillmentType?: "DELIVERY" | "PICKUP"; erpApproval?: ErpApproval | null };
  /** `compact` fits a table cell: small buttons and an icon-only cancel. */
  variant?: "default" | "compact";
  className?: string;
  /** Rendered when the viewer has no available action (final status or missing permission). */
  emptyFallback?: React.ReactNode;
}

export function OrderStatusActions({ order, variant = "default", className, emptyFallback = null }: OrderStatusActionsProps) {
  const router = useRouter();
  const canUpdate = useCan("orders.update");
  const canCancel = useCan("orders.cancel");
  const queryClient = useQueryClient();
  const [active, setActive] = React.useState<OrderStatusAction | null>(null);
  const [erpGate, setErpGate] = React.useState(false);

  const actions = getOrderActions(order.status, order.fulfillmentType).filter((action) =>
    action.permission === "orders.cancel" ? canCancel : canUpdate
  );

  if (actions.length === 0) return <>{emptyFallback}</>;

  const compact = variant === "compact";

  /** CONFIRMED -> PREPARING needs INBUCO ERP approval first (delivery and pickup); never call the API while it is missing. */
  const isErpGated = (action: OrderStatusAction) =>
    order.status === "CONFIRMED" && action.target === "PREPARING" && order.erpApproval?.status !== "APPROVED";

  function handleClick(action: OrderStatusAction) {
    if (compact && (action.target === "CONFIRMED" || (isErpGated(action) && order.erpApproval === undefined))) {
      // Table rows carry no ERP state: the order page shows it and opens the right dialog.
      router.push(`/orders/${order.id}`);
      return;
    }
    if (isErpGated(action)) {
      setErpGate(true);
      return;
    }
    setActive(action);
  }

  return (
    <>
      <div className={cn("flex flex-wrap items-center gap-2", compact && "flex-nowrap justify-end gap-1.5", className)}>
        {actions.map((action) => {
          const Icon = ACTION_ICON[action.target];
          const iconOnly = compact && action.tone === "danger";
          return (
            <BrandButton
              key={action.target}
              variant={TONE_VARIANT[action.tone]}
              size={iconOnly ? "iconSm" : compact ? "xs" : "sm"}
              className={cn(iconOnly && "size-7")}
              title={iconOnly ? `${action.label} ${order.orderNumber}` : undefined}
              onClick={() => handleClick(action)}
              leftIcon={<Icon className={compact ? "size-3" : "size-3.5"} aria-hidden="true" />}
            >
              {iconOnly ? null : action.label}
            </BrandButton>
          );
        })}
      </div>

      {active ? (
        <OrderStatusDialog
          key={active.target}
          order={order}
          action={active}
          onClose={() => setActive(null)}
          onErpApprovalRequired={() => {
            setActive(null);
            setErpGate(true);
            queryClient.invalidateQueries({ queryKey: adminKeys.orders.detail(order.id) });
          }}
        />
      ) : null}
      {erpGate ? <ErpApprovalRequiredDialog onClose={() => setErpGate(false)} /> : null}
    </>
  );
}
