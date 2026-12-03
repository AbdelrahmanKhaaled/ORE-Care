"use client";

import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BrandButton } from "@/design-system/components/buttons";
import { useCan } from "@/components/shared/can";
import { adminKeys } from "@/lib/query-keys";
import { cancelShipment, createShipment, linkShipment, syncShipmentStatus } from "@/services/api/orders.api";
import type { OrderDetail } from "@/types/admin";

type Action = "create" | "sync" | "cancel" | "link";
type LinkField = "barcode" | "id" | "invoice";
const LINK_FIELDS: Array<[LinkField, string]> = [["barcode", "Barcode"], ["id", "Package ID"], ["invoice", "Invoice"]];

/**
 * Logestechs shipment state of a delivery order: identifiers, the provider status, provider errors and the actions the
 * lifecycle allows. All calls go to the ORE CARE backend; the provider key never reaches the browser.
 */
export function ShipmentStatusPanel({ order }: { order: OrderDetail }) {
  const canUpdate = useCan("orders.update");
  const client = useQueryClient();
  const shipment = order.shipment;
  const [link, setLink] = React.useState<{ field: LinkField; value: string }>({ field: "barcode", value: "" });
  const mutation = useMutation({
    mutationFn: ({ action }: { action: Action }) => {
      if (action === "create") return createShipment(order.id);
      if (action === "sync") return syncShipmentStatus(order.id);
      if (action === "cancel") return cancelShipment(order.id);
      return linkShipment(order.id, { [link.field]: link.value.trim() });
    },
    onSuccess: (updated) => client.setQueryData(adminKeys.orders.detail(order.id), updated),
    onSettled: () => void client.invalidateQueries({ queryKey: ["admin", "orders"] }),
  });
  if (!shipment || order.fulfillmentType !== "DELIVERY" || order.status === "PENDING") return null;

  const hasPackage = shipment.operationStatus === "SUCCEEDED" && !!(shipment.externalId || shipment.barcode || shipment.invoice);
  const cancelled = shipment.cancelStatus === "SUCCEEDED";
  const needsLink = shipment.operationStatus === "UNKNOWN" || shipment.operationStatus === "FAILED";
  const canCreate = canUpdate && order.status === "PREPARING" && !hasPackage && ["PENDING", "FAILED"].includes(shipment.operationStatus);
  const busy = mutation.isPending;
  const running = (action: Action) => busy && mutation.variables?.action === action;
  const run = (action: Action) => { if (!busy) mutation.mutate({ action }); };

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3 text-sm" aria-live="polite">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Logestechs shipment</h3>
      {hasPackage ? (
        <dl className="grid gap-2 sm:grid-cols-2">
          {shipment.barcode ? <div><dt className="text-xs text-muted-foreground">Barcode</dt><dd className="font-mono">{shipment.barcode}</dd></div> : null}
          {shipment.externalId ? <div><dt className="text-xs text-muted-foreground">Package ID</dt><dd className="font-mono">{shipment.externalId}</dd></div> : null}
          {shipment.invoice ? <div><dt className="text-xs text-muted-foreground">Invoice</dt><dd className="font-mono">{shipment.invoice}</dd></div> : null}
          <div><dt className="text-xs text-muted-foreground">Provider status</dt><dd>{shipment.providerStatus ?? "Not synchronized yet"}</dd></div>
          {shipment.statusSyncedAt ? <div><dt className="text-xs text-muted-foreground">Last synchronized</dt><dd>{new Date(shipment.statusSyncedAt).toLocaleString()}</dd></div> : null}
          {shipment.cod !== null ? <div><dt className="text-xs text-muted-foreground">Cash to collect</dt><dd>{shipment.cod.toFixed(2)}</dd></div> : null}
        </dl>
      ) : shipment.operationStatus === "UNKNOWN" ? (
        <p role="alert" className="text-amber-700 dark:text-amber-400">
          The outcome of the last creation attempt is unknown. A package may already exist at Logestechs, so creation is blocked. Find it in Logestechs and link it below.
        </p>
      ) : shipment.operationStatus === "PROCESSING" ? <p>Creating the shipment at Logestechs…</p>
        : <p className="text-muted-foreground">{order.status === "PREPARING" ? "No shipment yet." : "The shipment is created automatically once INBUCO confirms the order."}</p>}
      {cancelled ? <p>Logestechs shipment cancelled{shipment.cancelledAt ? ` ${new Date(shipment.cancelledAt).toLocaleString()}` : ""}.</p> : null}
      {shipment.lastError && !hasPackage ? <p role="alert" className="text-destructive">{shipment.lastError}</p> : null}
      {shipment.cancelLastError && !cancelled ? <p role="alert" className="text-destructive">Cancellation: {shipment.cancelLastError}</p> : null}
      {mutation.error ? <p role="alert" className="text-destructive">{mutation.error.message}</p> : null}

      {canUpdate ? (
        <div className="flex flex-wrap items-center gap-2">
          {canCreate ? <BrandButton size="sm" isLoading={running("create")} disabled={busy} onClick={() => run("create")}>
            {shipment.operationStatus === "FAILED" ? "Retry shipment creation" : "Create shipment"}</BrandButton> : null}
          {hasPackage && !cancelled ? <BrandButton size="sm" variant="secondary" isLoading={running("sync")} disabled={busy} onClick={() => run("sync")}>
            Refresh status</BrandButton> : null}
          {hasPackage && !cancelled && ["CONFIRMED", "PREPARING"].includes(order.status) ? (
            <BrandButton size="sm" variant="secondary" isLoading={running("cancel")} disabled={busy} onClick={() => run("cancel")}>
              Cancel Logestechs shipment</BrandButton>) : null}
        </div>
      ) : null}

      {canUpdate && needsLink && order.status === "PREPARING" && !hasPackage ? (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); if (link.value.trim()) run("link"); }}>
          <label className="flex flex-col gap-1 text-xs">Identifier
            <select value={link.field} onChange={(event) => setLink({ ...link, field: event.target.value as LinkField })} className="h-9 rounded-lg border border-border bg-card px-2 text-sm">
              {LINK_FIELDS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <input aria-label="Logestechs identifier" value={link.value} onChange={(event) => setLink({ ...link, value: event.target.value })}
            className="h-9 rounded-lg border border-border bg-card px-3 font-mono text-sm" />
          <BrandButton type="submit" size="sm" variant="secondary" disabled={busy || !link.value.trim()}>Link existing package</BrandButton>
        </form>
      ) : null}
    </div>
  );
}
