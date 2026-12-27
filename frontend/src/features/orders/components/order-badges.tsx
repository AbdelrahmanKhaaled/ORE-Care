import { BanknoteIcon } from "lucide-react";
import { StatusBadge, type StatusBadgeProps } from "@/design-system/components/badges";
import { cn } from "@/lib/utils";
import type { ErpApproval, PaymentMethod, PaymentStatus, RefundRequestStatus } from "@/types/admin";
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

/** INBUCO ERP approval of a confirmed order: Pending Approval (warning tone) or Approved (success tone). */
export function ErpApprovalBadge({ status, className }: { status: ErpApproval["status"]; className?: string }) {
  return (
    <StatusBadge variant={status === "APPROVED" ? "delivered" : "pending"} className={cn("whitespace-nowrap", className)}>
      {status === "APPROVED" ? "Approved" : "Pending Approval"}
    </StatusBadge>
  );
}

const REFUND_STATUS_VARIANT: Record<RefundRequestStatus, NonNullable<StatusBadgeProps["variant"]>> = {
  REQUESTED: "pending",
  APPROVED: "confirmed",
  REJECTED: "cancelled",
  PROCESSING: "preparing",
  REFUNDED: "delivered",
  FAILED: "suspended",
  UNKNOWN: "lowStock",
  EXCHANGED: "delivered",
};

const REFUND_STATUS_LABEL: Record<RefundRequestStatus, string> = {
  REQUESTED: "Requested",
  APPROVED: "Approved (not paid yet)",
  REJECTED: "Rejected",
  PROCESSING: "Processing payout",
  REFUNDED: "Refunded",
  FAILED: "Payout failed",
  UNKNOWN: "Outcome unknown",
  EXCHANGED: "Exchanged",
};

export function refundStatusLabel(status: RefundRequestStatus): string {
  return REFUND_STATUS_LABEL[status] ?? status;
}

export function RefundStatusBadge({ status, className }: { status: RefundRequestStatus; className?: string }) {
  return (
    <StatusBadge variant={REFUND_STATUS_VARIANT[status] ?? "draft"} className={cn("whitespace-nowrap", className)}>
      {refundStatusLabel(status)}
    </StatusBadge>
  );
}
