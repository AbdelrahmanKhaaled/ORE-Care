"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { get, patch, post } from "@/services/api/client";
import { PageHeader } from "@/components/shared/page-header";
import { useCan } from "@/components/shared/can";
import { SurfaceCard } from "@/design-system/components/cards";
import { BrandButton } from "@/design-system/components/buttons";

interface ReturnRequest {
  id: string; reason: string; status: string; reviewNote: string | null; lastError: string | null;
  order: { id: string; orderNumber: string; customerName: string; customerPhone: string;
    items: Array<{ id: string; productName: string; quantity: number }> };
}

function ReturnCard({ request }: { request: ReturnRequest }) {
  const [note, setNote] = useState("");
  const client = useQueryClient();
  const canUpdate = useCan("orders.update");
  const mutation = useMutation({
    mutationFn: (status: "APPROVED" | "REJECTED" | "SHIPMENT" | "RETURNED" | "COMPLETED") => status === "SHIPMENT"
      ? post(`/orders/admin/return-requests/${request.id}/shipment`)
      : status === "RETURNED" || status === "COMPLETED" ? patch(`/orders/admin/return-requests/${request.id}/status`, { status })
      : patch(`/orders/admin/return-requests/${request.id}`, { status, note: note.trim() || undefined }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["return-requests"] }),
  });
  return <SurfaceCard className="flex flex-col gap-3">
    <div className="flex flex-wrap justify-between gap-2"><Link className="font-semibold underline" href={`/orders/${request.order.id}`}>{request.order.orderNumber}</Link><span className="text-sm">{request.status.replaceAll("_", " ")}</span></div>
    <p className="text-sm">{request.order.customerName} · {request.order.customerPhone}</p>
    <ul className="text-sm">{request.order.items.map((item) => <li key={item.id}>{item.quantity} × {item.productName}</li>)}</ul>
    <p className="text-sm whitespace-pre-wrap">Reason: {request.reason}</p>
    {request.reviewNote ? <p className="text-sm">Review: {request.reviewNote}</p> : null}
    {request.status === "PENDING" && canUpdate ? <>
      <label className="flex flex-col gap-1 text-sm">Review notes (optional)<textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={2000} className="rounded-md border border-border p-2" /></label>
      <div className="flex gap-2"><BrandButton size="sm" disabled={mutation.isPending} onClick={() => mutation.mutate("APPROVED")}>Approve</BrandButton>
        <BrandButton size="sm" variant="dangerOutline" disabled={mutation.isPending} onClick={() => mutation.mutate("REJECTED")}>Reject</BrandButton></div>
    </> : null}
    {request.status === "APPROVED" && canUpdate ? <BrandButton size="sm" variant="outline" disabled={mutation.isPending} onClick={() => mutation.mutate("SHIPMENT")}>Initiate return shipment</BrandButton> : null}
    {request.status === "RETURN_IN_PROGRESS" && canUpdate ? <BrandButton size="sm" disabled={mutation.isPending} onClick={() => mutation.mutate("RETURNED")}>Confirm goods received</BrandButton> : null}
    {request.status === "RETURNED" && canUpdate ? <BrandButton size="sm" disabled={mutation.isPending} onClick={() => mutation.mutate("COMPLETED")}>Complete request</BrandButton> : null}
    {mutation.error || request.lastError ? <p role="alert" className="text-sm text-destructive">{mutation.error?.message ?? request.lastError}</p> : null}
  </SurfaceCard>;
}

export function ReturnRequestsView() {
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: ["return-requests", page],
    queryFn: () => get<{ items: ReturnRequest[]; pagination: { totalPages: number } }>("/orders/admin/return-requests", { page, limit: 20 }) });
  return <div className="flex flex-col gap-6">
    <PageHeader title="Return Requests" description="Review customer returns and track their progress." />
    {query.isPending ? <p role="status">Loading return requests…</p> : query.error ? <div role="alert"><p>{query.error.message}</p><BrandButton variant="outline" size="sm" onClick={() => void query.refetch()}>Retry</BrandButton></div>
      : query.data?.items.length ? query.data.items.map((request) => <ReturnCard key={request.id} request={request} />) : <p>No return requests.</p>}
    <div className="flex items-center gap-3"><BrandButton size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</BrandButton>
      <span className="text-sm">Page {page}</span><BrandButton size="sm" variant="outline" disabled={!query.data || page >= query.data.pagination.totalPages} onClick={() => setPage((value) => value + 1)}>Next</BrandButton></div>
  </div>;
}
