import type { InventoryMovementType } from '../../generated/prisma/enums.js';

export interface InventoryResponse {
  variantId: string;
  quantityOnHand: number;
  lowStockThreshold: number;
  inStock: boolean;
}

export interface InventoryMovementResponse {
  id: string;
  variantId: string;
  type: InventoryMovementType;
  quantityDelta: number;
  quantityAfter: number;
  orderId: string | null;
  performedBy: string | null;
  note: string | null;
  createdAt: Date | string;
}

export interface StockAdjustmentResult {
  inventory: InventoryResponse;
  movement: InventoryMovementResponse;
}

export interface InventoryMovementListResponse {
  items: InventoryMovementResponse[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

/** Movement types an admin may apply manually through the adjust endpoint. */
export type ManualMovementType = Extract<InventoryMovementType, 'RESTOCK' | 'ADJUSTMENT' | 'RETURN'>;

export interface StockAdjustmentInput {
  quantity: number;
  movementType: ManualMovementType;
  note?: string;
}

/**
 * Internal stock movement command used by the adjust endpoint and by future
 * Orders/Cart modules (SALE, ORDER_CANCELLED).
 *
 * `quantity` is a positive amount for every type except ADJUSTMENT,
 * where it is a signed, non-zero delta.
 */
export interface StockMovementCommand {
  variantId: string;
  type: InventoryMovementType;
  quantity: number;
  performedBy?: string | null;
  orderId?: string | null;
  note?: string | null;
}
