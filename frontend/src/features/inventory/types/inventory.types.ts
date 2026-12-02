import type { StockMovementType, StockStatus } from "@/types/admin";

export type { StockMovementType, StockStatus };

export type InventoryStockFilter = "all" | "low" | "out";

export interface InventoryFilterValues {
  search: string;
  stock: InventoryStockFilter;
}
