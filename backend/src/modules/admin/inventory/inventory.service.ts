import type { InventoryService } from '../../inventory/inventory.service.js';
import type { AuditService } from '../../audit/audit.service.js';
import type { AuditActorContext } from '../../audit/audit.types.js';
import type { InventoryMovementListResponse, StockAdjustmentResult } from '../../inventory/inventory.types.js';
import type { AdminActor, AdminInventoryItem, Paginated } from '../admin.types.js';
import { toNullableNumber, toNumber, toPagination, toSkipTake } from '../admin.utils.js';
import type {
  InventoryListQueryInput,
  MovementListQueryInput,
  StockAdjustmentBodyInput,
} from '../admin.validation.js';
import type { AdminInventoryRecord, AdminInventoryRepository } from './inventory.repository.js';

/** Mirrors the `@default(5)` of `Inventory.lowStockThreshold` for variants without a record yet. */
const DEFAULT_LOW_STOCK_THRESHOLD = 5;

export class AdminInventoryService {
  constructor(
    private readonly adminInventoryRepository: AdminInventoryRepository,
    private readonly inventoryService: InventoryService,
    private readonly auditService: AuditService,
  ) {}

  async listInventory(query: InventoryListQueryInput): Promise<Paginated<AdminInventoryItem>> {
    const { items, total } = await this.adminInventoryRepository.listVariants({
      ...toSkipTake(query),
      search: query.search,
      lowStock: query.lowStock,
    });
    return { items: items.map(toInventoryItem), pagination: toPagination(query, total) };
  }

  async getMovements(variantId: string, query: MovementListQueryInput): Promise<InventoryMovementListResponse> {
    return this.inventoryService.getVariantMovements(variantId, query);
  }

  async adjustStock(
    actor: AdminActor,
    variantId: string,
    input: StockAdjustmentBodyInput,
    audit: AuditActorContext,
  ): Promise<StockAdjustmentResult> {
    const result = await this.inventoryService.adjustStock(variantId, input, actor.id);
    const quantityAfter = result.inventory.quantityOnHand;
    const delta = result.movement.quantityDelta;
    const quantityBefore = quantityAfter - delta;
    await this.auditService.log({
      ...audit,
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
    });
    return result;
  }
}

function toInventoryItem(variant: AdminInventoryRecord): AdminInventoryItem {
  const quantityOnHand = variant.inventory?.quantityOnHand ?? 0;
  const lowStockThreshold = variant.inventory?.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD;
  return {
    variantId: variant.id,
    sku: variant.sku,
    sizeValue: toNullableNumber(variant.sizeValue),
    sizeUnit: variant.sizeUnit,
    price: toNumber(variant.price),
    isActive: variant.isActive,
    product: variant.product,
    quantityOnHand,
    lowStockThreshold,
    isLowStock: quantityOnHand <= lowStockThreshold,
    updatedAt: variant.inventory?.updatedAt ?? null,
  };
}
