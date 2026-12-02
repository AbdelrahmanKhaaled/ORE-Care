import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { generateUuidV7 } from '@/common/utils/uuid.js';

import { bearer, buildFullApp, createPrismaStub, grantAllAdminPermissions, makeUser, registerUsers, type PrismaStub } from './admin.test-helpers.js';

const ID = generateUuidV7();

const ADMIN_ROUTES: Array<['get' | 'post' | 'patch' | 'delete', string]> = [
  ['get', '/dashboard'],
  ['get', '/analytics'],
  ['get', '/products'],
  ['get', `/products/${ID}`],
  ['patch', `/products/${ID}`],
  ['get', '/categories'],
  ['get', `/categories/${ID}`],
  ['get', '/brands'],
  ['get', `/brands/${ID}`],
  ['get', '/branches'],
  ['get', '/orders'],
  ['get', `/orders/${ID}`],
  ['patch', `/orders/${ID}/status`],
  ['get', '/users'],
  ['get', `/users/${ID}`],
  ['patch', `/users/${ID}/status`],
  ['get', '/inventory'],
  ['get', `/inventory/${ID}/movements`],
  ['get', '/reviews'],
  ['patch', `/reviews/${ID}/status`],
  ['get', '/carts/abandoned'],
  ['get', `/carts/abandoned/${ID}`],
];

/** ERP-owned data has no write endpoints: these no longer exist (404 for an authorised admin). */
const REMOVED_ROUTES: Array<['post' | 'patch' | 'delete', string]> = [
  ['post', '/products'],
  ['delete', `/products/${ID}`],
  ['post', '/categories'],
  ['patch', `/categories/${ID}`],
  ['delete', `/categories/${ID}`],
  ['post', '/brands'],
  ['patch', `/brands/${ID}`],
  ['delete', `/brands/${ID}`],
  ['patch', `/inventory/${ID}/adjust`],
];

function stubEmptyDashboard(db: PrismaStub) {
  db.user!.count!.mockResolvedValue(0);
  db.order!.groupBy!.mockResolvedValue([]);
  db.order!.aggregate!.mockResolvedValue({ _sum: { totalAmount: null } });
  db.product!.findMany!.mockResolvedValue([]);
  db.product!.count!.mockResolvedValue(0);
  db.order!.findMany!.mockResolvedValue([]);
  db.order!.count!.mockResolvedValue(0);
}

