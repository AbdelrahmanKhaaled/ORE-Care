"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { StarIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium tracking-wide transition-colors",
  {
    variants: {
      variant: {
        // Semantic Order Statuses
        pending:
          "bg-amber-50 text-amber-800 border border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900/60",
        confirmed:
          "bg-sky-50 text-sky-800 border border-sky-200/80 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-900/60",
        preparing:
          "bg-violet-50 text-violet-800 border border-violet-200/80 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-900/60",
        outForDelivery:
          "bg-yellow-50 text-yellow-800 border border-yellow-200/80 dark:bg-yellow-950/40 dark:text-yellow-300 dark:border-yellow-900/60",
        delivered:
          "bg-emerald-50 text-emerald-800 border border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900/60",
        cancelled:
          "bg-rose-50 text-rose-800 border border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900/60",

        // Product & User Statuses
        active:
          "bg-emerald-50 text-emerald-800 border border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900/60",
        suspended:
          "bg-rose-50 text-rose-800 border border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900/60",
        draft:
          "bg-slate-100 text-slate-700 border border-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
        archived:
          "bg-slate-100 text-slate-600 border border-slate-200/80 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700",

        // Inventory Stock
        inStock:
          "bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-400 dark:border-emerald-900/40",
        lowStock:
          "bg-amber-50 text-amber-700 border border-amber-300 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800/60 font-semibold",
        outOfStock:
          "bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/30 dark:text-rose-400 dark:border-rose-900/40 font-semibold",

        // Roles & Admin
        admin:
          "bg-primary/10 text-primary border border-primary/20 dark:bg-primary/20 dark:text-primary font-semibold",
        superAdmin:
          "bg-[#8B5CF6]/15 text-[#6D28D9] border border-[#8B5CF6]/30 dark:bg-[#8B5CF6]/25 dark:text-[#C4B5FD] font-semibold",
        customer:
          "bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-300",

        // Review Moderation
        published:
          "bg-emerald-50 text-emerald-800 border border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300",
        hidden:
          "bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-400",
      },
    },
    defaultVariants: {
      variant: "active",
    },
  }
);

export interface StatusBadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {
  dot?: boolean;
}

export function StatusBadge({
  className,
  variant,
  dot = true,
  children,
  ...props
}: StatusBadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props}>
      {dot && (
        <span
          aria-hidden="true"
          className={cn(
            "size-1.5 rounded-full shrink-0",
            variant === "pending" && "bg-amber-500",
            variant === "confirmed" && "bg-sky-500",
            variant === "preparing" && "bg-violet-500",
            variant === "outForDelivery" && "bg-yellow-500",
            variant === "delivered" && "bg-emerald-500",
            variant === "cancelled" && "bg-rose-500",
            variant === "active" && "bg-emerald-500",
            variant === "suspended" && "bg-rose-500",
            variant === "draft" && "bg-slate-400",
            variant === "archived" && "bg-slate-400",
            variant === "inStock" && "bg-emerald-500",
            variant === "lowStock" && "bg-amber-500 animate-pulse",
            variant === "outOfStock" && "bg-rose-500",
            variant === "admin" && "bg-primary",
            variant === "superAdmin" && "bg-[#8B5CF6]",
            variant === "customer" && "bg-slate-400",
            variant === "published" && "bg-emerald-500",
            variant === "hidden" && "bg-slate-400"
          )}
        />
      )}
      {children}
    </span>
  );
}

type OrderStatusValue =
  | "PENDING"
  | "CONFIRMED"
  | "PREPARING"
  | "READY_FOR_PICKUP"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "PICKED_UP"
  | "CANCELLED";

const ORDER_STATUS_VARIANT: Record<OrderStatusValue, NonNullable<StatusBadgeProps["variant"]>> = {
  PENDING: "pending",
  CONFIRMED: "confirmed",
  PREPARING: "preparing",
  READY_FOR_PICKUP: "outForDelivery",
  OUT_FOR_DELIVERY: "outForDelivery",
  DELIVERED: "delivered",
  PICKED_UP: "delivered",
  CANCELLED: "cancelled",
};

const ORDER_STATUS_LABEL: Record<OrderStatusValue, string> = {
  PENDING: "Pending",
  CONFIRMED: "Confirmed",
  PREPARING: "Preparing",
  READY_FOR_PICKUP: "Ready for pickup",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  PICKED_UP: "Picked up",
  CANCELLED: "Cancelled",
};

export function orderStatusLabel(status: OrderStatusValue): string {
  return ORDER_STATUS_LABEL[status] ?? status;
}

export function OrderStatusBadge({
  status,
  dot,
  className,
}: {
  status: OrderStatusValue;
  dot?: boolean;
  className?: string;
}) {
  return (
    <StatusBadge variant={ORDER_STATUS_VARIANT[status] ?? "pending"} dot={dot} className={cn("whitespace-nowrap", className)}>
      {orderStatusLabel(status)}
    </StatusBadge>
  );
}

export function RatingBadge({
  rating,
  className,
}: {
  rating: number;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md bg-[#8B5CF6]/15 px-2 py-0.5 text-xs font-semibold text-[#6D28D9] dark:bg-[#8B5CF6]/25 dark:text-[#C4B5FD]",
        className
      )}
    >
      <StarIcon className="size-3 fill-[#8B5CF6] text-[#8B5CF6]" aria-hidden="true" />
      <span>
        {Number(rating).toFixed(1)}
        <span className="sr-only"> out of 5 stars</span>
      </span>
    </span>
  );
}
