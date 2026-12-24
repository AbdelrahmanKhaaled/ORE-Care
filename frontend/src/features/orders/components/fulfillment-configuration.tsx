"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { SurfaceCard } from "@/design-system/components/cards";
import { BrandButton } from "@/design-system/components/buttons";
import { useCan } from "@/components/shared/can";
import { savePickup } from "@/services/api/orders.api";
import { branchLabel, useBranches } from "@/features/branches/hooks/use-branches";
import type { OrderDetail } from "@/types/admin";
import { ShipmentStatusPanel } from "./shipment-status-panel";

/**
 * Pickup branch selection, plus the ERP / return state and the optional carrier shipment of an order.
 *
 * Delivery orders need no shipment configuration to be confirmed: the shipping fee was priced from the shipping settings
 * when the order was placed and the destination (with the SPL short address) is the stored delivery address. The
 * Logestechs panel only appears once a carrier shipment exists. With nothing to show, no card is rendered.
 */
export function FulfillmentConfiguration({ order }: { order: OrderDetail }) {
  const canUpdate = useCan("orders.update");
  const [branchId, setBranchId] = useState(order.pickup?.branchId ?? "");
  const [readyAt, setReadyAt] = useState("");
  const client = useQueryClient();
  // ERP branches from INBUCO; only active ones can take a pickup.
  const branches = useBranches({ enabled: order.fulfillmentType === "PICKUP" && order.status === "PENDING" && canUpdate });
  const activeBranches = branches.data?.filter((branch) => branch.isActive) ?? [];
  const mutation = useMutation({
    mutationFn: () => savePickup(order.id, branchId, readyAt ? new Date(readyAt).toISOString() : undefined),
    onSuccess: () => client.invalidateQueries({ queryKey: ["admin", "orders"] }),
  });
  const isPickup = order.fulfillmentType === "PICKUP";
  const showCarrier = !isPickup && !!order.shipment && order.status !== "PENDING";
  if (!isPickup && !showCarrier && !order.erpStatus && !order.returnRequest) return null;
  return <SurfaceCard className="flex flex-col gap-3">
    <h2 className="text-sm font-semibold">{isPickup ? "Pickup branch" : "Delivery fulfilment"}</h2>
    {isPickup ? <>
      {order.pickup ? <p className="text-sm">{order.pickup.branchName} · {order.pickup.branch?.fullAddress ?? order.pickup.branchAddress}<br />Collection code: {order.pickup.pickupCode}</p> : <p className="text-sm text-muted-foreground">Select the collection branch before confirming.</p>}
      {order.status === "PENDING" && canUpdate ? <form className="flex flex-col gap-3" onSubmit={(event) => {
        event.preventDefault(); if (!mutation.isPending && branchId) mutation.mutate();
      }}>
        <label className="flex flex-col gap-1 text-sm">Collection branch
          <select value={branchId} onChange={(event) => setBranchId(event.target.value)} required disabled={mutation.isPending || branches.isPending}
            className="rounded-md border border-border bg-background p-2">
            <option value="">Select branch</option>
            {activeBranches.map((branch) => <option key={branch.id} value={branch.id}>{branchLabel(branch)}{branch.address ? ` — ${branch.address}` : ""}{branch.isDefault ? " (default)" : ""}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">Expected pickup date/time (optional)
          <input type="datetime-local" value={readyAt} onChange={(event) => setReadyAt(event.target.value)} className="rounded-md border border-border p-2" />
        </label>
        <BrandButton type="submit" size="sm" disabled={!branchId || mutation.isPending} isLoading={mutation.isPending}>Save pickup information</BrandButton>
        {mutation.error || branches.error ? <p role="alert" className="text-sm text-destructive">{(mutation.error ?? branches.error)?.message}</p> : null}
        {mutation.isSuccess ? <p role="status" className="text-sm">Pickup information saved.</p> : null}
      </form> : null}
    </> : showCarrier ? <ShipmentStatusPanel order={order} /> : null}
    {order.erpStatus ? <p className="text-sm">ERP: {order.erpStatus.status}{order.erpStatus.providerStatus ? ` (INBUCO: ${order.erpStatus.providerStatus})` : ""} · Attempts: {order.erpStatus.attempts}{order.erpStatus.cancelStatus ? ` · INBUCO cancellation: ${order.erpStatus.cancelStatus}` : ""}{order.erpStatus.cancelLastError ? <span role="alert" className="block text-destructive">{order.erpStatus.cancelLastError}</span> : null}{order.erpStatus.lastError ? <span role="alert" className="block text-destructive">{order.erpStatus.lastError}</span> : null}</p> : null}
    {order.returnRequest ? <p className="text-sm">Return: {order.returnRequest.status}<br />{order.returnRequest.reason}</p> : null}
  </SurfaceCard>;
}
