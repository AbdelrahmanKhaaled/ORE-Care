"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { queryKeys } from "@/lib/query-keys";
import { requestReturn } from "@/services/order.service";
import type { OrderDetail } from "@/types/order";

export function RequestReturn({ order }: { order: OrderDetail }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => requestReturn(order.id, reason.trim()),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.customer.order(order.id) }),
  });
  if (order.returnRequest) return (
    <section aria-label="Return request" className="rounded-panel border border-line bg-surface p-5">
      <h2 className="font-bold text-ink">Return request</h2>
      <p className="text-sm text-muted">{order.returnRequest.status.replaceAll("_", " ")}</p>
      <p className="mt-2 text-sm">{order.returnRequest.reason}</p>
      {order.returnRequest.reviewNote ? <p className="mt-2 text-sm text-muted">{order.returnRequest.reviewNote}</p> : null}
    </section>
  );
  if (order.status !== "DELIVERED") return null;
  if (!order.canRequestReturn) return <Alert tone="info">Contact support to return this order. Its original shipment information must be verified first.</Alert>;
  if (!open) return <Button variant="outline" onClick={() => setOpen(true)}>Request Return</Button>;
  return (
    <form className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-5" onSubmit={(event) => {
      event.preventDefault();
      if (!mutation.isPending && reason.trim().length >= 3) mutation.mutate();
    }}>
      <label htmlFor={`return-reason-${order.id}`} className="font-semibold">Return reason / notes</label>
      <textarea id={`return-reason-${order.id}`} value={reason} onChange={(event) => setReason(event.target.value)}
        required minLength={3} maxLength={2000} disabled={mutation.isPending}
        className="min-h-24 rounded-field border border-line-strong p-3 focus-visible:outline-brand-500" />
      {mutation.error ? <Alert tone="danger">{mutation.error.message}</Alert> : null}
      {mutation.isSuccess ? <Alert tone="success">Return request submitted.</Alert> : null}
      <div className="flex gap-2">
        <Button type="submit" loading={mutation.isPending} disabled={reason.trim().length < 3 || mutation.isSuccess}>Submit return request</Button>
        <Button type="button" variant="ghost" disabled={mutation.isPending} onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}
