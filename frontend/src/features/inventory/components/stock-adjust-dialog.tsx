"use client";

import * as React from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertTriangleIcon,
  ArrowRightIcon,
  ClipboardCheckIcon,
  MinusCircleIcon,
  PlusCircleIcon,
  type LucideIcon,
} from "lucide-react";
import { ModalDialog } from "@/design-system/components/modals";
import { BrandButton } from "@/design-system/components/buttons";
import { FormField, describedBy, fieldClass } from "@/components/shared/form-fields";
import { ProductThumbnail } from "@/features/products/components/product-thumbnail";
import { applyApiFieldErrors } from "@/lib/form-errors";
import { cn } from "@/lib/utils";
import type { InventoryItem } from "@/types/admin";
import { useAdjustStock } from "../hooks/use-adjust-stock";
import { STOCK_NOTE_MAX, createStockAdjustmentSchema } from "../schemas/inventory.schema";
import type { AdjustmentMode, StockAdjustmentFormValues } from "../types/inventory.types";
import {
  ADJUSTMENT_MODES,
  INCREASE_MOVEMENT_TYPES,
  computeStockDelta,
  defaultMovementType,
  formatDelta,
  toStockAdjustmentInput,
  variantLabel,
} from "../utils/inventory-stock";
import { MovementTypeBadge } from "./inventory-badges";

const MODE_ICON: Record<AdjustmentMode, LucideIcon> = {
  increase: PlusCircleIcon,
  decrease: MinusCircleIcon,
  set: ClipboardCheckIcon,
};

const QUANTITY_COPY: Record<AdjustmentMode, { label: string; hint: string; placeholder: string }> = {
  increase: { label: "Units to add", hint: "Whole number of units received.", placeholder: "e.g. 24" },
  decrease: { label: "Units to remove", hint: "Whole number of units leaving stock.", placeholder: "e.g. 3" },
  set: { label: "Counted stock", hint: "The exact number of units physically on hand.", placeholder: "e.g. 40" },
};

interface StockAdjustDialogProps {
  item: InventoryItem | null;
  onClose: () => void;
}

export function StockAdjustDialog({ item, onClose }: StockAdjustDialogProps) {
  if (!item) return null;
  return <StockAdjustForm key={item.variantId} item={item} onClose={onClose} />;
}

