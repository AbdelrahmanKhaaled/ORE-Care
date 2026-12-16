"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BrandButton } from "@/design-system/components/buttons";
import { useCan } from "@/components/shared/can";
import { formatMoney } from "@/lib/format";
import { adminKeys } from "@/lib/query-keys";
import {
  calculateShippingCost, getShippingCities, getShippingParcelTypes, getShippingRegions,
  getShippingServiceTypes, getShippingVehicleTypes, getShippingVillages,
} from "@/services/api/orders.api";
import type { OrderDetail } from "@/types/admin";
import { formFromQuote, isFormDirty, SHIPMENT_REFERENCE_HINT, toQuoteRequest, type ShipmentForm } from "../utils/shipment-quote";
import { SearchableSelect } from "./searchable-select";
import { branchLabel, useBranches } from "@/features/branches/hooks/use-branches";

const ORIGIN_STORAGE_KEY = "ore-admin:shipping-origin";
const STALE = 10 * 60_000;

function readSavedOrigin(): Partial<ShipmentForm> {
  try {
    const parsed = JSON.parse(localStorage.getItem(ORIGIN_STORAGE_KEY) ?? "null") as Partial<ShipmentForm> | null;
    return parsed ? { originBranchId: parsed.originBranchId ?? "", originRegionId: parsed.originRegionId ?? null } : {};
  } catch { return {}; }
}
function saveOrigin(form: ShipmentForm) {
  try { localStorage.setItem(ORIGIN_STORAGE_KEY, JSON.stringify({ originBranchId: form.originBranchId, originRegionId: form.originRegionId })); }
  catch { /* storage unavailable: convenience only */ }
}

const message = (error: unknown) => (error instanceof Error ? error.message : null);

