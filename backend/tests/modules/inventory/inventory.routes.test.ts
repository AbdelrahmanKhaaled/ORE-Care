import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateAccessToken } from '@/common/utils/jwt.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { createInventoryModule } from '@/modules/inventory/inventory.module.js';

type Role = 'CUSTOMER' | 'ADMIN' | 'SUPER_ADMIN';

interface UserFixture {
  id: string;
  fullName: string;
  phoneE164: string;
  email: string | null;
  role: Role;
  status: 'ACTIVE' | 'SUSPENDED';
  deletedAt: Date | null;
}

interface ProductFixture {
  id: string;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  deletedAt: Date | null;
}

interface InventoryFixture {
  productId: string;
  erpAvailable: number;
  reservedQuantity: number;
  lowStockThreshold: number;
  updatedAt: Date;
}

interface MovementFixture {
  id: string;
  productId: string;
  type: string;
  quantityDelta: number;
  quantityAfter: number;
  orderId: string | null;
  performedBy: string | null;
  note: string | null;
  createdAt: Date;
}

interface BranchFixture {
  id: string;
  name: string;
}

interface BranchStockFixture {
  productId: string;
  branchId: string;
  erpAvailable: number;
}

function createInMemoryInventoryPrisma() {
  const users: UserFixture[] = [];
  const products: ProductFixture[] = [];
  const inventories: InventoryFixture[] = [];
  const movements: MovementFixture[] = [];
  const branches: BranchFixture[] = [];
  const branchStocks: BranchStockFixture[] = [];
  const grants: Array<{ userId: string; code: string }> = [];

  const mockPrisma = {
    $queryRaw: vi.fn().mockResolvedValue([{ 1: 1 }]),
    // Simulates atomic interactive transactions: state is restored if the callback throws.
    $transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => {
      const inventorySnapshot = inventories.map((i) => ({ ...i }));
      const movementCount = movements.length;
      try {
        return await callback(mockPrisma);
      } catch (error) {
        inventories.splice(0, inventories.length, ...inventorySnapshot);
        movements.splice(movementCount);
        throw error;
      }
    }),
    user: {
      findUnique: vi.fn(async ({ where }) => users.find((u) => u.id === where.id) ?? null),
    },
    adminPermission: {
      findFirst: vi.fn(async ({ where }) =>
        grants.some((g) => g.userId === where.userId && g.code === where.permission.code) ? { id: 'grant' } : null,
      ),
    },
    product: {
      findUnique: vi.fn(async ({ where }) => {
        const product = products.find((p) => p.id === where.id);
        return product ? { id: product.id, status: product.status, deletedAt: product.deletedAt } : null;
      }),
    },
    inventory: {
      findUnique: vi.fn(async ({ where }) => {
        const inv = inventories.find((i) => i.productId === where.productId);
        return inv ? { ...inv } : null;
      }),
      findMany: vi.fn(async ({ where }) =>
        inventories.filter((i) => where.productId.in.includes(i.productId)).map((i) => ({ ...i })),
      ),
      create: vi.fn(async ({ data }) => {
        const inv = {
          productId: data.productId,
          erpAvailable: data.erpAvailable ?? 0,
          reservedQuantity: data.reservedQuantity ?? 0,
          lowStockThreshold: data.lowStockThreshold ?? 5,
          updatedAt: new Date(),
        };
        inventories.push(inv);
        return { ...inv };
      }),
      updateMany: vi.fn(async ({ where, data }) => {
        // Application code may only write the local reservation, never the ERP quantity.
        expect(Object.keys(data)).toEqual(['reservedQuantity']);
        let count = 0;
        for (const inv of inventories) {
          if (inv.productId === where.productId && inv.reservedQuantity === where.reservedQuantity) {
            inv.reservedQuantity = data.reservedQuantity;
            inv.updatedAt = new Date();
            count++;
          }
        }
        return { count };
      }),
    },
    inventoryMovement: {
      create: vi.fn(async ({ data }) => {
        const movement = { ...data, createdAt: new Date(Date.now() + movements.length) };
        movements.push(movement);
        return { ...movement };
      }),
      findMany: vi.fn(async ({ where, skip = 0, take }) => {
        const matched = movements
          .filter((m) => m.productId === where.productId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return matched.slice(skip, take !== undefined ? skip + take : undefined);
      }),
      count: vi.fn(async ({ where }) => movements.filter((m) => m.productId === where.productId).length),
    },
    productBranchStock: {
      findMany: vi.fn(async ({ where, distinct }) => {
        const matched = branchStocks.filter(
          (r) =>
            (where.productId === undefined ||
              (typeof where.productId === 'string' ? r.productId === where.productId : where.productId.in.includes(r.productId))) &&
            (where.branchId === undefined || r.branchId === where.branchId),
        );
        if (distinct) return [...new Set(matched.map((r) => r.productId))].map((productId) => ({ productId }));
        return matched
          .map((r) => ({ ...r, branch: { name: branches.find((b) => b.id === r.branchId)?.name ?? '' } }))
          .sort((a, b) => a.branch.name.localeCompare(b.branch.name));
      }),
    },
    fixtures: { users, products, inventories, movements, branches, branchStocks, grants },
  };

  return mockPrisma;
}

