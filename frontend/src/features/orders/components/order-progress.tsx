import { CheckIcon, XIcon } from "lucide-react";
import { orderStatusLabel } from "@/design-system/components/badges";
import { formatDate, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { OrderDetail } from "@/types/admin";
import { ORDER_FLOW } from "../utils/order-status";

/** Horizontal tracker of the delivery flow, with the time each step was reached. */
export function OrderProgress({ order }: { order: Pick<OrderDetail, "status" | "statusHistory" | "cancelledAt" | "fulfillmentType"> }) {
  const flow = order.fulfillmentType === "PICKUP" ? ["PENDING", "CONFIRMED", "PREPARING", "READY_FOR_PICKUP", "PICKED_UP"] as const : ORDER_FLOW;
  const flowIndex = (status: OrderDetail["status"]) => (flow as readonly string[]).indexOf(status);
  const reachedAt = new Map(order.statusHistory.map((entry) => [entry.toStatus, entry.createdAt]));
  const isCancelled = order.status === "CANCELLED";
  const lastReached = isCancelled
    ? Math.max(0, ...order.statusHistory.map((entry) => flowIndex(entry.toStatus)))
    : flowIndex(order.status);

  return (
    <ol className="grid grid-cols-5 gap-1" aria-label="Order progress">
      {flow.map((step, index) => {
        const done = index <= lastReached;
        const current = !isCancelled && index === lastReached;
        const at = reachedAt.get(step);
        return (
          <li key={step} className="relative flex flex-col items-center gap-2 text-center">
            {index > 0 ? (
              <span
                aria-hidden="true"
                className={cn(
                  "absolute right-1/2 top-3.5 h-0.5 w-full -translate-y-1/2 rounded-full transition-colors duration-500",
                  index <= lastReached ? "bg-primary" : "bg-border"
                )}
              />
            ) : null}
            <span
              className={cn(
                "relative z-10 flex size-7 items-center justify-center rounded-full border-2 text-[11px] font-bold transition-all duration-300",
                done ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground",
                current && "ring-4 ring-primary/15"
              )}
            >
              {done ? <CheckIcon className="size-3.5" aria-hidden="true" /> : index + 1}
            </span>
            <span className="flex flex-col">
              <span className={cn("text-[11px] font-semibold", done ? "text-foreground" : "text-muted-foreground")}>
                {orderStatusLabel(step)}
              </span>
              <span className="hidden text-[10px] text-muted-foreground sm:block">
                {done && at ? `${formatDate(at)} · ${formatTime(at)}` : "\u00a0"}
              </span>
            </span>
            <span className="sr-only">{current ? "(current step)" : done ? "(completed)" : "(upcoming)"}</span>
          </li>
        );
      })}
      {isCancelled ? (
        <li className="col-span-5 mt-2 flex items-center justify-center gap-2 rounded-lg bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
          <XIcon className="size-3.5" aria-hidden="true" />
          Cancelled {order.cancelledAt ? `on ${formatDate(order.cancelledAt)} at ${formatTime(order.cancelledAt)}` : ""}
        </li>
      ) : null}
    </ol>
  );
}
