"use client";

import * as React from "react";
import { ModalDialog } from "@/design-system/components/modals";
import { BrandButton } from "@/design-system/components/buttons";
import { useAdjustStock } from "../hooks/use-inventory";
import type { InventoryItem, ManualStockMovementType } from "@/types/admin";

const fieldClass =
  "w-full rounded-lg border border-border bg-card px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30";
const labelClass = "mb-1 block font-semibold text-foreground";

const MOVEMENT_HINTS: Record<ManualStockMovementType, string> = {
  RESTOCK: "Adds received units to stock.",
  RETURN: "Adds units returned by a customer.",
  ADJUSTMENT: "Corrects stock after an audit. Use a negative number to remove units.",
};

interface StockAdjustModalProps {
  item: InventoryItem | null;
  onClose: () => void;
}

export function StockAdjustModal({ item, onClose }: StockAdjustModalProps) {
  if (!item) return null;
  return <StockAdjustForm key={item.variantId} item={item} onClose={onClose} />;
}

function StockAdjustForm({ item, onClose }: { item: InventoryItem; onClose: () => void }) {
  const adjustMutation = useAdjustStock();

  const [quantity, setQuantity] = React.useState("10");
  const [movementType, setMovementType] = React.useState<ManualStockMovementType>("RESTOCK");
  const [note, setNote] = React.useState("");

  const parsed = Number.parseInt(quantity, 10);
  const signedQuantity = Number.isFinite(parsed) ? parsed : 0;
  const allowsNegative = movementType === "ADJUSTMENT";
  const isValid = signedQuantity !== 0 && (allowsNegative || signedQuantity > 0);
  const newBalance = item.quantityOnHand + signedQuantity;
  const wouldGoNegative = newBalance < 0;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isValid || wouldGoNegative) return;

    adjustMutation.mutate(
      {
        variantId: item.variantId,
        input: { quantity: signedQuantity, movementType, note: note.trim() || undefined },
      },
      { onSuccess: onClose },
    );
  }

  return (
    <ModalDialog
      isOpen
      onClose={onClose}
      title={`Adjust stock · ${item.sku}`}
      description={item.product.name}
      footer={
        <>
          <BrandButton variant="outline" size="sm" onClick={onClose}>
            Cancel
          </BrandButton>
          <BrandButton
            variant="primary"
            size="sm"
            type="submit"
            form="adjust-form"
            isLoading={adjustMutation.isPending}
            disabled={!isValid || wouldGoNegative}
          >
            Apply adjustment
          </BrandButton>
        </>
      }
    >
      <form id="adjust-form" onSubmit={handleSubmit} className="space-y-4 text-xs">
        <div
          className="flex items-center justify-between rounded-xl border border-border bg-muted/40 p-3.5"
          aria-live="polite"
        >
          <div>
            <span className="block text-[11px] text-muted-foreground">Current balance</span>
            <span className="font-mono text-base font-bold text-foreground">{item.quantityOnHand} units</span>
          </div>
          <span className="text-sm text-muted-foreground" aria-hidden="true">→</span>
          <div className="text-right">
            <span className="block text-[11px] text-muted-foreground">Resulting balance</span>
            <span className={`font-mono text-base font-bold ${wouldGoNegative ? "text-destructive" : "text-primary"}`}>
              {newBalance} units
            </span>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="adjust-type" className={labelClass}>
              Movement type
            </label>
            <select
              id="adjust-type"
              value={movementType}
              onChange={(e) => setMovementType(e.target.value as ManualStockMovementType)}
              className={fieldClass}
              aria-describedby="adjust-type-hint"
            >
              <option value="RESTOCK">Restock</option>
              <option value="RETURN">Customer return</option>
              <option value="ADJUSTMENT">Audit adjustment</option>
            </select>
            <p id="adjust-type-hint" className="mt-1 text-[11px] text-muted-foreground">
              {MOVEMENT_HINTS[movementType]}
            </p>
          </div>

          <div>
            <label htmlFor="adjust-quantity" className={labelClass}>
              Quantity *
            </label>
            <input
              id="adjust-quantity"
              type="number"
              inputMode="numeric"
              step={1}
              min={allowsNegative ? undefined : 1}
              required
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              placeholder={allowsNegative ? "e.g. 20 or -5" : "e.g. 20"}
              className={`${fieldClass} font-mono`}
              aria-invalid={!isValid || wouldGoNegative}
            />
            {wouldGoNegative ? (
              <p className="mt-1 text-[11px] font-medium text-destructive">Stock cannot go below zero.</p>
            ) : null}
          </div>
        </div>

        <div>
          <label htmlFor="adjust-note" className={labelClass}>
            Note
          </label>
          <textarea
            id="adjust-note"
            rows={2}
            maxLength={255}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional, e.g. Received shipment lot #908"
            className={fieldClass}
          />
        </div>
      </form>
    </ModalDialog>
  );
}