type MockPrisma = ReturnType<typeof createInMemoryInventoryPrisma>;

function seedUser(mockPrisma: MockPrisma, role: Role) {
  const id = generateUuidV7();
  const phoneE164 = `+2010${Math.floor(10000000 + Math.random() * 89999999)}`;
  mockPrisma.fixtures.users.push({
    id,
    fullName: `${role} User`,
    phoneE164,
    email: null,
    role,
    status: 'ACTIVE',
    deletedAt: null,
  });
  const token = generateAccessToken({ userId: id, phoneE164, email: null, role });
  return { id, token };
}

function seedProduct(
  mockPrisma: MockPrisma,
  options: {
    /** ERP stock; `null` seeds no inventory row. */
    erpAvailable?: number | null;
    reserved?: number;
    productStatus?: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  } = {},
) {
  const { erpAvailable = 10, reserved = 0, productStatus = 'ACTIVE' } = options;
  const productId = generateUuidV7();
  mockPrisma.fixtures.products.push({ id: productId, status: productStatus, deletedAt: null });
  if (erpAvailable !== null) {
    mockPrisma.fixtures.inventories.push({
      productId,
      erpAvailable,
      reservedQuantity: reserved,
      lowStockThreshold: 5,
      updatedAt: new Date(),
    });
  }
  return productId;
}

