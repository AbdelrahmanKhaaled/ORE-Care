import { AppError } from '../../common/errors/AppError.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { Inventory, InventoryMovement, Prisma } from '../../generated/prisma/client.js';
import { InventoryMovementType, ProductStatus } from '../../generated/prisma/enums.js';
import type { InventoryRepository, ProductWithStatus } from './inventory.repository.js';
import type {
  ReservationReleaseType,
  BranchStockEntry,
  InventoryMovementListResponse,
  InventoryMovementResponse,
  InventoryResponse,
  InventoryStockSummary,
  StockMovementCommand,
  StockMovementResult,
} from './inventory.types.js';
import type { MovementListQueryInput } from './inventory.validation.js';

/** Mirrors the `@default(5)` of `Inventory.lowStockThreshold` for products without a record yet. */
const DEFAULT_LOW_STOCK_THRESHOLD = 5;

/** Sellable quantity = ERP stock minus local reservations, never negative. */
export function computeSellable(inventory: Pick<Inventory, 'erpAvailable' | 'reservedQuantity'> | null): number {
  if (!inventory) {
    return 0;
  }
  return Math.max(0, inventory.erpAvailable - inventory.reservedQuantity);
}

export class InventoryService {
  constructor(private readonly inventoryRepository: InventoryRepository) {}

  /**
   * Returns sellable stock of a product. Inactive or deleted products are reported
   * as not found so their stock is never exposed.
   */
  async getProductInventory(productId: string): Promise<InventoryResponse> {
    const product = await this.inventoryRepository.findProductById(productId);

    if (!product || !this.isProductPubliclyAvailable(product)) {
      throw AppError.notFound('Product not found');
    }

    const inventory = await this.inventoryRepository.getInventoryByProductId(productId);
    return this.toInventoryResponse(productId, inventory);
  }

  /**
   * Returns the per-branch ERP stock rows of a product, with branch names.
   */
  async getBranchStock(productId: string): Promise<BranchStockEntry[]> {
    const rows = await this.inventoryRepository.getBranchStockRows(productId);
    return rows.map((row) => ({
      branchId: row.branchId,
      name: row.branch.name,
      erpAvailable: row.erpAvailable,
    }));
  }

  /**
   * Returns sellable quantity per product id (0 for products without an inventory record).
   */
  async getSellableByProductIds(
    productIds: string[],
    tx?: Prisma.TransactionClient,
  ): Promise<Map<string, number>> {
    const records = productIds.length
      ? await this.inventoryRepository.getInventoriesByProductIds(productIds, tx)
      : [];
    const sellable = new Map<string, number>(productIds.map((id) => [id, 0]));
    for (const record of records) {
      sellable.set(record.productId, computeSellable(record));
    }
    return sellable;
  }

  /**
   * Checks that a pickup branch can hand over every line. Only products that have ERP branch stock
   * rows are checked (a missing row for this branch counts as no stock); products without any branch
   * rows are not branch-tracked and are skipped. Throws a 409 naming the first short line.
   */
  async assertBranchCanFulfil(
    branchId: string,
    lines: ReadonlyArray<{ productId: string | null; quantity: number; label?: string }>,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const wanted = new Map<string, { quantity: number; label: string }>();
    for (const line of lines) {
      if (!line.productId) continue;
      const entry = wanted.get(line.productId) ?? { quantity: 0, label: line.label ?? line.productId };
      entry.quantity += line.quantity;
      wanted.set(line.productId, entry);
    }
    if (wanted.size === 0) return;

    const productIds = [...wanted.keys()];
    const tracked = new Set(await this.inventoryRepository.getProductIdsWithBranchStock(productIds, tx));
    if (tracked.size === 0) return;

    const rows = await this.inventoryRepository.getBranchStockForProducts(branchId, [...tracked], tx);
    const available = new Map(rows.map((row) => [row.productId, row.erpAvailable]));

    for (const productId of tracked) {
      const { quantity, label } = wanted.get(productId)!;
      const branchAvailable = available.get(productId) ?? 0;
      if (branchAvailable < quantity) {
        throw AppError.conflict(`The selected branch does not have enough stock of ${label}`, {
          productId,
          branchId,
          available: branchAvailable,
          requested: quantity,
        });
      }
    }
  }

  /**
   * Applies a local reservation change atomically: updates `Inventory.reservedQuantity`
   * and records the matching `InventoryMovement` in the same transaction.
   * Only SALE (reserve) and the releases ORDER_CANCELLED / ERP_CONFIRMED exist: ERP owns every other stock change.
   *
   * Pass `tx` to join a caller's transaction (e.g. order creation) so the
   * movement commits or rolls back together with the caller's writes.
   */
  async applyStockMovement(command: StockMovementCommand, tx?: Prisma.TransactionClient): Promise<StockMovementResult> {
    this.assertValidCommand(command);

    if (tx) {
      return this.applyWithinTransaction(command, tx);
    }

    return this.inventoryRepository.runInTransaction((innerTx) => this.applyWithinTransaction(command, innerTx));
  }

