import type { AuditEntry } from '../audit/audit.context.js';
import type { StockAdjustmentResult } from './inventory.types.js';

/** Audit event for a manual stock adjustment; shared by `/admin/inventory` and the legacy `/inventory` routes. */
export function stockAdjustmentAuditEntry(variantId: string, result: StockAdjustmentResult): AuditEntry {
  const quantityAfter = result.inventory.quantityOnHand;
  const delta = result.movement.quantityDelta;
  const quantityBefore = quantityAfter - delta;
  return {
    action: 'STOCK_ADJUSTMENT',
    module: 'INVENTORY',
    entityType: 'ProductVariant',
    entityId: variantId,
    oldValue: { quantityOnHand: Number.isFinite(quantityBefore) ? quantityBefore : null },
    newValue: {
      quantityOnHand: quantityAfter,
      movementType: result.movement.type,
      quantityDelta: delta,
    },
  };
}
