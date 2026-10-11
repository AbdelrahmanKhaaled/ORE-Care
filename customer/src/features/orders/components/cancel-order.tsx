"use client";

import { useQueryClient } from "@tanstack/react-query";
import { XCircle } from "lucide-react";
import { useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Spinner } from "@/components/ui/spinner";
import { useCancelOrder } from "@/features/orders/hooks/use-orders";
import { orderActionError } from "@/features/orders/lib/orders";
import { queryKeys } from "@/lib/query-keys";
import { notifySuccess } from "@/lib/notify";
import { isApiError } from "@/types/api-error";
import type { OrderDetail } from "@/types/order";

/** Rendered only when the backend says `canCancel`; it still has the final word on submit. */
export function CancelOrder({ order, onAnnounce }: { order: OrderDetail; onAnnounce: (message: string) => void }) {
  const client = useQueryClient();
  const cancel = useCancelOrder(order.id);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keepRef = useRef<HTMLButtonElement>(null);

  const close = () => {
    if (cancel.isPending) return;
    setOpen(false);
    setError(null);
  };

  const confirm = () => {
    if (cancel.isPending) return;
    setError(null);
    onAnnounce("Cancelling your order…");
    cancel.mutate(undefined, {
      onSuccess: () => {
        setOpen(false);
        onAnnounce(`Order #${order.orderNumber} was cancelled.`);
        notifySuccess("Order cancelled", `Order #${order.orderNumber} won't be delivered.`);
      },
      onError: (failure) => {
        const message = orderActionError(failure, "cancel");
        setError(message);
        onAnnounce(message);
        // The order moved on (or vanished) since it was loaded: show its real state.
        if (isApiError(failure) && (failure.status === 404 || failure.status === 409)) {
          void client.invalidateQueries({ queryKey: queryKeys.customer.order(order.id) });
        }
      },
    });
  };

  return (
    <>
      <Button variant="outline" block onClick={() => setOpen(true)} className="border-danger/40 text-danger hover:border-danger hover:bg-danger-soft hover:text-danger">
        <XCircle aria-hidden="true" />
        Cancel order
      </Button>
      <Modal
        open={open}
        onClose={close}
        role="alertdialog"
        labelledBy="cancel-order-title"
        describedBy="cancel-order-description"
        initialFocusRef={keepRef}
      >
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <h2 id="cancel-order-title" className="text-xl font-bold tracking-tight text-ink">
              Cancel this order?
            </h2>
            <p id="cancel-order-description" className="text-[0.9375rem] text-muted">
              Order #{order.orderNumber} will be cancelled and won&apos;t be delivered. This can&apos;t be undone.
            </p>
          </div>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button ref={keepRef} variant="secondary" onClick={close} aria-disabled={cancel.isPending || undefined}>
              Keep order
            </Button>
            <Button
              variant="danger"
              onClick={confirm}
              aria-disabled={cancel.isPending || undefined}
              aria-busy={cancel.isPending || undefined}
              className="bg-danger text-white hover:brightness-110"
            >
              {cancel.isPending ? <Spinner /> : null}
              {cancel.isPending ? "Cancelling…" : "Yes, cancel order"}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
