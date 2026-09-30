"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { orderStatusLabel } from "@/design-system/components/badges";
import { cn } from "@/lib/utils";
import type { OrderStatus } from "@/types/admin";
import { MANAGED_ORDER_STATUSES } from "../utils/order-status";
import type { ManagedOrderStatus } from "../types/order.types";

interface OrderStatusTabsProps {
  selectedStatus: ManagedOrderStatus | "";
  onSelectStatus: (status: ManagedOrderStatus | "") => void;
  counts?: Partial<Record<OrderStatus, number>>;
  isLoading?: boolean;
}

const TABS: Array<{ label: string; value: ManagedOrderStatus | "" }> = [
  { label: "All orders", value: "" },
  ...MANAGED_ORDER_STATUSES.map((value) => ({ label: orderStatusLabel(value), value })),
];

export function OrderStatusTabs({ selectedStatus, onSelectStatus, counts = {}, isLoading }: OrderStatusTabsProps) {
  const total = Object.values(counts).reduce<number>((sum, value) => sum + (value ?? 0), 0);

  return (
    <div
      role="group"
      aria-label="Filter orders by status"
      className="-mx-1 flex gap-1.5 overflow-x-auto border-b border-border px-1 pb-2 [scrollbar-width:none]"
    >
      {TABS.map((tab) => {
        const isActive = selectedStatus === tab.value;
        const count = tab.value ? counts[tab.value] ?? 0 : total;

        return (
          <button
            key={tab.label}
            type="button"
            aria-pressed={isActive}
            onClick={() => onSelectStatus(tab.value)}
            className={cn(
              "inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isActive
                ? "bg-primary font-semibold text-primary-foreground shadow-xs"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            <span>{tab.label}</span>
            {isLoading ? (
              <Skeleton className={cn("h-4 w-5 rounded-full", isActive && "bg-white/25")} />
            ) : count > 0 ? (
              <span
                className={cn(
                  "rounded-full px-1.5 text-[10px] font-bold tabular-nums",
                  isActive ? "bg-white/20 text-primary-foreground" : "bg-muted text-foreground"
                )}
              >
                {count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