  private async applyWithinTransaction(
    command: StockMovementCommand,
    tx: Prisma.TransactionClient,
  ): Promise<StockMovementResult> {
    const product = await this.inventoryRepository.findProductById(command.productId, tx);

    if (!product) {
      throw AppError.notFound('Product not found');
    }

    const isReserve = command.type === InventoryMovementType.SALE;

    if (isReserve && !this.isProductPubliclyAvailable(product)) {
      throw AppError.badRequest('Stock cannot be reserved for an inactive product');
    }

    const inventory =
      (await this.inventoryRepository.getInventoryByProductId(command.productId, tx)) ??
      (await this.inventoryRepository.createInventoryRecord({ productId: command.productId }, tx));

    const sellableBefore = computeSellable(inventory);
    let newReserved: number;
    let delta: number;

    if (isReserve) {
      if (command.quantity > sellableBefore) {
        throw AppError.conflict('Insufficient stock for the requested quantity', {
          available: sellableBefore,
          requested: command.quantity,
        });
      }
      newReserved = inventory.reservedQuantity + command.quantity;
      delta = -command.quantity;
    } else {
      // Release never drops below zero, even if the reservation was already cleared.
      const released = Math.min(command.quantity, inventory.reservedQuantity);
      newReserved = inventory.reservedQuantity - released;
      delta = released;
    }

    const affected = await this.inventoryRepository.updateReservedQuantity(
      command.productId,
      inventory.reservedQuantity,
      newReserved,
      tx,
    );

    if (affected === 0) {
      throw AppError.conflict('Inventory was modified by another operation, please retry');
    }

    const updated: Inventory = { ...inventory, reservedQuantity: newReserved };
    const quantityAfter = computeSellable(updated);

    const movement = await this.inventoryRepository.createInventoryMovement(
      {
        id: generateUuidV7(),
        productId: command.productId,
        type: command.type,
        quantityDelta: delta,
        quantityAfter,
        orderId: command.orderId ?? null,
        performedBy: command.performedBy ?? null,
        note: command.note ?? null,
      },
      tx,
    );

    return {
      inventory: this.toInventoryResponse(command.productId, updated),
      stock: this.toStockSummary(command.productId, updated),
      movement: this.toMovementResponse(movement),
    };
  }

  /**
   * Releases whatever reservation an order STILL holds, per product: reserved (SALE) minus already released
   * (ORDER_CANCELLED / ERP_CONFIRMED) according to the order's own movements. Calling it twice, or after another
   * release, releases nothing more; an order that never reserved (placed before reservations existed) releases nothing.
   * Never touches INBUCO stock (`erpAvailable`). Returns the released quantity per product.
   */
  async releaseOrderReservation(
    order: { id: string; orderNumber: string },
    type: ReservationReleaseType,
    performedBy: string | null,
    note: string,
    tx: Prisma.TransactionClient,
  ): Promise<Map<string, number>> {
    const { items } = await this.inventoryRepository.getInventoryMovements({ orderId: order.id }, tx);
    const held = new Map<string, number>();
    for (const movement of items) {
      // SALE has a negative delta (sellable went down); releases are positive.
      held.set(movement.productId, (held.get(movement.productId) ?? 0) - movement.quantityDelta);
    }
    const released = new Map<string, number>();
    for (const [productId, quantity] of held) {
      if (quantity <= 0) continue;
      const result = await this.applyStockMovement({ productId, type, quantity, performedBy, orderId: order.id, note }, tx);
      released.set(productId, result.movement.quantityDelta);
    }
    return released;
  }

  /**
   * Returns paginated reservation history of an existing product (admin view).
   */
  async getProductMovements(productId: string, query: MovementListQueryInput): Promise<InventoryMovementListResponse> {
    const product = await this.inventoryRepository.findProductById(productId);

    if (!product) {
      throw AppError.notFound('Product not found');
    }

    const { items, total } = await this.inventoryRepository.getProductMovements(productId, {
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });

    return {
      items: items.map((movement) => this.toMovementResponse(movement)),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  private assertValidCommand(command: StockMovementCommand): void {
    if (!Number.isInteger(command.quantity) || command.quantity <= 0) {
      throw AppError.badRequest('Quantity must be a positive integer');
    }

    if (command.type !== InventoryMovementType.SALE && command.type !== InventoryMovementType.ORDER_CANCELLED
      && command.type !== InventoryMovementType.ERP_CONFIRMED) {
      throw AppError.badRequest('Unsupported inventory movement type');
    }
  }

  private isProductPubliclyAvailable(product: ProductWithStatus): boolean {
    return product.deletedAt === null && product.status === ProductStatus.ACTIVE;
  }

  private toStockSummary(productId: string, inventory: Inventory | null): InventoryStockSummary {
    return {
      productId,
      erpAvailable: inventory?.erpAvailable ?? 0,
      reservedQuantity: inventory?.reservedQuantity ?? 0,
      sellable: computeSellable(inventory),
      lowStockThreshold: inventory?.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD,
    };
  }

  private toInventoryResponse(productId: string, inventory: Inventory | null): InventoryResponse {
    const quantityOnHand = computeSellable(inventory);
    return {
      productId,
      quantityOnHand,
      lowStockThreshold: inventory?.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD,
      inStock: quantityOnHand > 0,
    };
  }

  private toMovementResponse(movement: InventoryMovement): InventoryMovementResponse {
    return {
      id: movement.id,
      productId: movement.productId,
      type: movement.type,
      quantityDelta: movement.quantityDelta,
      quantityAfter: movement.quantityAfter,
      orderId: movement.orderId,
      performedBy: movement.performedBy,
      note: movement.note,
      createdAt: movement.createdAt,
    };
  }
}
