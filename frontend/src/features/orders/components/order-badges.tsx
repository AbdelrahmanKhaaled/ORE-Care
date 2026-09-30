import { BanknoteIcon } from "lucide-react";
import { StatusBadge, type StatusBadgeProps } from "@/design-system/components/badges";
import { cn } from "@/lib/utils";
import type { PaymentMethod, PaymentStatus } from "@/types/admin";
import { paymentMethodLabel, paymentStatusLabel } from "../utils/order-status";

const PAYMENT_STATUS_VARIANT: Record<PaymentStatus, NonNullable<StatusBadgeProps["variant"]>> = {
  PENDING: "pending",
  PAID: "delivered",
  FAILED: "cancelled",
  REFUNDED: "archived",
  CANCELLED: "archived",
};

export function PaymentStatusBadge({ status, className }: { status: PaymentStatus | null; className?: string }) {
  return (
    <StatusBadge
      variant={status ? PAYMENT_STATUS_VARIANT[status] : "draft"}
      className={cn("whitespace-nowrap", className)}
    >
      {paymentStatusLabel(status)}
    </StatusBadge>
  );
}

export function PaymentMethodLabel({ method, className }: { method: PaymentMethod | null; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-foreground", className)}>
      <BanknoteIcon className="size-3.5 text-primary" aria-hidden="true" />
      {paymentMethodLabel(method)}
    </span>
  );
}