function StockAdjustForm({ item, onClose }: { item: InventoryItem; onClose: () => void }) {
  const mutation = useAdjustStock();
  const [confirming, setConfirming] = React.useState<StockAdjustmentFormValues | null>(null);
  const formId = `stock-adjust-${item.variantId}`;
  const schema = React.useMemo(() => createStockAdjustmentSchema(item.quantityOnHand), [item.quantityOnHand]);

  const {
    register,
    handleSubmit,
    setValue,
    setError,
    clearErrors,
    control,
    formState: { errors },
  } = useForm<StockAdjustmentFormValues>({
    resolver: zodResolver(schema),
    defaultValues: { mode: "increase", movementType: "RESTOCK", quantity: "", note: "" },
  });

  const [mode, quantity, note] = useWatch({ control, name: ["mode", "quantity", "note"] });
  const delta = computeStockDelta({ mode, quantity }, item.quantityOnHand);
  const resulting = delta === null ? null : item.quantityOnHand + delta;
  const noteLength = note?.length ?? 0;
  const copy = QUANTITY_COPY[mode];

  function close() {
    if (!mutation.isPending) onClose();
  }

  function selectMode(next: AdjustmentMode) {
    setValue("mode", next);
    setValue("movementType", defaultMovementType(next));
    clearErrors(["quantity", "movementType"]);
  }

  const onReview = handleSubmit((values) => setConfirming(values));

  function onConfirm() {
    if (!confirming) return;
    const input = toStockAdjustmentInput(confirming, item.quantityOnHand);
    if (!input) {
      setConfirming(null);
      return;
    }
    mutation.mutate(
      { variantId: item.variantId, sku: item.sku, input },
      {
        onSuccess: onClose,
        onError: (error) => {
          if (applyApiFieldErrors(error, setError, ["quantity", "note", "movementType"])) setConfirming(null);
        },
      }
    );
  }

  const header = (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-muted/30 p-3">
      <ProductThumbnail src={item.product.imageUrl} alt={item.product.name} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-semibold text-foreground">{item.product.name}</p>
        <p className="truncate text-[11px] text-muted-foreground">
          <span className="font-mono">{item.sku}</span> · {variantLabel(item)}
        </p>
      </div>
      <div className="text-right">
        <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">On hand</span>
        <span className="font-mono text-sm font-bold tabular-nums text-foreground">
          {item.quantityOnHand.toLocaleString()}
        </span>
      </div>
    </div>
  );

  if (confirming) {
    const input = toStockAdjustmentInput(confirming, item.quantityOnHand);
    const confirmedDelta = computeStockDelta(confirming, item.quantityOnHand) ?? 0;
    const after = item.quantityOnHand + confirmedDelta;
    const becomesLow = after > 0 && after <= item.lowStockThreshold;

    return (
      <ModalDialog
        isOpen
        onClose={close}
        title="Confirm stock adjustment"
        description="Review the change before it is recorded in the movement history."
        footer={
          <>
            <BrandButton variant="outline" size="sm" onClick={() => setConfirming(null)} disabled={mutation.isPending}>
              Back
            </BrandButton>
            <BrandButton
              variant={confirmedDelta < 0 ? "destructive" : "primary"}
              size="sm"
              onClick={onConfirm}
              isLoading={mutation.isPending}
              autoFocus
            >
              Confirm adjustment
            </BrandButton>
          </>
        }
      >
        <div className="flex flex-col gap-4 animate-in fade-in slide-in-from-right-2 duration-200">
          {header}

          <dl className="grid grid-cols-2 gap-3 text-xs">
            <div className="flex flex-col gap-1 rounded-xl border border-border p-3">
              <dt className="text-[11px] text-muted-foreground">Movement type</dt>
              <dd>{input ? <MovementTypeBadge type={input.movementType} /> : "—"}</dd>
            </div>
            <div className="flex flex-col gap-1 rounded-xl border border-border p-3">
              <dt className="text-[11px] text-muted-foreground">Change</dt>
              <dd
                className={cn(
                  "font-mono text-base font-bold tabular-nums",
                  confirmedDelta > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400"
                )}
              >
                {formatDelta(confirmedDelta)} units
              </dd>
            </div>
          </dl>

          <div
            className="flex items-center justify-between rounded-xl bg-primary/5 p-4"
            aria-label={`Stock goes from ${item.quantityOnHand} to ${after} units`}
          >
            <div>
              <span className="block text-[11px] text-muted-foreground">Current</span>
              <span className="font-mono text-lg font-bold tabular-nums text-foreground">
                {item.quantityOnHand.toLocaleString()}
              </span>
            </div>
            <ArrowRightIcon className="size-4 text-primary" aria-hidden="true" />
            <div className="text-right">
              <span className="block text-[11px] text-muted-foreground">After adjustment</span>
              <span className="font-mono text-lg font-bold tabular-nums text-primary">{after.toLocaleString()}</span>
            </div>
          </div>

          {confirming.note.trim() ? (
            <div className="rounded-lg bg-muted/60 px-3 py-2 text-xs leading-relaxed text-foreground/85">
              <span className="mb-0.5 block text-[11px] font-semibold text-muted-foreground">Note</span>
              {confirming.note.trim()}
            </div>
          ) : null}

          {after === 0 || becomesLow ? (
            <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-xs leading-relaxed text-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
              <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              {after === 0
                ? "This variant will be out of stock and unavailable to customers."
                : `Stock will be at or below the low-stock threshold of ${item.lowStockThreshold} units.`}
            </p>
          ) : null}
        </div>
      </ModalDialog>
    );
  }

  return (
    <ModalDialog
      isOpen
      onClose={close}
      title="Adjust stock"
      description="Every change is recorded with your name in the movement history."
      maxWidth="lg"
      footer={
        <>
          <BrandButton variant="outline" size="sm" onClick={close}>
            Cancel
          </BrandButton>
          <BrandButton type="submit" form={formId} variant="primary" size="sm">
            Review adjustment
          </BrandButton>
        </>
      }
    >
      <form id={formId} onSubmit={onReview} noValidate className="flex flex-col gap-5">
        {header}

        <div role="radiogroup" aria-label="Adjustment type" className="grid gap-2 sm:grid-cols-3">
          {ADJUSTMENT_MODES.map((option) => {
            const Icon = MODE_ICON[option.value];
            const isActive = mode === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={isActive}
                onClick={() => selectMode(option.value)}
                className={cn(
                  "flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isActive
                    ? "border-primary bg-primary/5 shadow-xs ring-1 ring-primary/30"
                    : "border-border bg-card hover:border-primary/30 hover:bg-muted/40"
                )}
              >
                <Icon className={cn("size-4", isActive ? "text-primary" : "text-muted-foreground")} aria-hidden="true" />
                <span className="text-xs font-semibold text-foreground">{option.label}</span>
                <span className="text-[11px] leading-snug text-muted-foreground">{option.description}</span>
              </button>
            );
          })}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            id={`${formId}-type`}
            label="Movement type"
            hint={mode === "increase" ? "Why the units are coming in." : "Removals and counts are logged as adjustments."}
            error={errors.movementType?.message}
          >
            {mode === "increase" ? (
              <select
                {...register("movementType")}
                {...describedBy(`${formId}-type`, errors.movementType?.message, "Why the units are coming in.")}
                className={fieldClass}
              >
                {INCREASE_MOVEMENT_TYPES.map((type) => (
                  <option key={type.value} value={type.value}>
                    {type.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id={`${formId}-type`}
                value="Adjustment"
                readOnly
                aria-readonly="true"
                className={cn(fieldClass, "cursor-default bg-muted/50 text-muted-foreground")}
              />
            )}
          </FormField>

          <FormField id={`${formId}-quantity`} label={copy.label} required hint={copy.hint} error={errors.quantity?.message}>
            <input
              {...register("quantity")}
              {...describedBy(`${formId}-quantity`, errors.quantity?.message, copy.hint)}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              placeholder={copy.placeholder}
              className={cn(fieldClass, "font-mono")}
            />
          </FormField>
        </div>

        <div
          className={cn(
            "flex items-center justify-between rounded-xl border p-3.5 transition-colors",
            resulting !== null && resulting < 0
              ? "border-destructive/40 bg-destructive/5"
              : "border-border bg-muted/30"
          )}
          aria-live="polite"
        >
          <div>
            <span className="block text-[11px] text-muted-foreground">Current</span>
            <span className="font-mono text-base font-bold tabular-nums text-foreground">
              {item.quantityOnHand.toLocaleString()}
            </span>
          </div>
          <div className="flex flex-col items-center gap-0.5">
            <ArrowRightIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
            {delta !== null && delta !== 0 ? (
              <span
                className={cn(
                  "font-mono text-[11px] font-semibold tabular-nums",
                  delta > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400"
                )}
              >
                {formatDelta(delta)}
              </span>
            ) : null}
          </div>
          <div className="text-right">
            <span className="block text-[11px] text-muted-foreground">Resulting</span>
            <span
              className={cn(
                "font-mono text-base font-bold tabular-nums",
                resulting !== null && resulting < 0 ? "text-destructive" : "text-primary"
              )}
            >
              {resulting === null ? "—" : resulting.toLocaleString()}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <FormField
            id={`${formId}-note`}
            label="Note"
            hint="Optional, e.g. supplier invoice or audit reference."
            error={errors.note?.message}
          >
            <textarea
              {...register("note")}
              {...describedBy(`${formId}-note`, errors.note?.message, "Optional, e.g. supplier invoice or audit reference.")}
              rows={3}
              placeholder="e.g. Received shipment lot #908"
              className={cn(fieldClass, "resize-none")}
            />
          </FormField>
          <span
            className={cn(
              "self-end text-[10px] tabular-nums text-muted-foreground",
              noteLength > STOCK_NOTE_MAX && "font-semibold text-destructive"
            )}
          >
            {noteLength}/{STOCK_NOTE_MAX}
          </span>
        </div>
      </form>
    </ModalDialog>
  );
}