describe('Admin Module – access control & dashboard', () => {
  let app: Express;
  let db: PrismaStub;
  let customer: ReturnType<typeof makeUser>;
  let admin: ReturnType<typeof makeUser>;
  let superAdmin: ReturnType<typeof makeUser>;
  let suspendedAdmin: ReturnType<typeof makeUser>;

  beforeEach(() => {
    db = createPrismaStub();
    customer = makeUser('CUSTOMER');
    admin = makeUser('ADMIN');
    superAdmin = makeUser('SUPER_ADMIN');
    suspendedAdmin = makeUser('ADMIN', { status: 'SUSPENDED' });
    registerUsers(db, [customer.user, admin.user, superAdmin.user, suspendedAdmin.user]);
    grantAllAdminPermissions(db);
    app = buildFullApp(db);
  });

  // ===========================================================================
  // 1. PERMISSIONS
  // ===========================================================================
  describe('Permissions', () => {
    it.each(ADMIN_ROUTES)('%s %s requires authentication (401)', async (method, path) => {
      const res = await request(app)[method](`/api/admin${path}`).send({});
      expect(res.status).toBe(401);
    });

    it.each(ADMIN_ROUTES)('%s %s is forbidden for CUSTOMER (403)', async (method, path) => {
      const res = await request(app)[method](`/api/admin${path}`).set(bearer(customer.token)).send({});

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it.each(REMOVED_ROUTES)('%s %s no longer exists (404 for an admin, 403 for a customer)', async (method, path) => {
      const asAdmin = await request(app)[method](`/api/admin${path}`).set(bearer(admin.token)).send({});
      const asCustomer = await request(app)[method](`/api/admin${path}`).set(bearer(customer.token)).send({});

      expect(asAdmin.status).toBe(404);
      expect(asCustomer.status).toBe(403);
      expect(db.product!.create).not.toHaveBeenCalled();
      expect(db.brand!.create).not.toHaveBeenCalled();
      expect(db.category!.create).not.toHaveBeenCalled();
    });

    it('does not touch any admin data for a forbidden request', async () => {
      await request(app).get('/api/admin/products').set(bearer(customer.token));
      await request(app).get('/api/admin/users').set(bearer(customer.token));

      expect(db.product!.findMany).not.toHaveBeenCalled();
      expect(db.user!.findMany).not.toHaveBeenCalled();
    });

    it('rejects a suspended admin', async () => {
      const res = await request(app).get('/api/admin/dashboard').set(bearer(suspendedAdmin.token));
      expect(res.status).toBe(403);
    });

    it('allows ADMIN and SUPER_ADMIN', async () => {
      stubEmptyDashboard(db);

      const asAdmin = await request(app).get('/api/admin/dashboard').set(bearer(admin.token));
      const asSuper = await request(app).get('/api/admin/dashboard').set(bearer(superAdmin.token));

      expect(asAdmin.status).toBe(200);
      expect(asSuper.status).toBe(200);
    });

    it('is also mounted under the configured API prefix', async () => {
      stubEmptyDashboard(db);
      const res = await request(app).get('/api/v1/admin/dashboard').set(bearer(admin.token));
      expect(res.status).toBe(200);
    });

    it('validates input only after the role check (422 for admins)', async () => {
      const res = await request(app).get('/api/admin/products/not-a-uuid').set(bearer(admin.token));

      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  // ===========================================================================
  // 2. DASHBOARD
  // ===========================================================================
  describe('Dashboard', () => {
    it('returns totals, low stock and recent orders', async () => {
      const serumId = generateUuidV7();
      const tonerId = generateUuidV7();

      db.user!.count!.mockResolvedValue(42);
      db.order!.groupBy!.mockResolvedValue([
        { status: 'PENDING', _count: { _all: 3 } },
        { status: 'DELIVERED', _count: { _all: 5 } },
        { status: 'CANCELLED', _count: { _all: 2 } },
      ]);
      db.order!.aggregate!.mockResolvedValue({ _sum: { totalAmount: '1500.50' } });
      db.$queryRaw!.mockResolvedValue([{ product_id: serumId }]);
      db.product!.findMany!.mockResolvedValue([
        {
          id: serumId,
          name: 'Serum',
          sku: 'SERUM-30',
          inventory: { erpAvailable: 4, reservedQuantity: 2, lowStockThreshold: 5 },
        },
        { id: tonerId, name: 'Toner', sku: null, inventory: null },
      ]);
      db.product!.count!.mockResolvedValue(2);
      db.order!.findMany!.mockResolvedValue([
        {
          id: generateUuidV7(),
          orderNumber: 'ORE-20260928-AAAA1111',
          status: 'PENDING',
          totalAmount: '250.00',
          currency: 'SAR',
          placedAt: new Date('2026-09-28T10:00:00Z'),
          _count: { items: 2 },
          items: [],
          payments: [{ status: 'PENDING' }],
        },
      ]);
      db.order!.count!.mockResolvedValue(10);

      const res = await request(app).get('/api/admin/dashboard').set(bearer(admin.token));

      expect(res.status).toBe(200);
      expect(res.body.data.totals).toEqual({
        users: 42,
        orders: 10,
        revenue: 1500.5,
        pendingOrders: 3,
        deliveredOrders: 5,
        lowStockProducts: 2,
      });
      expect(res.body.data.currency).toBe('SAR');
      expect(res.body.data.lowStock).toEqual([
        {
          productId: serumId,
          productName: 'Serum',
          sku: 'SERUM-30',
          erpAvailable: 4,
          reservedQuantity: 2,
          sellable: 2,
          lowStockThreshold: 5,
        },
        {
          productId: tonerId,
          productName: 'Toner',
          sku: null,
          erpAvailable: 0,
          reservedQuantity: 0,
          sellable: 0,
          lowStockThreshold: 5,
        },
      ]);
      expect(res.body.data.recentOrders).toHaveLength(1);
      expect(res.body.data.recentOrders[0]).toMatchObject({ orderNumber: 'ORE-20260928-AAAA1111', totalAmount: 250 });
    });

    it('lists only active, non-deleted products (or products without stock rows) as low stock', async () => {
      stubEmptyDashboard(db);
      db.$queryRaw!.mockResolvedValue([{ product_id: 'low-1' }]);

      await request(app).get('/api/admin/dashboard').set(bearer(admin.token));

      const where = db.product!.findMany!.mock.calls[0]![0].where;
      expect(where).toEqual({
        status: 'ACTIVE',
        deletedAt: null,
        OR: [{ inventory: null }, { id: { in: ['low-1'] } }],
      });
    });

    it('counts customers only and realised revenue only', async () => {
      stubEmptyDashboard(db);

      const res = await request(app).get('/api/admin/dashboard').set(bearer(admin.token));

      expect(res.body.data.totals.revenue).toBe(0);
      expect(db.user!.count).toHaveBeenCalledWith({ where: { role: 'CUSTOMER', deletedAt: null } });
      expect(db.order!.aggregate).toHaveBeenCalledWith(
        expect.objectContaining({ where: { status: { in: ['DELIVERED', 'PICKED_UP'] } } }),
      );
      expect(db.order!.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 0, take: 5 }));
    });
  });
});
