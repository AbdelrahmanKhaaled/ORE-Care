import type { Inventory, InventoryMovement, Prisma, Product } from '../../generated/prisma/client.js';
import type { PrismaClient } from '../../database/prisma.js';

/** Either the root Prisma client or an interactive transaction client. */
export type InventoryDbClient = PrismaClient | Prisma.TransactionClient;

export type ProductWithStatus = Pick<Product, 'id' | 'status' | 'deletedAt'>;

export interface InventoryMovementFilters {
  productId?: string;
  orderId?: string;
  skip?: number;
  take?: number;
}

export interface BranchStockRow {
  branchId: string;
  erpAvailable: number;
  branch: { name: string };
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
   * Finds a product by ID with its status fields.
   */
  async findProductById(productId: string, db: InventoryDbClient = this.prisma): Promise<ProductWithStatus | null> {
    return db.product.findUnique({
      where: { id: productId },
      select: { id: true, status: true, deletedAt: true },
    });
  }

  /**
   * Retrieves the inventory record of a single product.
   */
  async getInventoryByProductId(productId: string, db: InventoryDbClient = this.prisma): Promise<Inventory | null> {
    return db.inventory.findUnique({ where: { productId } });
  }

  /**
   * Retrieves inventory records for multiple products.
   */
  async getInventoriesByProductIds(productIds: string[], db: InventoryDbClient = this.prisma): Promise<Inventory[]> {
    return db.inventory.findMany({ where: { productId: { in: productIds } } });
  }

  /**
   * Creates an (empty) inventory record for a product.
   */
  async createInventoryRecord(
    data: Prisma.InventoryUncheckedCreateInput,
    db: InventoryDbClient = this.prisma,
  ): Promise<Inventory> {
    return db.inventory.create({ data });
  }

  /**
   * Sets the reserved quantity only if it still equals `expectedReserved`
   * (optimistic concurrency guard). Returns the number of affected rows.
   * `erpAvailable` is never written here: only the ERP synchronisation sets it.
   */
  async updateReservedQuantity(
    productId: string,
    expectedReserved: number,
    newReserved: number,
    db: InventoryDbClient = this.prisma,
  ): Promise<number> {
    const result = await db.inventory.updateMany({
      where: { productId, reservedQuantity: expectedReserved },
      data: { reservedQuantity: newReserved },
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
      ...(filters.productId !== undefined && { productId: filters.productId }),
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
   * Retrieves paginated movement history of a specific product, newest first.
   */
  async getProductMovements(
    productId: string,
    pagination: { skip: number; take: number },
    db: InventoryDbClient = this.prisma,
  ): Promise<{ items: InventoryMovement[]; total: number }> {
    return this.getInventoryMovements({ productId, ...pagination }, db);
  }

  /**
   * Retrieves the per-branch ERP stock rows of a product (branch names included).
   */
  async getBranchStockRows(productId: string, db: InventoryDbClient = this.prisma): Promise<BranchStockRow[]> {
    return db.productBranchStock.findMany({
      where: { productId },
      select: { branchId: true, erpAvailable: true, branch: { select: { name: true } } },
      orderBy: { branch: { name: 'asc' } },
    });
  }

  /**
   * Retrieves the stock rows of one branch for several products.
   */
  async getBranchStockForProducts(
    branchId: string,
    productIds: string[],
    db: InventoryDbClient = this.prisma,
  ): Promise<Array<{ productId: string; erpAvailable: number }>> {
    return db.productBranchStock.findMany({
      where: { branchId, productId: { in: productIds } },
      select: { productId: true, erpAvailable: true },
    });
  }

  /**
   * Returns the IDs (among `productIds`) that have at least one branch stock row.
   */
  async getProductIdsWithBranchStock(productIds: string[], db: InventoryDbClient = this.prisma): Promise<string[]> {
    const rows = await db.productBranchStock.findMany({
      where: { productId: { in: productIds } },
      select: { productId: true },
      distinct: ['productId'],
    });
    return rows.map((row) => row.productId);
  }
}
