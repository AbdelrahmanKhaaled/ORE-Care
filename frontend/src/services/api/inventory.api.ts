import { get, patch } from "./client";
import type {
  PaginatedResult,
  InventoryItem,
  ManualStockMovementType,
  StockAdjustmentResult,
  StockMovement,
} from "@/types/admin";

export interface InventoryListQuery {
  page?: number;
  limit?: number;
  search?: string;
  lowStock?: boolean;
}

export interface StockAdjustmentInput {
  quantity: number;
  movementType: ManualStockMovementType;
  note?: string;
}

export async function getInventory(query?: InventoryListQuery): Promise<PaginatedResult<InventoryItem>> {
  return get<PaginatedResult<InventoryItem>>("/admin/inventory", query as Record<string, unknown>);
}

export async function getStockMovements(
  variantId: string,
  query?: { page?: number; limit?: number }
): Promise<PaginatedResult<StockMovement>> {
  return get<PaginatedResult<StockMovement>>(`/admin/inventory/${variantId}/movements`, query as Record<string, unknown>);
}

export async function adjustStock(variantId: string, input: StockAdjustmentInput): Promise<StockAdjustmentResult> {
  return patch<StockAdjustmentResult>(`/admin/inventory/${variantId}/adjust`, input);
}
