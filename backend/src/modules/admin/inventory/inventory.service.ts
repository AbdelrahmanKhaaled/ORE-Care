import { AppError } from '../../../common/errors/AppError.js';
import type { InventoryService } from '../../inventory/inventory.service.js';
import type { AuditService } from '../../audit/audit.service.js';
import type { AuditActorContext } from '../../audit/audit.types.js';
import { stockAdjustmentAuditEntry } from '../../inventory/inventory.audit.js';
import type { StockAdjustmentResult } from '../../inventory/inventory.types.js';
import type {
  AdminActor,
  AdminInventoryItem,
  AdminStockStatus,
  AdminVariantMovementsResponse,
  Paginated,
} from '../admin.types.js';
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
      stockStatus: query.stockStatus,
    });
    return { items: items.map(toInventoryItem), pagination: toPagination(query, total) };
  }

  async getMovements(variantId: string, query: MovementListQueryInput): Promise<AdminVariantMovementsResponse> {
    const variant = await this.adminInventoryRepository.findVariant(variantId);
    if (!variant) {
      throw AppError.notFound('Product variant not found');
    }

    const history = await this.inventoryService.getVariantMovements(variantId, query);
    const performerIds = [
      ...new Set(history.items.map((m) => m.performedBy).filter((id): id is string => id !== null)),
    ];
    const performers = new Map(
      (await this.adminInventoryRepository.findPerformers(performerIds)).map((user) => [user.id, user]),
    );

    return {
      variant: toInventoryItem(variant),
      items: history.items.map((movement) => ({
        ...movement,
        performer: movement.performedBy ? (performers.get(movement.performedBy) ?? null) : null,
      })),
      pagination: history.pagination,
    };
  }

  async adjustStock(
    actor: AdminActor,
    variantId: string,
    input: StockAdjustmentBodyInput,
    audit: AuditActorContext,
  ): Promise<StockAdjustmentResult> {
    const result = await this.inventoryService.adjustStock(variantId, input, actor.id);
    await this.auditService.log({ ...audit, ...stockAdjustmentAuditEntry(variantId, result) });
    return result;
  }
}

function toStockStatus(quantityOnHand: number, lowStockThreshold: number): AdminStockStatus {
  if (quantityOnHand <= 0) return 'OUT_OF_STOCK';
  if (quantityOnHand <= lowStockThreshold) return 'LOW_STOCK';
  return 'IN_STOCK';
}

function toInventoryItem(variant: AdminInventoryRecord): AdminInventoryItem {
  const quantityOnHand = variant.inventory?.quantityOnHand ?? 0;
  const lowStockThreshold = variant.inventory?.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD;
  const { images, ...product } = variant.product;
  return {
    variantId: variant.id,
    sku: variant.sku,
    sizeValue: toNullableNumber(variant.sizeValue),
    sizeUnit: variant.sizeUnit,
    price: toNumber(variant.price),
    isActive: variant.isActive,
    product: { ...product, imageUrl: images[0]?.url ?? null },
    quantityOnHand,
    lowStockThreshold,
    isLowStock: quantityOnHand <= lowStockThreshold,
    stockStatus: toStockStatus(quantityOnHand, lowStockThreshold),
    updatedAt: variant.inventory?.updatedAt ?? null,
  };
}
