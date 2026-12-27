"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { confirmReceipt } from "@/services/order.service";
import { queryKeys } from "@/lib/query-keys";
import type { OrderDetail } from "@/types/order";

const dateTime = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" }).format(new Date(iso));
const dateOnly = (ymd: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${ymd}T00:00:00Z`));

/**
 * Receipt confirmation and delivery status. The backend decides availability (`canConfirmReceipt`): while the order is out for
 * delivery, or delivered and inside the 24-hour window (after which it completes automatically). Older backends without the
 * flag keep the previous rule (out for delivery only).
 */
export function ConfirmReceipt({ order }: { order: OrderDetail }) {
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => confirmReceipt(order.id),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.customer.order(order.id) }),
        client.invalidateQueries({ queryKey: queryKeys.customer.orders(), exact: false }),
        client.invalidateQueries({ queryKey: queryKeys.customer.loyalty() }),
      ]);
    },
  });
  const available = order.canConfirmReceipt ?? (order.fulfillmentType === "DELIVERY" && order.status === "OUT_FOR_DELIVERY");
  const completion = order.completion;
  const expected = order.expectedDeliveryDate ?? order.tracking?.expectedDelivery?.date ?? null;
  if (order.fulfillmentType !== "DELIVERY") return null;
  if (!available && !expected && completion?.state !== "COMPLETED") return null;
  return <div className="flex flex-col gap-2" data-testid="delivery-status">
    {expected && order.status !== "DELIVERED" && order.status !== "CANCELLED" ? (
      <p className="text-sm text-ink-soft">Expected delivery: <span className="font-semibold text-ink">{dateOnly(expected)}</span></p>
    ) : null}
    {order.tracking?.trackingNumber ? <p className="text-sm text-muted">Tracking number: {order.tracking.trackingNumber}</p> : null}
    {completion?.state === "AWAITING_CONFIRMATION" && completion.autoCompleteDueAt ? (
      <p className="text-sm text-muted">Delivered. If you do not confirm, your order completes automatically on {dateTime(completion.autoCompleteDueAt)}. You can still report a problem.</p>
    ) : null}
    {completion?.state === "COMPLETED" && completion.completedAt ? (
      <p className="text-sm text-success">Order completed on {dateTime(completion.completedAt)}.</p>
    ) : null}
    {available ? (
      <Button variant="outline" loading={mutation.isPending} disabled={mutation.isSuccess} onClick={() => mutation.mutate()}>Confirm I received my order</Button>
    ) : null}
    {mutation.error ? <Alert tone="danger">{mutation.error.message}</Alert> : null}
  </div>;
}