export function ShipmentConfiguration({ order, onDirtyChange }: { order: OrderDetail; onDirtyChange?: (dirty: boolean) => void }) {
  const canUpdate = useCan("orders.update");
  const client = useQueryClient();
  const quote = order.shipment?.quote ?? null;
  const shipmentCreated = !!(order.shipment && (order.shipment.externalId || order.shipment.barcode || order.shipment.invoice
    || order.shipment.operationStatus !== "PENDING"));
  const editable = canUpdate && order.status === "PENDING" && !shipmentCreated
    && !(order.erpStatus && ["PROCESSING", "SUCCEEDED", "UNKNOWN"].includes(order.erpStatus.status));

  // Restores the saved quote inputs, or prefills the last origin used on this device.
  const [form, setForm] = React.useState<ShipmentForm>(() => formFromQuote(quote, readSavedOrigin(), order.shipment?.reference));
  const [errors, setErrors] = React.useState<Partial<Record<keyof ShipmentForm, string>>>({});
  const [showDetails, setShowDetails] = React.useState(() => !!(quote?.configuration?.request.weight || quote?.configuration?.request.parcelTypeId));


  const dirty = isFormDirty(form, quote, order.shipment?.reference);
  React.useEffect(() => { onDirtyChange?.(editable && dirty); }, [dirty, editable, onDirtyChange]);

  const regions = useQuery({ queryKey: ["shipping", "regions"], queryFn: getShippingRegions, enabled: editable, staleTime: STALE });
  const cities = useQuery({ queryKey: ["shipping", "cities", form.destinationRegionId], staleTime: STALE,
    queryFn: () => getShippingCities(form.destinationRegionId!), enabled: editable && !!form.destinationRegionId });
  const villages = useQuery({ queryKey: ["shipping", "villages", form.destinationCityId], staleTime: STALE,
    queryFn: () => getShippingVillages(form.destinationCityId!), enabled: editable && !!form.destinationCityId });
  const branches = useBranches({ enabled: editable });
  const parcelTypes = useQuery({ queryKey: ["shipping", "parcel-types"], queryFn: getShippingParcelTypes, enabled: editable && showDetails, staleTime: STALE });
  const serviceTypes = useQuery({ queryKey: ["shipping", "service-types"], queryFn: getShippingServiceTypes, enabled: editable && showDetails, staleTime: STALE });
  const vehicleTypes = useQuery({ queryKey: ["shipping", "vehicle-types"], queryFn: getShippingVehicleTypes, enabled: editable && showDetails, staleTime: STALE });

  const mutation = useMutation({
    mutationFn: (input: Parameters<typeof calculateShippingCost>[1]) => calculateShippingCost(order.id, input),
    onSuccess: (updated) => {
      client.setQueryData(adminKeys.orders.detail(order.id), updated);
      void client.invalidateQueries({ queryKey: ["admin", "orders"] });
      saveOrigin(form);
    },
    // A failed attempt invalidates the stored quote server side; refresh so Confirm reflects it.
    onError: () => void client.invalidateQueries({ queryKey: ["admin", "orders"] }),
  });

  const update = (patch: Partial<ShipmentForm>) => { setForm((current) => ({ ...current, ...patch })); setErrors({}); mutation.reset(); };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (mutation.isPending) return;
    const result = toQuoteRequest(form);
    if (!result.ok) { setErrors(result.errors); return; }
    mutation.mutate(result.value);
  };

  const config = quote?.configuration;
  const validQuote = quote?.status === "VALID" && order.shipment?.cost !== null && order.shipment?.cost !== undefined;
  const showQuote = validQuote && !dirty;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Select the shipping branch, the Logestechs origin and destination, and enter the shipment reference, then calculate the shipping cost.
        A current quote and a valid reference are required before confirmation; on confirmation the order is sent to INBUCO.
      </p>

      {/* Quote summary */}
      <div aria-live="polite" className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
        {mutation.isPending ? <p>Calculating shipping cost with Logestechs…</p>
          : showQuote ? (
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-muted-foreground">Shipping cost</span>
                <span className="text-2xl font-semibold tabular-nums">{formatMoney(order.shipment!.cost, quote?.currency ?? order.currency)}</span>
              </div>
              {order.shipment!.cost === 0 ? <p className="text-xs text-amber-700 dark:text-amber-400">
                Logestechs returned 0.00. Check that shipping rates are configured for this account before confirming.</p> : null}
              <p className="text-xs text-muted-foreground">
                {quote?.usable ? "The carrier's cost to the store. The customer's delivery fee was set from the shipping settings when the order was placed and does not change; that fee is what INBUCO receives as the shipping amount. Cash-on-delivery orders also get a separate 5.00 SAR COD fee on confirmation." : "This quote has expired. Recalculate before confirming."}
                {quote?.quotedAt ? ` Calculated ${new Date(quote.quotedAt).toLocaleString()}.` : ""}
              </p>
            </div>
          ) : validQuote && dirty ? <p className="text-amber-700 dark:text-amber-400">Shipment details changed. Recalculate to get a new quote; the previous quote cannot be used.</p>
          : quote?.status === "FAILED" ? <p role="alert" className="text-destructive">Last calculation failed: {quote.lastError ?? "Unknown provider error"}</p>
          : <p className="text-muted-foreground">No shipping quote yet.</p>}
        {mutation.error ? <p role="alert" className="mt-2 text-destructive">{message(mutation.error)}</p> : null}
      </div>

      {config ? (
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div><dt className="text-xs text-muted-foreground">Ships from</dt>
            <dd>{config.origin.branch ? `${config.origin.branch.name} · ` : ""}{config.origin.region.name}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Ships to</dt>
            <dd>{config.destination.village.name}, {config.destination.city.name}, {config.destination.region.name}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Shipment reference</dt>
            <dd className="font-mono">{order.shipment?.reference ?? "—"}</dd></div>
        </dl>
      ) : null}

      {order.deliveryAddress ? <p className="text-xs text-muted-foreground">
        Customer address (for reference only): {[order.deliveryAddress.street, order.deliveryAddress.areaName, order.deliveryAddress.cityName].filter(Boolean).join(", ")}
      </p> : null}

      {editable ? (
        <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
          <fieldset className="grid gap-3 sm:grid-cols-2" disabled={mutation.isPending}>
            <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Origin</legend>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Shipping branch <span aria-hidden="true" className="text-destructive">*</span></span>
              <select value={form.originBranchId} onChange={(event) => update({ originBranchId: event.target.value })} required
                aria-invalid={!!errors.originBranchId || undefined}
                disabled={branches.isPending} className="h-9 rounded-lg border border-border bg-card px-3 text-sm">
                <option value="">{branches.isPending ? "Loading…" : "Select the INBUCO branch"}</option>
                {branches.data?.filter((branch) => branch.isActive && !!branch.erpExternalId && !branch.erpExternalId.startsWith("LEGACY-")).map((branch) => <option key={branch.id} value={branch.id}>{branchLabel(branch)}{branch.address ? ` — ${branch.address}` : ""}</option>)}
              </select>
              {branches.error ? <span role="alert" className="text-xs text-destructive">{message(branches.error)}</span> : null}
              {errors.originBranchId ? <span className="text-xs text-destructive">{errors.originBranchId}</span> : null}
            </label>
            <SearchableSelect label="Origin region" required value={form.originRegionId} options={regions.data}
              loading={regions.isPending} error={message(regions.error)} invalid={errors.originRegionId}
              onChange={(originRegionId) => update({ originRegionId })} placeholder="Region of the shipping branch" />
          </fieldset>

          <fieldset className="grid gap-3 sm:grid-cols-2" disabled={mutation.isPending}>
            <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Shipment reference</legend>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Reference <span aria-hidden="true" className="text-destructive">*</span></span>
              <input value={form.shipmentReference} required maxLength={8} autoComplete="off" spellCheck={false}
                placeholder="ABCD1234" aria-describedby="shipment-reference-hint" aria-invalid={!!errors.shipmentReference || undefined}
                onChange={(event) => update({ shipmentReference: event.target.value.toUpperCase() })}
                className="h-9 rounded-lg border border-border bg-card px-3 font-mono text-sm uppercase" />
              <span id="shipment-reference-hint" className={errors.shipmentReference ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
                {errors.shipmentReference ?? SHIPMENT_REFERENCE_HINT}
              </span>
            </label>
          </fieldset>

          <fieldset className="grid gap-3 sm:grid-cols-3" disabled={mutation.isPending}>
            <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Destination</legend>
            <SearchableSelect label="Region" required value={form.destinationRegionId} options={regions.data}
              loading={regions.isPending} error={message(regions.error)} invalid={errors.destinationRegionId}
              onChange={(destinationRegionId) => update({ destinationRegionId, destinationCityId: null, destinationVillageId: null })} />
            <SearchableSelect label="City" required value={form.destinationCityId} options={cities.data}
              disabled={!form.destinationRegionId} disabledHint="Select a region first"
              loading={!!form.destinationRegionId && cities.isPending} error={message(cities.error)} invalid={errors.destinationCityId}
              onChange={(destinationCityId) => update({ destinationCityId, destinationVillageId: null })} />
            <SearchableSelect label="Village / district" required value={form.destinationVillageId} options={villages.data}
              disabled={!form.destinationCityId} disabledHint="Select a city first"
              loading={!!form.destinationCityId && villages.isPending} error={message(villages.error)} invalid={errors.destinationVillageId}
              onChange={(destinationVillageId) => update({ destinationVillageId })} />
          </fieldset>

          <div>
            <button type="button" className="text-sm font-medium text-primary underline-offset-4 hover:underline"
              aria-expanded={showDetails} onClick={() => setShowDetails((value) => !value)}>
              {showDetails ? "Hide package details" : "Add package details (optional)"}
            </button>
          </div>
          {showDetails ? (
            <fieldset className="grid gap-3 sm:grid-cols-3" disabled={mutation.isPending}>
              <legend className="sr-only">Package details</legend>
              <SearchableSelect label="Parcel type" value={form.parcelTypeId} options={parcelTypes.data}
                loading={parcelTypes.isPending} error={message(parcelTypes.error)} placeholder="Not specified"
                onChange={(parcelTypeId) => update({ parcelTypeId })} />
              {serviceTypes.data?.length ? <SearchableSelect label="Service type" value={form.serviceTypeId} options={serviceTypes.data}
                error={message(serviceTypes.error)} placeholder="Not specified" onChange={(serviceTypeId) => update({ serviceTypeId })} /> : null}
              {vehicleTypes.data?.length ? <SearchableSelect label="Vehicle type" value={form.vehicleTypeId} options={vehicleTypes.data}
                error={message(vehicleTypes.error)} placeholder="Not specified" onChange={(vehicleTypeId) => update({ vehicleTypeId })} /> : null}
              {(["weight", "length", "width", "depth"] as const).map((key) => (
                <label key={key} className="flex flex-col gap-1 text-sm">
                  <span className="font-medium capitalize">{key}{key === "weight" ? " (kg)" : " (cm)"}</span>
                  <input inputMode="decimal" value={form[key]} onChange={(event) => update({ [key]: event.target.value })}
                    aria-invalid={!!errors[key] || undefined} className="h-9 rounded-lg border border-border bg-card px-3 text-sm" />
                  {errors[key] ? <span className="text-xs text-destructive">{errors[key]}</span> : null}
                </label>
              ))}
            </fieldset>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <BrandButton type="submit" size="sm" isLoading={mutation.isPending} disabled={mutation.isPending || (validQuote && !dirty && !!quote?.usable)}>
              {validQuote ? "Recalculate shipping cost" : "Calculate shipping cost"}
            </BrandButton>
            {validQuote && !dirty && quote?.usable ? <span className="text-xs text-muted-foreground">Quote is current. Change a detail to recalculate.</span> : null}
          </div>
        </form>
      ) : !canUpdate ? null : order.status === "PENDING" ? (
        <p className="text-sm text-muted-foreground">Shipping is locked while the order is being submitted to the ERP or a shipment already exists.</p>
      ) : null}
    </div>
  );
}
