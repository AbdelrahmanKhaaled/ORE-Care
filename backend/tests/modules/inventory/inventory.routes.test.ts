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

interface VariantFixture {
  id: string;
  productId: string;
  isActive: boolean;
}

interface InventoryFixture {
  variantId: string;
  quantityOnHand: number;
  lowStockThreshold: number;
  updatedAt: Date;
}

interface MovementFixture {
  id: string;
  variantId: string;
  type: string;
  quantityDelta: number;
  quantityAfter: number;
  orderId: string | null;
  performedBy: string | null;
  note: string | null;
  createdAt: Date;
}

function createInMemoryInventoryPrisma() {
  const users: UserFixture[] = [];
  const products: ProductFixture[] = [];
  const variants: VariantFixture[] = [];
  const inventories: InventoryFixture[] = [];
  const movements: MovementFixture[] = [];
  const grants: Array<{ userId: string; code: string }> = [];
  const auditLogs: Array<Record<string, unknown>> = [];
  const auditControl = { fail: false };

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
    productVariant: {
      findUnique: vi.fn(async ({ where }) => {
        const variant = variants.find((v) => v.id === where.id);
        if (!variant) return null;
        const product = products.find((p) => p.id === variant.productId);
        if (!product) return null;
        return {
          id: variant.id,
          productId: variant.productId,
          isActive: variant.isActive,
          product: { id: product.id, status: product.status, deletedAt: product.deletedAt },
        };
      }),
    },
    inventory: {
      findUnique: vi.fn(async ({ where }) => {
        const inv = inventories.find((i) => i.variantId === where.variantId);
        return inv ? { ...inv } : null;
      }),
      findMany: vi.fn(async ({ where }) =>
        inventories.filter((i) => where.variantId.in.includes(i.variantId)).map((i) => ({ ...i })),
      ),
      create: vi.fn(async ({ data }) => {
        const inv = {
          variantId: data.variantId,
          quantityOnHand: data.quantityOnHand ?? 0,
          lowStockThreshold: data.lowStockThreshold ?? 5,
          updatedAt: new Date(),
        };
        inventories.push(inv);
        return { ...inv };
      }),
      updateMany: vi.fn(async ({ where, data }) => {
        let count = 0;
        for (const inv of inventories) {
          if (inv.variantId === where.variantId && inv.quantityOnHand === where.quantityOnHand) {
            inv.quantityOnHand = data.quantityOnHand;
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
          .filter((m) => m.variantId === where.variantId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return matched.slice(skip, take !== undefined ? skip + take : undefined);
      }),
      count: vi.fn(async ({ where }) => movements.filter((m) => m.variantId === where.variantId).length),
    },
    adminAuditLog: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        if (auditControl.fail) throw new Error('audit store unavailable');
        auditLogs.push(data);
        return data;
      }),
    },
    fixtures: { users, products, variants, inventories, movements, grants, auditLogs, auditControl },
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

function seedVariant(
  mockPrisma: MockPrisma,
  options: {
    quantity?: number | null;
    variantActive?: boolean;
    productStatus?: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  } = {},
) {
  const { quantity = 10, variantActive = true, productStatus = 'ACTIVE' } = options;
  const productId = generateUuidV7();
  const variantId = generateUuidV7();
  mockPrisma.fixtures.products.push({ id: productId, status: productStatus, deletedAt: null });
  mockPrisma.fixtures.variants.push({ id: variantId, productId, isActive: variantActive });
  if (quantity !== null) {
    mockPrisma.fixtures.inventories.push({
      variantId,
      quantityOnHand: quantity,
      lowStockThreshold: 5,
      updatedAt: new Date(),
    });
  }
  return variantId;
}

describe('Inventory Module Integration Tests', () => {
  let app: Express;
  let mockPrisma: MockPrisma;
  let customer: { id: string; token: string };
  let admin: { id: string; token: string };
  let superAdmin: { id: string; token: string };
  let variantId: string;

  const quantityOf = (id: string) =>
    mockPrisma.fixtures.inventories.find((i) => i.variantId === id)?.quantityOnHand;

  beforeEach(() => {
    mockPrisma = createInMemoryInventoryPrisma();
    app = createApp({ config: env, appInfo, prisma: mockPrisma as unknown as PrismaClient });

    customer = seedUser(mockPrisma, 'CUSTOMER');
    admin = seedUser(mockPrisma, 'ADMIN');
    mockPrisma.fixtures.grants.push(
      { userId: admin.id, code: 'INVENTORY_VIEW' },
      { userId: admin.id, code: 'INVENTORY_ADJUST' },
    );
    superAdmin = seedUser(mockPrisma, 'SUPER_ADMIN');
    variantId = seedVariant(mockPrisma, { quantity: 10 });
  });

  // ===========================================================================
  // 1. AVAILABILITY (GET /api/inventory/variants/:variantId)
  // ===========================================================================
  describe('GET /api/inventory/variants/:variantId', () => {
    it('returns inventory of an existing active variant', async () => {
      const res = await request(app)
        .get(`/api/inventory/variants/${variantId}`)
        .set('Authorization', `Bearer ${customer.token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toEqual({
        variantId,
        quantityOnHand: 10,
        lowStockThreshold: 5,
        inStock: true,
      });
    });

    it('is also reachable under the configured API prefix', async () => {
      const res = await request(app)
        .get(`${env.API_PREFIX}/inventory/variants/${variantId}`)
        .set('Authorization', `Bearer ${customer.token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.variantId).toBe(variantId);
    });

    it('reports out of stock when quantity is zero', async () => {
      const emptyVariantId = seedVariant(mockPrisma, { quantity: 0 });
      const res = await request(app)
        .get(`/api/inventory/variants/${emptyVariantId}`)
        .set('Authorization', `Bearer ${customer.token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.quantityOnHand).toBe(0);
      expect(res.body.data.inStock).toBe(false);
    });

    it('returns zero stock for an active variant without an inventory record', async () => {
      const noRecordVariantId = seedVariant(mockPrisma, { quantity: null });
      const res = await request(app)
        .get(`/api/inventory/variants/${noRecordVariantId}`)
        .set('Authorization', `Bearer ${customer.token}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        variantId: noRecordVariantId,
        quantityOnHand: 0,
        lowStockThreshold: 5,
        inStock: false,
      });
    });

    it('returns 404 for a non-existent variant', async () => {
      const res = await request(app)
        .get(`/api/inventory/variants/${generateUuidV7()}`)
        .set('Authorization', `Bearer ${customer.token}`);

      expect(res.status).toBe(404);
      expect(res.body.code).toBe('NOT_FOUND');
    });

    it('returns 422 for a malformed variant ID', async () => {
      const res = await request(app)
        .get('/api/inventory/variants/not-a-uuid')
        .set('Authorization', `Bearer ${customer.token}`);

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it('hides stock of an inactive variant with 404', async () => {
      const inactiveVariantId = seedVariant(mockPrisma, { variantActive: false });
      const res = await request(app)
        .get(`/api/inventory/variants/${inactiveVariantId}`)
        .set('Authorization', `Bearer ${customer.token}`);

      expect(res.status).toBe(404);
      expect(res.body.data).toBeUndefined();
    });

    it('hides stock of a variant whose product is not published', async () => {
      const draftVariantId = seedVariant(mockPrisma, { productStatus: 'DRAFT' });
      const res = await request(app)
        .get(`/api/inventory/variants/${draftVariantId}`)
        .set('Authorization', `Bearer ${admin.token}`);

      expect(res.status).toBe(404);
    });
  });

  // ===========================================================================
  // 2. STOCK ADJUSTMENT (PATCH /api/inventory/variants/:variantId/adjust)
  // ===========================================================================
  describe('PATCH /api/inventory/variants/:variantId/adjust', () => {
    const adjust = (id: string, token: string, body: Record<string, unknown>) =>
      request(app)
        .patch(`/api/inventory/variants/${id}/adjust`)
        .set('Authorization', `Bearer ${token}`)
        .send(body);

    it('RESTOCK increases quantity', async () => {
      const res = await adjust(variantId, admin.token, {
        quantity: 15,
        movementType: 'RESTOCK',
        note: 'Supplier delivery',
      });

      expect(res.status).toBe(200);
      expect(res.body.data.inventory.quantityOnHand).toBe(25);
      expect(res.body.data.inventory.inStock).toBe(true);
      expect(res.body.data.movement).toMatchObject({
        variantId,
        type: 'RESTOCK',
        quantityDelta: 15,
        quantityAfter: 25,
        performedBy: admin.id,
        note: 'Supplier delivery',
        orderId: null,
      });
      expect(quantityOf(variantId)).toBe(25);
    });

    it('RETURN increases quantity', async () => {
      const res = await adjust(variantId, admin.token, { quantity: 2, movementType: 'RETURN' });

      expect(res.status).toBe(200);
      expect(res.body.data.inventory.quantityOnHand).toBe(12);
      expect(res.body.data.movement.quantityDelta).toBe(2);
      expect(res.body.data.movement.type).toBe('RETURN');
    });

    it('ADJUSTMENT applies a signed correction (decrease)', async () => {
      const res = await adjust(variantId, admin.token, {
        quantity: -4,
        movementType: 'ADJUSTMENT',
        note: 'Damaged units',
      });

      expect(res.status).toBe(200);
      expect(res.body.data.inventory.quantityOnHand).toBe(6);
      expect(res.body.data.movement.quantityDelta).toBe(-4);
      expect(res.body.data.movement.quantityAfter).toBe(6);
    });

    it('ADJUSTMENT applies a signed correction (increase)', async () => {
      const res = await adjust(variantId, admin.token, { quantity: 3, movementType: 'ADJUSTMENT' });

      expect(res.status).toBe(200);
      expect(res.body.data.inventory.quantityOnHand).toBe(13);
    });

    it('prevents stock from becoming negative', async () => {
      const res = await adjust(variantId, admin.token, { quantity: -11, movementType: 'ADJUSTMENT' });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('BAD_REQUEST');
      expect(quantityOf(variantId)).toBe(10);
      expect(mockPrisma.fixtures.movements).toHaveLength(0);
    });

    it('creates the inventory record on first restock of a variant without one', async () => {
      const noRecordVariantId = seedVariant(mockPrisma, { quantity: null });
      const res = await adjust(noRecordVariantId, admin.token, { quantity: 7, movementType: 'RESTOCK' });

      expect(res.status).toBe(200);
      expect(res.body.data.inventory.quantityOnHand).toBe(7);
      expect(quantityOf(noRecordVariantId)).toBe(7);
    });

    it('allows restocking a variant of a draft product before launch', async () => {
      const draftVariantId = seedVariant(mockPrisma, { quantity: 0, productStatus: 'DRAFT' });
      const res = await adjust(draftVariantId, admin.token, { quantity: 5, movementType: 'RESTOCK' });

      expect(res.status).toBe(200);
      expect(quantityOf(draftVariantId)).toBe(5);
    });

    it('rejects stock changes on an inactive variant', async () => {
      const inactiveVariantId = seedVariant(mockPrisma, { variantActive: false });
      const res = await adjust(inactiveVariantId, admin.token, { quantity: 5, movementType: 'RESTOCK' });

      expect(res.status).toBe(400);
      expect(quantityOf(inactiveVariantId)).toBe(10);
      expect(mockPrisma.fixtures.movements).toHaveLength(0);
    });

    it('returns 404 when adjusting a non-existent variant', async () => {
      const res = await adjust(generateUuidV7(), admin.token, { quantity: 5, movementType: 'RESTOCK' });

      expect(res.status).toBe(404);
    });

    it.each([
      [{ quantity: 0, movementType: 'RESTOCK' }],
      [{ quantity: -5, movementType: 'RESTOCK' }],
      [{ quantity: -1, movementType: 'RETURN' }],
      [{ quantity: 1.5, movementType: 'RESTOCK' }],
      [{ quantity: '5', movementType: 'RESTOCK' }],
      [{ quantity: 5, movementType: 'SALE' }],
      [{ quantity: 5, movementType: 'ORDER_CANCELLED' }],
      [{ quantity: 5 }],
      [{ quantity: 5, movementType: 'RESTOCK', note: 'x'.repeat(256) }],
    ])('rejects invalid payload %j with 422', async (body) => {
      const res = await adjust(variantId, admin.token, body);

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(quantityOf(variantId)).toBe(10);
    });
  });

  // ===========================================================================
  // 3. INTERNAL STOCK MOVEMENTS (SALE / ORDER_CANCELLED via service)
  // ===========================================================================
  describe('InventoryService.applyStockMovement', () => {
    const getService = () =>
      createInventoryModule({ database: mockPrisma as unknown as PrismaClient }).service;

    it('SALE decreases quantity', async () => {
      const result = await getService().applyStockMovement({
        variantId,
        type: 'SALE',
        quantity: 3,
        performedBy: admin.id,
      });

      expect(result.inventory.quantityOnHand).toBe(7);
      expect(result.movement.quantityDelta).toBe(-3);
      expect(result.movement.type).toBe('SALE');
      expect(quantityOf(variantId)).toBe(7);
    });

    it('SALE cannot sell more than available stock', async () => {
      await expect(
        getService().applyStockMovement({ variantId, type: 'SALE', quantity: 11 }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });

      expect(quantityOf(variantId)).toBe(10);
      expect(mockPrisma.fixtures.movements).toHaveLength(0);
    });

    it('SALE can sell exactly the available stock', async () => {
      const result = await getService().applyStockMovement({ variantId, type: 'SALE', quantity: 10 });

      expect(result.inventory.quantityOnHand).toBe(0);
      expect(result.inventory.inStock).toBe(false);
    });

    it('ORDER_CANCELLED restores quantity after a sale', async () => {
      const service = getService();
      await service.applyStockMovement({ variantId, type: 'SALE', quantity: 4 });
      const result = await service.applyStockMovement({
        variantId,
        type: 'ORDER_CANCELLED',
        quantity: 4,
        note: 'Order cancelled by customer',
      });

      expect(result.inventory.quantityOnHand).toBe(10);
      expect(result.movement.type).toBe('ORDER_CANCELLED');
      expect(result.movement.quantityDelta).toBe(4);
      expect(mockPrisma.fixtures.movements).toHaveLength(2);
    });

    it('rejects non-positive quantity for non-adjustment movements', async () => {
      await expect(
        getService().applyStockMovement({ variantId, type: 'SALE', quantity: -2 }),
      ).rejects.toMatchObject({ statusCode: 400 });
    });

    it('rejects the update when inventory changed concurrently', async () => {
      mockPrisma.inventory.updateMany.mockResolvedValueOnce({ count: 0 });

      await expect(
        getService().applyStockMovement({ variantId, type: 'RESTOCK', quantity: 1 }),
      ).rejects.toMatchObject({ statusCode: 409 });
      expect(mockPrisma.fixtures.movements).toHaveLength(0);
    });
  });

  // ===========================================================================
  // 4. SECURITY
  // ===========================================================================
  describe('Security', () => {
    it('rejects requests without authentication with 401', async () => {
      const responses = await Promise.all([
        request(app).get(`/api/inventory/variants/${variantId}`),
        request(app)
          .patch(`/api/inventory/variants/${variantId}/adjust`)
          .send({ quantity: 5, movementType: 'RESTOCK' }),
        request(app).get(`/api/inventory/variants/${variantId}/movements`),
      ]);

      for (const res of responses) {
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('UNAUTHORIZED');
      }
      expect(quantityOf(variantId)).toBe(10);
    });

    it('rejects an invalid token with 401', async () => {
      const res = await request(app)
        .get(`/api/inventory/variants/${variantId}`)
        .set('Authorization', 'Bearer invalid.token.value');

      expect(res.status).toBe(401);
    });

    it('prevents CUSTOMER from adjusting stock with 403', async () => {
      const res = await request(app)
        .patch(`/api/inventory/variants/${variantId}/adjust`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ quantity: 100, movementType: 'RESTOCK' });

      expect(res.status).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');
      expect(quantityOf(variantId)).toBe(10);
      expect(mockPrisma.fixtures.movements).toHaveLength(0);
    });

    it('prevents CUSTOMER from viewing movement history with 403', async () => {
      const res = await request(app)
        .get(`/api/inventory/variants/${variantId}/movements`)
        .set('Authorization', `Bearer ${customer.token}`);

      expect(res.status).toBe(403);
    });

    it('allows ADMIN to adjust stock', async () => {
      const res = await request(app)
        .patch(`/api/inventory/variants/${variantId}/adjust`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ quantity: 1, movementType: 'RESTOCK' });

      expect(res.status).toBe(200);
      expect(res.body.data.movement.performedBy).toBe(admin.id);
    });

    it('rejects an ADMIN without inventory permissions with 403 and leaves stock untouched', async () => {
      const restricted = seedUser(mockPrisma, 'ADMIN');

      const [adjust, movements] = await Promise.all([
        request(app)
          .patch(`/api/inventory/variants/${variantId}/adjust`)
          .set('Authorization', `Bearer ${restricted.token}`)
          .send({ quantity: 5, movementType: 'RESTOCK' }),
        request(app)
          .get(`/api/inventory/variants/${variantId}/movements`)
          .set('Authorization', `Bearer ${restricted.token}`),
      ]);

      expect(adjust.status).toBe(403);
      expect(movements.status).toBe(403);
      expect(quantityOf(variantId)).toBe(10);
      expect(mockPrisma.fixtures.movements).toHaveLength(0);
    });

    it('requires INVENTORY_ADJUST to adjust even when INVENTORY_VIEW is granted', async () => {
      const viewer = seedUser(mockPrisma, 'ADMIN');
      mockPrisma.fixtures.grants.push({ userId: viewer.id, code: 'INVENTORY_VIEW' });

      const movements = await request(app)
        .get(`/api/inventory/variants/${variantId}/movements`)
        .set('Authorization', `Bearer ${viewer.token}`);
      const adjust = await request(app)
        .patch(`/api/inventory/variants/${variantId}/adjust`)
        .set('Authorization', `Bearer ${viewer.token}`)
        .send({ quantity: 5, movementType: 'RESTOCK' });

      expect(movements.status).toBe(200);
      expect(adjust.status).toBe(403);
      expect(quantityOf(variantId)).toBe(10);
    });

    it('allows SUPER_ADMIN to adjust stock', async () => {
      const res = await request(app)
        .patch(`/api/inventory/variants/${variantId}/adjust`)
        .set('Authorization', `Bearer ${superAdmin.token}`)
        .send({ quantity: 1, movementType: 'RESTOCK' });

      expect(res.status).toBe(200);
      expect(res.body.data.movement.performedBy).toBe(superAdmin.id);
    });

    it('does not expose internal fields in responses', async () => {
      const res = await request(app)
        .get(`/api/inventory/variants/${variantId}`)
        .set('Authorization', `Bearer ${customer.token}`);

      expect(Object.keys(res.body.data).sort()).toEqual(
        ['inStock', 'lowStockThreshold', 'quantityOnHand', 'variantId'].sort(),
      );
    });
  });

  describe('Audit trail', () => {
    const adjust = (body: Record<string, unknown>, token = admin.token) =>
      request(app)
        .patch(`/api/inventory/variants/${variantId}/adjust`)
        .set('Authorization', `Bearer ${token}`)
        .set('User-Agent', 'inventory-audit-test')
        .send(body);

    it('records a STOCK_ADJUSTMENT by the authenticated admin', async () => {
      const res = await adjust({ quantity: 5, movementType: 'RESTOCK', adminId: superAdmin.id });

      expect(res.status).toBe(200);
      expect(mockPrisma.fixtures.auditLogs).toHaveLength(1);
      expect(mockPrisma.fixtures.auditLogs[0]).toMatchObject({
        admin: { connect: { id: admin.id } },
        action: 'STOCK_ADJUSTMENT',
        module: 'INVENTORY',
        entityType: 'ProductVariant',
        entityId: variantId,
        oldValue: { quantityOnHand: 10 },
        newValue: { quantityOnHand: 15, movementType: 'RESTOCK', quantityDelta: 5 },
        userAgent: 'inventory-audit-test',
      });
    });

    it('records the proxy-resolved client IP, not a spoofed X-Forwarded-For entry', async () => {
      const res = await request(app)
        .patch(`/api/inventory/variants/${variantId}/adjust`)
        .set('Authorization', `Bearer ${admin.token}`)
        .set('X-Forwarded-For', '203.0.113.66, 198.51.100.7')
        .send({ quantity: 1, movementType: 'RESTOCK' });

      expect(res.status).toBe(200);
      expect(mockPrisma.fixtures.auditLogs[0]?.ipAddress).toBe('198.51.100.7');
    });

    it('does not audit a rejected adjustment', async () => {
      const res = await adjust({ quantity: -50, movementType: 'ADJUSTMENT' });

      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(quantityOf(variantId)).toBe(10);
      expect(mockPrisma.fixtures.auditLogs).toHaveLength(0);
    });

    it('keeps the adjustment when the audit write fails', async () => {
      mockPrisma.fixtures.auditControl.fail = true;
      const res = await adjust({ quantity: 3, movementType: 'RESTOCK' });

      expect(res.status).toBe(200);
      expect(quantityOf(variantId)).toBe(13);
      expect(mockPrisma.fixtures.movements).toHaveLength(1);
      expect(mockPrisma.fixtures.auditLogs).toHaveLength(0);
    });
  });

  // ===========================================================================
  // 5. DATABASE TRANSACTION & MOVEMENT HISTORY
  // ===========================================================================
  describe('Transaction & movement history', () => {
    it('updates inventory and creates movement inside a single transaction', async () => {
      const res = await request(app)
        .patch(`/api/inventory/variants/${variantId}/adjust`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ quantity: 5, movementType: 'RESTOCK', note: 'Batch #42' });

      expect(res.status).toBe(200);
      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
      expect(mockPrisma.inventory.updateMany).toHaveBeenCalledWith({
        where: { variantId, quantityOnHand: 10 },
        data: { quantityOnHand: 15 },
      });
      expect(quantityOf(variantId)).toBe(15);

      expect(mockPrisma.fixtures.movements).toHaveLength(1);
      expect(mockPrisma.fixtures.movements[0]).toMatchObject({
        variantId,
        type: 'RESTOCK',
        quantityDelta: 5,
        quantityAfter: 15,
        performedBy: admin.id,
        note: 'Batch #42',
      });
    });

    it('rolls back the inventory update when movement creation fails', async () => {
      mockPrisma.inventoryMovement.create.mockRejectedValueOnce(new Error('DB write failed'));

      const res = await request(app)
        .patch(`/api/inventory/variants/${variantId}/adjust`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ quantity: 5, movementType: 'RESTOCK' });

      expect(res.status).toBe(500);
      expect(quantityOf(variantId)).toBe(10);
      expect(mockPrisma.fixtures.movements).toHaveLength(0);
    });

    it('returns paginated movement history newest first for admins', async () => {
      for (const quantity of [1, 2, 3]) {
        await request(app)
          .patch(`/api/inventory/variants/${variantId}/adjust`)
          .set('Authorization', `Bearer ${admin.token}`)
          .send({ quantity, movementType: 'RESTOCK' });
      }

      const res = await request(app)
        .get(`/api/inventory/variants/${variantId}/movements?page=1&limit=2`)
        .set('Authorization', `Bearer ${superAdmin.token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items).toHaveLength(2);
      expect(res.body.data.items[0].quantityDelta).toBe(3);
      expect(res.body.data.items[0].quantityAfter).toBe(16);
      expect(res.body.data.items[1].quantityDelta).toBe(2);
      expect(res.body.data.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
    });

    it('returns 404 for movement history of a non-existent variant', async () => {
      const res = await request(app)
        .get(`/api/inventory/variants/${generateUuidV7()}/movements`)
        .set('Authorization', `Bearer ${admin.token}`);

      expect(res.status).toBe(404);
    });
  });
});
