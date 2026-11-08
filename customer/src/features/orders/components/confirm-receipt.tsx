"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { confirmReceipt } from "@/services/order.service";
import { queryKeys } from "@/lib/query-keys";
import type { OrderDetail } from "@/types/order";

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
  if (order.fulfillmentType !== "DELIVERY" || order.status !== "OUT_FOR_DELIVERY") return null;
  return <div className="flex flex-col gap-2">
    <Button variant="outline" loading={mutation.isPending} disabled={mutation.isSuccess} onClick={() => mutation.mutate()}>Confirm I received my order</Button>
    {mutation.error ? <Alert tone="danger">{mutation.error.message}</Alert> : null}
  </div>;
}
