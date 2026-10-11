import { get, patch } from "./client";
import type {
  PaginatedResult,
  InventoryItem,
  ManualStockMovementType,
  StockAdjustmentResult,
  VariantMovementsResponse,
} from "@/types/admin";

export interface InventoryListQuery {
  page?: number;
  limit?: number;
  search?: string;
  /** At or below the threshold, including empty variants. */
  lowStock?: boolean;
  /** `low` = 1..threshold units, `out` = no units on hand. */
  stockStatus?: "low" | "out";
}

export interface MovementListQuery {
  page?: number;
  limit?: number;
}

export interface StockAdjustmentInput {
  /** Positive for RESTOCK/RETURN; signed, non-zero delta for ADJUSTMENT. */
  quantity: number;
  movementType: ManualStockMovementType;
  note?: string;
}

export async function getInventory(query?: InventoryListQuery): Promise<PaginatedResult<InventoryItem>> {
  return get<PaginatedResult<InventoryItem>>("/admin/inventory", query as Record<string, unknown>);
}

export async function getStockMovements(
  variantId: string,
  query?: MovementListQuery
): Promise<VariantMovementsResponse> {
  return get<VariantMovementsResponse>(`/admin/inventory/${variantId}/movements`, query as Record<string, unknown>);
}

export async function adjustStock(variantId: string, input: StockAdjustmentInput): Promise<StockAdjustmentResult> {
  return patch<StockAdjustmentResult>(`/admin/inventory/${variantId}/adjust`, input);
}
