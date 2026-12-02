import { AppError } from '../../../common/errors/AppError.js';
import type { InventoryService } from '../../inventory/inventory.service.js';
import type {
  AdminInventoryItem,
  AdminProductMovementsResponse,
  AdminStockStatus,
  Paginated,
} from '../admin.types.js';
import { toPagination, toSkipTake } from '../admin.utils.js';
import type { InventoryListQueryInput, MovementListQueryInput } from '../admin.validation.js';
import type { AdminInventoryRecord, AdminInventoryRepository } from './inventory.repository.js';

/** Mirrors the `@default(5)` of `Inventory.lowStockThreshold` for products without a record yet. */
const DEFAULT_LOW_STOCK_THRESHOLD = 5;

/** Read-only: stock is owned by INBUCO, the history only lists local reservations. */
export class AdminInventoryService {
  constructor(
    private readonly adminInventoryRepository: AdminInventoryRepository,
    private readonly inventoryService: InventoryService,
  ) {}

  async listInventory(query: InventoryListQueryInput): Promise<Paginated<AdminInventoryItem>> {
    const { items, total } = await this.adminInventoryRepository.listProducts({
      ...toSkipTake(query),
      search: query.search,
      lowStock: query.lowStock,
      stockStatus: query.stockStatus,
    });
    return { items: items.map(toInventoryItem), pagination: toPagination(query, total) };
  }

  async getMovements(productId: string, query: MovementListQueryInput): Promise<AdminProductMovementsResponse> {
    const product = await this.adminInventoryRepository.findProduct(productId);
    if (!product) {
      throw AppError.notFound('Product not found');
    }

    const history = await this.inventoryService.getProductMovements(productId, query);
    const performerIds = [
      ...new Set(history.items.map((m) => m.performedBy).filter((id): id is string => id !== null)),
    ];
    const performers = new Map(
      (await this.adminInventoryRepository.findPerformers(performerIds)).map((user) => [user.id, user]),
    );

    return {
      product: toInventoryItem(product),
      items: history.items.map((movement) => ({
        ...movement,
        performer: movement.performedBy ? (performers.get(movement.performedBy) ?? null) : null,
      })),
      pagination: history.pagination,
    };
  }
}

function toStockStatus(sellable: number, lowStockThreshold: number): AdminStockStatus {
  if (sellable <= 0) return 'OUT_OF_STOCK';
  if (sellable <= lowStockThreshold) return 'LOW_STOCK';
  return 'IN_STOCK';
}

function toInventoryItem(product: AdminInventoryRecord): AdminInventoryItem {
  const erpAvailable = product.inventory?.erpAvailable ?? 0;
  const reservedQuantity = product.inventory?.reservedQuantity ?? 0;
  const lowStockThreshold = product.inventory?.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD;
  const sellable = Math.max(0, erpAvailable - reservedQuantity);
  return {
    productId: product.id,
    name: product.name,
    sku: product.sku,
    barcode: product.barcode,
    imageUrl: product.images[0]?.url ?? null,
    erpAvailable,
    reservedQuantity,
    sellable,
    lowStockThreshold,
    isLowStock: sellable <= lowStockThreshold,
    stockStatus: toStockStatus(sellable, lowStockThreshold),
    status: product.status,
    branches: product.branchStock.map((row) => ({
      branchId: row.branchId,
      name: row.branch.name,
      erpAvailable: row.erpAvailable,
    })),
    erpSyncedAt: product.inventory?.erpSyncedAt ?? null,
  };
}
