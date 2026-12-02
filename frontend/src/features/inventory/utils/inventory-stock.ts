import type { StockMovementType, StockStatus } from "@/types/admin";
import type { InventoryListQuery } from "@/services/api/inventory.api";
import type { InventoryFilterValues, InventoryStockFilter } from "../types/inventory.types";

export const EMPTY_INVENTORY_FILTERS: InventoryFilterValues = { search: "", stock: "all" };

export function hasActiveInventoryFilters(filters: InventoryFilterValues): boolean {
  return filters.search.trim() !== "" || filters.stock !== "all";
}

export function toStockQuery(stock: InventoryStockFilter): Pick<InventoryListQuery, "stockStatus"> {
  return stock === "all" ? {} : { stockStatus: stock };
}

export const STOCK_FILTER_TABS: Array<{ value: InventoryStockFilter; label: string }> = [
  { value: "all", label: "All products" },
  { value: "low", label: "Low stock" },
  { value: "out", label: "Out of stock" },
];

export const STOCK_STATUS_LABEL: Record<StockStatus, string> = {
  IN_STOCK: "In stock",
  LOW_STOCK: "Low stock",
  OUT_OF_STOCK: "Out of stock",
};

/** Only SALE and ORDER_CANCELLED are created now; the other types label legacy rows. */
export const MOVEMENT_TYPE_LABEL: Record<StockMovementType, string> = {
  SALE: "Reserved (order)",
  ORDER_CANCELLED: "Released (cancelled)",
  RESTOCK: "Restock (legacy)",
  ADJUSTMENT: "Adjustment (legacy)",
  RETURN: "Return (legacy)",
};

/** 0-100 fill for stock meters; a full bar is three times the alert threshold. */
export function stockLevelPercent(quantity: number, lowStockThreshold: number): number {
  const capacity = Math.max(lowStockThreshold * 3, 1);
  return Math.min(100, Math.round((Math.max(quantity, 0) / capacity) * 100));
}

export function formatDelta(delta: number): string {
  return delta > 0 ? `+${delta.toLocaleString()}` : delta.toLocaleString();
}
