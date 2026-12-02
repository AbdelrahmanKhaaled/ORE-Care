import type { InventoryMovementType } from '../../generated/prisma/enums.js';

/** Public stock availability of a product. `quantityOnHand` is the sellable quantity (ERP stock minus local reservations). */
export interface InventoryResponse {
  productId: string;
  quantityOnHand: number;
  lowStockThreshold: number;
  inStock: boolean;
}

/** Full stock breakdown used by admin views and order validation. */
export interface InventoryStockSummary {
  productId: string;
  erpAvailable: number;
  reservedQuantity: number;
  sellable: number;
  lowStockThreshold: number;
}

export interface InventoryMovementResponse {
  id: string;
  productId: string;
  type: InventoryMovementType;
  quantityDelta: number;
  quantityAfter: number;
  orderId: string | null;
  performedBy: string | null;
  note: string | null;
  createdAt: Date | string;
}

export interface StockMovementResult {
  inventory: InventoryResponse;
  stock: InventoryStockSummary;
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

export interface BranchStockEntry {
  branchId: string;
  name: string;
  erpAvailable: number;
}

/** Movement types the application creates itself: reservations only. ERP owns every other stock change. */
export type ReservationMovementType = Extract<InventoryMovementType, 'SALE' | 'ORDER_CANCELLED' | 'ERP_CONFIRMED'>;

/** Release reasons: the order was cancelled, or INBUCO confirmed it (INBUCO now owns the stock deduction). */
export type ReservationReleaseType = Extract<InventoryMovementType, 'ORDER_CANCELLED' | 'ERP_CONFIRMED'>;

/**
 * Local reservation command (SALE reserves, ORDER_CANCELLED releases).
 * `quantity` is always a positive amount of units.
 */
export interface StockMovementCommand {
  productId: string;
  type: ReservationMovementType;
  quantity: number;
  performedBy?: string | null;
  orderId?: string | null;
  note?: string | null;
}