describe('Inventory Module Integration Tests', () => {
  let app: Express;
  let mockPrisma: MockPrisma;
  let customer: { id: string; token: string };
  let admin: { id: string; token: string };
  let superAdmin: { id: string; token: string };
  let productId: string;

  const inventoryOf = (id: string) => mockPrisma.fixtures.inventories.find((i) => i.productId === id);
  const sellableOf = (id: string) => {
    const inv = inventoryOf(id);
    return inv ? inv.erpAvailable - inv.reservedQuantity : undefined;
  };
  const getService = () => createInventoryModule({ database: mockPrisma as unknown as PrismaClient }).service;

  beforeEach(() => {
    mockPrisma = createInMemoryInventoryPrisma();
    app = createApp({ config: env, appInfo, prisma: mockPrisma as unknown as PrismaClient });

    customer = seedUser(mockPrisma, 'CUSTOMER');
    admin = seedUser(mockPrisma, 'ADMIN');
    mockPrisma.fixtures.grants.push({ userId: admin.id, code: 'INVENTORY_VIEW' });
    superAdmin = seedUser(mockPrisma, 'SUPER_ADMIN');
    productId = seedProduct(mockPrisma, { erpAvailable: 10 });
  });

  // ===========================================================================
  // 1. AVAILABILITY (GET /api/inventory/products/:productId)
  // ===========================================================================
  describe('GET /api/inventory/products/:productId', () => {
    it('returns the sellable stock of an active product', async () => {
      const res = await request(app)
        .get(`/api/inventory/products/${productId}`)
        .set('Authorization', `Bearer ${customer.token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toEqual({
        productId,
        quantityOnHand: 10,
        lowStockThreshold: 5,
        inStock: true,
      });
    });

    it('is also reachable under the configured API prefix', async () => {
      const res = await request(app)
        .get(`${env.API_PREFIX}/inventory/products/${productId}`)
        .set('Authorization', `Bearer ${customer.token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.productId).toBe(productId);
    });

    it('subtracts local reservations from the ERP stock', async () => {
      const reservedId = seedProduct(mockPrisma, { erpAvailable: 10, reserved: 4 });
      const res = await request(app)
        .get(`/api/inventory/products/${reservedId}`)
        .set('Authorization', `Bearer ${customer.token}`);

      expect(res.body.data).toMatchObject({ quantityOnHand: 6, inStock: true });
    });

    it('never reports a negative quantity when reservations exceed the ERP stock', async () => {
      const oversold = seedProduct(mockPrisma, { erpAvailable: 2, reserved: 5 });
      const res = await request(app)
        .get(`/api/inventory/products/${oversold}`)
        .set('Authorization', `Bearer ${customer.token}`);

      expect(res.body.data).toMatchObject({ quantityOnHand: 0, inStock: false });
    });

    it('reports out of stock when the ERP quantity is zero', async () => {
      const emptyId = seedProduct(mockPrisma, { erpAvailable: 0 });
      const res = await request(app)
        .get(`/api/inventory/products/${emptyId}`)
        .set('Authorization', `Bearer ${customer.token}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ quantityOnHand: 0, inStock: false });
    });

    it('returns zero stock for an active product without an inventory record', async () => {
      const noRecordId = seedProduct(mockPrisma, { erpAvailable: null });
      const res = await request(app)
        .get(`/api/inventory/products/${noRecordId}`)
        .set('Authorization', `Bearer ${customer.token}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ productId: noRecordId, quantityOnHand: 0, lowStockThreshold: 5, inStock: false });
    });

    it('returns 404 for a non-existent product', async () => {
      const res = await request(app)
        .get(`/api/inventory/products/${generateUuidV7()}`)
        .set('Authorization', `Bearer ${customer.token}`);

      expect(res.status).toBe(404);
    });

    it('returns 422 for a malformed product ID', async () => {
      const res = await request(app)
        .get('/api/inventory/products/not-a-uuid')
        .set('Authorization', `Bearer ${customer.token}`);

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it.each(['DRAFT', 'ARCHIVED'] as const)('hides stock of a %s (not ACTIVE) product with 404', async (status) => {
      const hiddenId = seedProduct(mockPrisma, { productStatus: status });
      const res = await request(app)
        .get(`/api/inventory/products/${hiddenId}`)
        .set('Authorization', `Bearer ${customer.token}`);

      expect(res.status).toBe(404);
      expect(res.body.data).toBeUndefined();
    });
  });

  // ===========================================================================
  // 2. REMOVED MANUAL STOCK ROUTES (ERP owns stock)
  // ===========================================================================
  describe('manual stock adjustment', () => {
    it.each([
      ['PATCH', '/api/inventory/products/:id/adjust'],
      ['PATCH', '/api/inventory/variants/:id/adjust'],
      ['GET', '/api/inventory/variants/:id'],
    ])('no longer exposes %s %s', async (method, path) => {
      const url = path.replace(':id', productId);
      const call = method === 'GET' ? request(app).get(url) : request(app).patch(url).send({ quantity: 5, movementType: 'RESTOCK' });

      const res = await call.set('Authorization', `Bearer ${superAdmin.token}`);

      expect(res.status).toBe(404);
      expect(inventoryOf(productId)).toMatchObject({ erpAvailable: 10, reservedQuantity: 0 });
      expect(mockPrisma.fixtures.movements).toHaveLength(0);
    });

    it.each(['RESTOCK', 'ADJUSTMENT', 'RETURN'] as const)('the service rejects a %s movement', async (type) => {
      await expect(
        getService().applyStockMovement({ productId, type: type as never, quantity: 5 }),
      ).rejects.toMatchObject({ statusCode: 400 });

      expect(inventoryOf(productId)?.erpAvailable).toBe(10);
      expect(mockPrisma.fixtures.movements).toHaveLength(0);
    });
  });

  // ===========================================================================
  // 3. RESERVATIONS (SALE / ORDER_CANCELLED via service)
  // ===========================================================================
  describe('InventoryService.applyStockMovement', () => {
    it('SALE reserves stock and leaves the ERP quantity untouched', async () => {
      const result = await getService().applyStockMovement({
        productId,
        type: 'SALE',
        quantity: 3,
        performedBy: admin.id,
      });

      expect(result.inventory.quantityOnHand).toBe(7);
      expect(result.stock).toMatchObject({ erpAvailable: 10, reservedQuantity: 3, sellable: 7 });
      expect(result.movement).toMatchObject({ type: 'SALE', quantityDelta: -3, quantityAfter: 7 });
      expect(inventoryOf(productId)).toMatchObject({ erpAvailable: 10, reservedQuantity: 3 });
    });

    it('SALE cannot reserve more than the sellable stock (409)', async () => {
      await expect(
        getService().applyStockMovement({ productId, type: 'SALE', quantity: 11 }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });

      expect(inventoryOf(productId)?.reservedQuantity).toBe(0);
      expect(mockPrisma.fixtures.movements).toHaveLength(0);
    });

    it('SALE counts existing reservations against the sellable stock', async () => {
      const service = getService();
      await service.applyStockMovement({ productId, type: 'SALE', quantity: 6 });

      await expect(service.applyStockMovement({ productId, type: 'SALE', quantity: 5 })).rejects.toMatchObject({
        statusCode: 409,
        details: { available: 4, requested: 5 },
      });
    });

    it('SALE can reserve exactly the sellable stock', async () => {
      const result = await getService().applyStockMovement({ productId, type: 'SALE', quantity: 10 });

      expect(result.inventory.quantityOnHand).toBe(0);
      expect(result.inventory.inStock).toBe(false);
    });

    it('SALE on a product without an inventory record fails with 409 (nothing sellable)', async () => {
      const noRecordId = seedProduct(mockPrisma, { erpAvailable: null });

      await expect(getService().applyStockMovement({ productId: noRecordId, type: 'SALE', quantity: 1 })).rejects.toMatchObject({
        statusCode: 409,
      });
      expect(mockPrisma.fixtures.movements).toHaveLength(0);
    });

    it('SALE is refused for an inactive product', async () => {
      const archivedId = seedProduct(mockPrisma, { productStatus: 'ARCHIVED' });

      await expect(getService().applyStockMovement({ productId: archivedId, type: 'SALE', quantity: 1 })).rejects.toMatchObject({
        statusCode: 400,
      });
    });

    it('ORDER_CANCELLED releases the reservation', async () => {
      const service = getService();
      await service.applyStockMovement({ productId, type: 'SALE', quantity: 4 });
      const result = await service.applyStockMovement({
        productId,
        type: 'ORDER_CANCELLED',
        quantity: 4,
        note: 'Order cancelled by customer',
      });

      expect(result.inventory.quantityOnHand).toBe(10);
      expect(result.movement).toMatchObject({ type: 'ORDER_CANCELLED', quantityDelta: 4 });
      expect(mockPrisma.fixtures.movements).toHaveLength(2);
      expect(inventoryOf(productId)?.reservedQuantity).toBe(0);
    });

    it('ORDER_CANCELLED never takes the reservation below zero', async () => {
      const result = await getService().applyStockMovement({ productId, type: 'ORDER_CANCELLED', quantity: 4 });

      expect(inventoryOf(productId)?.reservedQuantity).toBe(0);
      expect(result.movement.quantityDelta).toBe(0);
    });

    it('ORDER_CANCELLED is allowed for an inactive product', async () => {
      const archivedId = seedProduct(mockPrisma, { erpAvailable: 5, reserved: 2, productStatus: 'ARCHIVED' });

      await getService().applyStockMovement({ productId: archivedId, type: 'ORDER_CANCELLED', quantity: 2 });

      expect(inventoryOf(archivedId)?.reservedQuantity).toBe(0);
    });

    it('a changed ERP quantity never restores a reservation', async () => {
      const service = getService();
      await service.applyStockMovement({ productId, type: 'SALE', quantity: 4 });

      // The synchronisation SETs erpAvailable only; the local reservation stays until it is released.
      inventoryOf(productId)!.erpAvailable = 10;
      expect(sellableOf(productId)).toBe(6);
      inventoryOf(productId)!.erpAvailable = 20;
      expect(sellableOf(productId)).toBe(16);
      expect(inventoryOf(productId)?.reservedQuantity).toBe(4);
    });

    it.each([0, -2, 1.5])('rejects the non-positive or fractional quantity %s', async (quantity) => {
      await expect(getService().applyStockMovement({ productId, type: 'SALE', quantity })).rejects.toMatchObject({
        statusCode: 400,
      });
    });

    it('rejects the update when inventory changed concurrently', async () => {
      mockPrisma.inventory.updateMany.mockResolvedValueOnce({ count: 0 });

      await expect(getService().applyStockMovement({ productId, type: 'SALE', quantity: 1 })).rejects.toMatchObject({
        statusCode: 409,
      });
      expect(mockPrisma.fixtures.movements).toHaveLength(0);
    });

    it('returns 404 for a non-existent product', async () => {
      await expect(
        getService().applyStockMovement({ productId: generateUuidV7(), type: 'SALE', quantity: 1 }),
      ).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  // ===========================================================================
  // 4. BRANCH STOCK
  // ===========================================================================
  describe('InventoryService.getBranchStock', () => {
    it('returns the ERP stock rows of a product with branch names', async () => {
      const { branches, branchStocks } = mockPrisma.fixtures;
      const b1 = generateUuidV7();
      const b2 = generateUuidV7();
      branches.push({ id: b1, name: 'Riyadh' }, { id: b2, name: 'Jeddah' });
      branchStocks.push(
        { productId, branchId: b1, erpAvailable: 6 },
        { productId, branchId: b2, erpAvailable: 4 },
        { productId: generateUuidV7(), branchId: b1, erpAvailable: 99 },
      );

      await expect(getService().getBranchStock(productId)).resolves.toEqual([
        { branchId: b2, name: 'Jeddah', erpAvailable: 4 },
        { branchId: b1, name: 'Riyadh', erpAvailable: 6 },
      ]);
    });

    it('returns an empty list for a product without branch rows', async () => {
      await expect(getService().getBranchStock(productId)).resolves.toEqual([]);
    });
  });

  describe('InventoryService.assertBranchCanFulfil', () => {
    const lines = () => [{ productId, quantity: 3, label: 'Serum' }];

    it('skips products that have no ERP branch rows', async () => {
      await expect(getService().assertBranchCanFulfil(generateUuidV7(), lines())).resolves.toBeUndefined();
    });

    it('passes when the branch has enough stock', async () => {
      const branchId = generateUuidV7();
      mockPrisma.fixtures.branchStocks.push({ productId, branchId, erpAvailable: 3 });

      await expect(getService().assertBranchCanFulfil(branchId, lines())).resolves.toBeUndefined();
    });

    it('fails with 409 when the branch is short or has no row while other branches do', async () => {
      const branchId = generateUuidV7();
      const otherBranch = generateUuidV7();
      mockPrisma.fixtures.branchStocks.push({ productId, branchId, erpAvailable: 2 }, { productId, branchId: otherBranch, erpAvailable: 50 });

      await expect(getService().assertBranchCanFulfil(branchId, lines())).rejects.toMatchObject({
        statusCode: 409,
        details: { available: 2, requested: 3 },
      });
      await expect(getService().assertBranchCanFulfil(generateUuidV7(), lines())).rejects.toMatchObject({
        statusCode: 409,
        details: { available: 0, requested: 3 },
      });
    });

    it('sums duplicate lines of the same product', async () => {
      const branchId = generateUuidV7();
      mockPrisma.fixtures.branchStocks.push({ productId, branchId, erpAvailable: 5 });

      await expect(
        getService().assertBranchCanFulfil(branchId, [
          { productId, quantity: 3 },
          { productId, quantity: 3 },
        ]),
      ).rejects.toMatchObject({ statusCode: 409 });
    });
  });

  // ===========================================================================
  // 5. SECURITY
  // ===========================================================================
  describe('Security', () => {
    it('rejects requests without authentication with 401', async () => {
      const responses = await Promise.all([
        request(app).get(`/api/inventory/products/${productId}`),
        request(app).get(`/api/inventory/products/${productId}/movements`),
      ]);

      for (const res of responses) {
        expect(res.status).toBe(401);
      }
    });

    it('rejects an invalid token with 401', async () => {
      const res = await request(app)
        .get(`/api/inventory/products/${productId}`)
        .set('Authorization', 'Bearer not-a-valid-token');

      expect(res.status).toBe(401);
    });

    it('prevents CUSTOMER from viewing movement history with 403', async () => {
      const res = await request(app)
        .get(`/api/inventory/products/${productId}/movements`)
        .set('Authorization', `Bearer ${customer.token}`);

      expect(res.status).toBe(403);
    });

    it('rejects an ADMIN without inventory permissions with 403', async () => {
      const restricted = seedUser(mockPrisma, 'ADMIN');
      const res = await request(app)
        .get(`/api/inventory/products/${productId}/movements`)
        .set('Authorization', `Bearer ${restricted.token}`);

      expect(res.status).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');
    });

    it('allows SUPER_ADMIN to view movement history', async () => {
      const res = await request(app)
        .get(`/api/inventory/products/${productId}/movements`)
        .set('Authorization', `Bearer ${superAdmin.token}`);

      expect(res.status).toBe(200);
    });

    it('does not expose internal fields in responses', async () => {
      const res = await request(app)
        .get(`/api/inventory/products/${productId}`)
        .set('Authorization', `Bearer ${customer.token}`);

      expect(res.body.data.erpAvailable).toBeUndefined();
      expect(res.body.data.reservedQuantity).toBeUndefined();
      expect(res.body.data.updatedAt).toBeUndefined();
    });
  });

  // ===========================================================================
  // 6. TRANSACTIONS & MOVEMENT HISTORY
  // ===========================================================================
  describe('Transaction & movement history', () => {
    it('updates the reservation and creates the movement inside a single transaction', async () => {
      await getService().applyStockMovement({ productId, type: 'SALE', quantity: 2 });

      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
      expect(inventoryOf(productId)?.reservedQuantity).toBe(2);
      expect(mockPrisma.fixtures.movements).toHaveLength(1);
    });

    it('joins the caller transaction when one is supplied', async () => {
      await getService().applyStockMovement({ productId, type: 'SALE', quantity: 2 }, mockPrisma as never);

      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
      expect(inventoryOf(productId)?.reservedQuantity).toBe(2);
    });

    it('rolls back the reservation when movement creation fails', async () => {
      mockPrisma.inventoryMovement.create.mockRejectedValueOnce(new Error('DB write failed'));

      await expect(getService().applyStockMovement({ productId, type: 'SALE', quantity: 2 })).rejects.toThrow('DB write failed');

      expect(inventoryOf(productId)?.reservedQuantity).toBe(0);
      expect(mockPrisma.fixtures.movements).toHaveLength(0);
    });

    it('returns paginated movement history newest first for admins', async () => {
      const service = getService();
      await service.applyStockMovement({ productId, type: 'SALE', quantity: 1 });
      await service.applyStockMovement({ productId, type: 'SALE', quantity: 2 });
      await service.applyStockMovement({ productId, type: 'ORDER_CANCELLED', quantity: 3 });

      const res = await request(app)
        .get(`/api/inventory/products/${productId}/movements?page=1&limit=2`)
        .set('Authorization', `Bearer ${admin.token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items).toHaveLength(2);
      expect(res.body.data.items[0]).toMatchObject({ productId, type: 'ORDER_CANCELLED' });
      expect(res.body.data.items[0].variantId).toBeUndefined();
      expect(res.body.data.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
    });

    it('returns 404 for movement history of a non-existent product', async () => {
      const res = await request(app)
        .get(`/api/inventory/products/${generateUuidV7()}/movements`)
        .set('Authorization', `Bearer ${admin.token}`);

      expect(res.status).toBe(404);
    });
  });
});
