import type { InventoryItem, StockMovementType, StockStatus } from "@/types/admin";
import type { InventoryListQuery, StockAdjustmentInput } from "@/services/api/inventory.api";
import type {
  AdjustmentMode,
  InventoryFilterValues,
  InventoryStockFilter,
  ManualStockMovementType,
  StockAdjustmentFormValues,
} from "../types/inventory.types";

export const EMPTY_INVENTORY_FILTERS: InventoryFilterValues = { search: "", stock: "all" };

export function hasActiveInventoryFilters(filters: InventoryFilterValues): boolean {
  return filters.search.trim() !== "" || filters.stock !== "all";
}

export function toStockQuery(stock: InventoryStockFilter): Pick<InventoryListQuery, "stockStatus"> {
  return stock === "all" ? {} : { stockStatus: stock };
}

export const STOCK_FILTER_TABS: Array<{ value: InventoryStockFilter; label: string }> = [
  { value: "all", label: "All variants" },
  { value: "low", label: "Low stock" },
  { value: "out", label: "Out of stock" },
];

export const STOCK_STATUS_LABEL: Record<StockStatus, string> = {
  IN_STOCK: "In stock",
  LOW_STOCK: "Low stock",
  OUT_OF_STOCK: "Out of stock",
};

export const MOVEMENT_TYPE_LABEL: Record<StockMovementType, string> = {
  RESTOCK: "Restock",
  SALE: "Sale",
  RETURN: "Return",
  ADJUSTMENT: "Adjustment",
  ORDER_CANCELLED: "Order cancelled",
};

export const ADJUSTMENT_MODES: Array<{ value: AdjustmentMode; label: string; description: string }> = [
  { value: "increase", label: "Increase stock", description: "Add received or returned units" },
  { value: "decrease", label: "Decrease stock", description: "Remove damaged, expired or missing units" },
  { value: "set", label: "Adjustment", description: "Set the counted total after an audit" },
];

export const INCREASE_MOVEMENT_TYPES: Array<{ value: Extract<ManualStockMovementType, "RESTOCK" | "RETURN">; label: string }> = [
  { value: "RESTOCK", label: "Restock (supplier delivery)" },
  { value: "RETURN", label: "Customer return" },
];

export function defaultMovementType(mode: AdjustmentMode): ManualStockMovementType {
  return mode === "increase" ? "RESTOCK" : "ADJUSTMENT";
}

export function variantLabel(item: Pick<InventoryItem, "sizeValue" | "sizeUnit">): string {
  if (item.sizeValue === null) return "Standard";
  return `${item.sizeValue.toLocaleString()} ${item.sizeUnit?.toLowerCase() ?? ""}`.trim();
}

/** Signed change the adjustment applies, or null while the quantity is not a valid whole number. */
export function computeStockDelta(values: Pick<StockAdjustmentFormValues, "mode" | "quantity">, quantityOnHand: number): number | null {
  const raw = values.quantity.trim();
  if (!/^\d+$/.test(raw)) return null;
  const quantity = Number(raw);
  if (values.mode === "increase") return quantity;
  if (values.mode === "decrease") return -quantity;
  return quantity - quantityOnHand;
}

/**
 * RESTOCK and RETURN take a positive amount; ADJUSTMENT takes the signed delta,
 * so decreases and audit counts are both sent as ADJUSTMENT movements.
 */
export function toStockAdjustmentInput(
  values: StockAdjustmentFormValues,
  quantityOnHand: number
): StockAdjustmentInput | null {
  const delta = computeStockDelta(values, quantityOnHand);
  if (delta === null || delta === 0) return null;
  const note = values.note.trim();
  const movementType = values.mode === "increase" ? values.movementType : "ADJUSTMENT";
  return {
    quantity: movementType === "ADJUSTMENT" ? delta : Math.abs(delta),
    movementType,
    note: note || undefined,
  };
}

/** 0-100 fill for stock meters; a full bar is three times the alert threshold. */
export function stockLevelPercent(quantityOnHand: number, lowStockThreshold: number): number {
  const capacity = Math.max(lowStockThreshold * 3, 1);
  return Math.min(100, Math.round((Math.max(quantityOnHand, 0) / capacity) * 100));
}

export function formatDelta(delta: number): string {
  return delta > 0 ? `+${delta.toLocaleString()}` : delta.toLocaleString();
}
