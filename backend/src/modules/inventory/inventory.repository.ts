import type {
  Inventory,
  InventoryMovement,
  Prisma,
  Product,
  ProductVariant,
} from '../../generated/prisma/client.js';
import type { PrismaClient } from '../../database/prisma.js';

/** Either the root Prisma client or an interactive transaction client. */
export type InventoryDbClient = PrismaClient | Prisma.TransactionClient;

export type VariantWithProductStatus = Pick<ProductVariant, 'id' | 'productId' | 'isActive'> & {
  product: Pick<Product, 'id' | 'status' | 'deletedAt'>;
};

export interface InventoryMovementFilters {
  variantId?: string;
  orderId?: string;
  skip?: number;
  take?: number;
}

export class InventoryRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Runs the given callback inside a single interactive Prisma transaction.
   */
  async runInTransaction<T>(callback: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(callback);
  }

  /**
   * Finds a product variant by ID with the parent product status fields.
   */
  async findVariantById(
    variantId: string,
    db: InventoryDbClient = this.prisma,
  ): Promise<VariantWithProductStatus | null> {
    return db.productVariant.findUnique({
      where: { id: variantId },
      select: {
        id: true,
        productId: true,
        isActive: true,
        product: {
          select: { id: true, status: true, deletedAt: true },
        },
      },
    });
  }

  /**
   * Retrieves the inventory record of a single product variant.
   */
  async getInventoryByVariantId(
    variantId: string,
    db: InventoryDbClient = this.prisma,
  ): Promise<Inventory | null> {
    return db.inventory.findUnique({
      where: { variantId },
    });
  }

  /**
   * Retrieves inventory records for multiple product variants.
   */
  async getInventoriesByVariantIds(
    variantIds: string[],
    db: InventoryDbClient = this.prisma,
  ): Promise<Inventory[]> {
    return db.inventory.findMany({
      where: { variantId: { in: variantIds } },
    });
  }

  /**
   * Creates an inventory record for a product variant.
   */
  async createInventoryRecord(
    data: Prisma.InventoryUncheckedCreateInput,
    db: InventoryDbClient = this.prisma,
  ): Promise<Inventory> {
    return db.inventory.create({ data });
  }

  /**
   * Sets the quantity on hand only if it still equals `expectedQuantity`
   * (optimistic concurrency guard). Returns the number of affected rows.
   */
  async updateInventoryQuantity(
    variantId: string,
    expectedQuantity: number,
    newQuantity: number,
    db: InventoryDbClient = this.prisma,
  ): Promise<number> {
    const result = await db.inventory.updateMany({
      where: { variantId, quantityOnHand: expectedQuantity },
      data: { quantityOnHand: newQuantity },
    });
    return result.count;
  }

  /**
   * Creates an inventory movement history record.
   */
  async createInventoryMovement(
    data: Prisma.InventoryMovementUncheckedCreateInput,
    db: InventoryDbClient = this.prisma,
  ): Promise<InventoryMovement> {
    return db.inventoryMovement.create({ data });
  }

  /**
   * Retrieves inventory movements matching the given filters, newest first.
   */
  async getInventoryMovements(
    filters: InventoryMovementFilters = {},
    db: InventoryDbClient = this.prisma,
  ): Promise<{ items: InventoryMovement[]; total: number }> {
    const where: Prisma.InventoryMovementWhereInput = {
      ...(filters.variantId !== undefined && { variantId: filters.variantId }),
      ...(filters.orderId !== undefined && { orderId: filters.orderId }),
    };

    const [items, total] = await Promise.all([
      db.inventoryMovement.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: filters.skip,
        take: filters.take,
      }),
      db.inventoryMovement.count({ where }),
    ]);

    return { items, total };
  }

  /**
   * Retrieves paginated movement history of a specific product variant, newest first.
   */
  async getVariantMovements(
    variantId: string,
    pagination: { skip: number; take: number },
    db: InventoryDbClient = this.prisma,
  ): Promise<{ items: InventoryMovement[]; total: number }> {
    return this.getInventoryMovements({ variantId, ...pagination }, db);
  }
}
