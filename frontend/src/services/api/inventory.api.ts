import { get } from "./client";
import type { PaginatedResult, InventoryItem, ProductMovementsResponse } from "@/types/admin";

export interface InventoryListQuery {
  page?: number;
  limit?: number;
  /** Name, SKU or barcode. */
  search?: string;
  /** Sellable at or below the threshold, including products without stock. */
  lowStock?: boolean;
  /** `low` = 1..threshold sellable units, `out` = nothing sellable. */
  stockStatus?: "low" | "out";
}

export interface MovementListQuery {
  page?: number;
  limit?: number;
}

export async function getInventory(query?: InventoryListQuery): Promise<PaginatedResult<InventoryItem>> {
  return get<PaginatedResult<InventoryItem>>("/admin/inventory", query as Record<string, unknown>);
}

/** Stock summary of one product plus its local reservation history (newest first). */
export async function getProductMovements(
  productId: string,
  query?: MovementListQuery
): Promise<ProductMovementsResponse> {
  return get<ProductMovementsResponse>(`/admin/inventory/${productId}/movements`, query as Record<string, unknown>);
}
