import type { ManualStockMovementType, StockMovementType, StockStatus } from "@/types/admin";

export type { ManualStockMovementType, StockMovementType, StockStatus };

export type InventoryStockFilter = "all" | "low" | "out";

export interface InventoryFilterValues {
  search: string;
  stock: InventoryStockFilter;
}

/**
 * How the admin wants to change stock:
 * - `increase` adds received or returned units (RESTOCK / RETURN)
 * - `decrease` removes damaged, expired or missing units (ADJUSTMENT, negative)
 * - `set` records a physical count as the new on-hand total (ADJUSTMENT, signed)
 */
export type AdjustmentMode = "increase" | "decrease" | "set";

export interface StockAdjustmentFormValues {
  mode: AdjustmentMode;
  movementType: ManualStockMovementType;
  /** Raw input text, validated as a whole number by the schema. */
  quantity: string;
  note: string;
}
