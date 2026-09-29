import { AppError } from '../../common/errors/AppError.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { Inventory, InventoryMovement, Prisma } from '../../generated/prisma/client.js';
import { InventoryMovementType, ProductStatus } from '../../generated/prisma/enums.js';
import type { InventoryRepository, VariantWithProductStatus } from './inventory.repository.js';
import type {
  InventoryMovementListResponse,
  InventoryMovementResponse,
  InventoryResponse,
  StockAdjustmentInput,
  StockAdjustmentResult,
  StockMovementCommand,
} from './inventory.types.js';
import type { MovementListQueryInput } from './inventory.validation.js';

/** Mirrors the `@default(5)` of `Inventory.lowStockThreshold` for variants without a record yet. */
const DEFAULT_LOW_STOCK_THRESHOLD = 5;

export class InventoryService {
  constructor(private readonly inventoryRepository: InventoryRepository) {}

  /**
   * Returns stock availability of a variant. Inactive or unpublished variants are
   * reported as not found so their stock is never exposed.
   */
  async getVariantInventory(variantId: string): Promise<InventoryResponse> {
    const variant = await this.inventoryRepository.findVariantById(variantId);

    if (!variant || !this.isVariantPubliclyAvailable(variant)) {
      throw AppError.notFound('Product variant not found');
    }

    const inventory = await this.inventoryRepository.getInventoryByVariantId(variantId);
    return this.toInventoryResponse(variantId, inventory);
  }

  /**
   * Applies a manual stock change requested by an admin (RESTOCK, ADJUSTMENT, RETURN).
   */
  async adjustStock(
    variantId: string,
    input: StockAdjustmentInput,
    performedBy: string,
  ): Promise<StockAdjustmentResult> {
    return this.applyStockMovement({
      variantId,
      type: input.movementType,
      quantity: input.quantity,
      performedBy,
      note: input.note ?? null,
    });
  }

  /**
   * Applies any stock movement atomically: updates `Inventory.quantityOnHand` and
   * records the matching `InventoryMovement` in the same transaction.
   *
   * Pass `tx` to join a caller's transaction (e.g. order confirmation) so the
   * movement commits or rolls back together with the caller's writes.
   */
  async applyStockMovement(
    command: StockMovementCommand,
    tx?: Prisma.TransactionClient,
  ): Promise<StockAdjustmentResult> {
    const delta = this.resolveQuantityDelta(command.type, command.quantity);

    if (tx) {
      return this.applyWithinTransaction(command, delta, tx);
    }

    return this.inventoryRepository.runInTransaction((innerTx) =>
      this.applyWithinTransaction(command, delta, innerTx),
    );
  }

  private async applyWithinTransaction(
    command: StockMovementCommand,
    delta: number,
    tx: Prisma.TransactionClient,
  ): Promise<StockAdjustmentResult> {
    const variant = await this.inventoryRepository.findVariantById(command.variantId, tx);

    if (!variant) {
      throw AppError.notFound('Product variant not found');
    }

    if (!this.isVariantStockManageable(variant)) {
      throw AppError.badRequest('Stock cannot be modified for an inactive product variant');
    }

    const inventory =
      (await this.inventoryRepository.getInventoryByVariantId(command.variantId, tx)) ??
      (await this.inventoryRepository.createInventoryRecord(
        { variantId: command.variantId, quantityOnHand: 0 },
        tx,
      ));

    const currentQuantity = inventory.quantityOnHand;
    const quantityAfter = currentQuantity + delta;

    if (quantityAfter < 0) {
      if (command.type === InventoryMovementType.SALE) {
        throw AppError.conflict('Insufficient stock for the requested quantity', {
          available: currentQuantity,
          requested: command.quantity,
        });
      }
      throw AppError.badRequest('Stock quantity cannot become negative', {
        available: currentQuantity,
        delta,
      });
    }

    const affected = await this.inventoryRepository.updateInventoryQuantity(
      command.variantId,
      currentQuantity,
      quantityAfter,
      tx,
    );

    if (affected === 0) {
      throw AppError.conflict('Inventory was modified by another operation, please retry');
    }

    const movement = await this.inventoryRepository.createInventoryMovement(
      {
        id: generateUuidV7(),
        variantId: command.variantId,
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
      inventory: this.toInventoryResponse(command.variantId, {
        ...inventory,
        quantityOnHand: quantityAfter,
      }),
      movement: this.toMovementResponse(movement),
    };
  }

  /**
   * Returns paginated movement history of an existing variant (admin view).
   */
  async getVariantMovements(
    variantId: string,
    query: MovementListQueryInput,
  ): Promise<InventoryMovementListResponse> {
    const variant = await this.inventoryRepository.findVariantById(variantId);

    if (!variant) {
      throw AppError.notFound('Product variant not found');
    }

    const { items, total } = await this.inventoryRepository.getVariantMovements(variantId, {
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

  /**
   * Converts a movement request into a signed quantity delta.
   * ADJUSTMENT accepts a signed delta; every other type requires a positive quantity.
   */
  private resolveQuantityDelta(type: InventoryMovementType, quantity: number): number {
    if (!Number.isInteger(quantity) || quantity === 0) {
      throw AppError.badRequest('Quantity must be a non-zero integer');
    }

    if (type === InventoryMovementType.ADJUSTMENT) {
      return quantity;
    }

    if (quantity < 0) {
      throw AppError.badRequest(`Quantity must be positive for ${type} movements`);
    }

    switch (type) {
      case InventoryMovementType.SALE:
        return -quantity;
      case InventoryMovementType.RESTOCK:
      case InventoryMovementType.RETURN:
      case InventoryMovementType.ORDER_CANCELLED:
        return quantity;
      default:
        throw AppError.badRequest('Unsupported inventory movement type');
    }
  }

  private isVariantPubliclyAvailable(variant: VariantWithProductStatus): boolean {
    return (
      variant.isActive &&
      variant.product.deletedAt === null &&
      variant.product.status === ProductStatus.ACTIVE
    );
  }

  /** Admins may stock variants of draft products before launch, but not inactive or deleted ones. */
  private isVariantStockManageable(variant: VariantWithProductStatus): boolean {
    return (
      variant.isActive &&
      variant.product.deletedAt === null &&
      variant.product.status !== ProductStatus.ARCHIVED
    );
  }

  private toInventoryResponse(variantId: string, inventory: Inventory | null): InventoryResponse {
    const quantityOnHand = inventory?.quantityOnHand ?? 0;
    return {
      variantId,
      quantityOnHand,
      lowStockThreshold: inventory?.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD,
      inStock: quantityOnHand > 0,
    };
  }

  private toMovementResponse(movement: InventoryMovement): InventoryMovementResponse {
    return {
      id: movement.id,
      variantId: movement.variantId,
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
