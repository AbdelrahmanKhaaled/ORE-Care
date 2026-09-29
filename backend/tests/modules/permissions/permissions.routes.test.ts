import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { generateUuidV7 } from '@/common/utils/uuid.js';

import {
  bearer,
  buildAdminApp,
  buildFullApp,
  createPrismaStub,
  createServiceMocks,
  makeUser,
  registerUsers,
  type PrismaStub,
  type ServiceMocks,
} from '../admin/admin.test-helpers.js';

const PASSWORD = 'Clinic-Admin-2026';

function grantCodes(db: PrismaStub, userId: string, codes: readonly string[]) {
  db.adminPermission!.findFirst!.mockImplementation(
    async ({ where }: { where: { userId: string; permission: { code: string } } }) => {
      if (where.userId === userId && codes.includes(where.permission.code)) {
        return { id: 'granted' };
      }
      return null;
    },
  );
}

describe('Admin permissions and audit', () => {
  let app: Express;
  let db: PrismaStub;
  let services: ServiceMocks;
  let customer: ReturnType<typeof makeUser>;
  let admin: ReturnType<typeof makeUser>;
  let otherAdmin: ReturnType<typeof makeUser>;
  let superAdmin: ReturnType<typeof makeUser>;
  let auditLogs: Array<Record<string, unknown>>;

  beforeEach(() => {
    db = createPrismaStub();
    services = createServiceMocks();
    customer = makeUser('CUSTOMER');
    admin = makeUser('ADMIN');
    otherAdmin = makeUser('ADMIN');
    superAdmin = makeUser('SUPER_ADMIN');
    registerUsers(db, [customer.user, admin.user, otherAdmin.user, superAdmin.user]);
    auditLogs = [];
    db.adminAuditLog!.create!.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      auditLogs.push(data);
      return data;
    });
    db.adminAuditLog!.findMany!.mockResolvedValue([]);
    db.adminAuditLog!.count!.mockResolvedValue(0);
    app = buildAdminApp(db, services);
  });

  describe('authentication', () => {
    it('rejects a missing token with 401', async () => {
      const res = await request(app).get('/api/admin/products');
      expect(res.status).toBe(401);
      expect(db.adminPermission!.findFirst).not.toHaveBeenCalled();
    });

    it('rejects an invalid token with 401', async () => {
      const res = await request(app).get('/api/admin/products').set(bearer('not-a-valid-token'));
      expect(res.status).toBe(401);
    });
  });

  describe('roles', () => {
    it('rejects CUSTOMER', async () => {
      const res = await request(app).get('/api/admin/products').set(bearer(customer.token));
      expect(res.status).toBe(403);
      expect(db.product!.findMany).not.toHaveBeenCalled();
    });

    it('allows ADMIN only when the permission is assigned', async () => {
      db.product!.findMany!.mockResolvedValue([]);
      db.product!.count!.mockResolvedValue(0);
      grantCodes(db, admin.user.id, ['PRODUCTS_VIEW']);

      const allowed = await request(app).get('/api/admin/products').set(bearer(admin.token));
      const denied = await request(app).post('/api/admin/products').set(bearer(admin.token)).send({});

      expect(allowed.status).toBe(200);
      expect(denied.status).toBe(403);
      expect(db.product!.create).not.toHaveBeenCalled();
    });

    it('rejects ADMIN when the permission is missing, before validation', async () => {
      const res = await request(app).get(`/api/admin/products/not-a-uuid`).set(bearer(admin.token));
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('gives SUPER_ADMIN full access without permission rows', async () => {
      const full = buildFullApp(db);
      db.user!.count!.mockResolvedValue(0);
      db.order!.groupBy!.mockResolvedValue([]);
      db.order!.aggregate!.mockResolvedValue({ _sum: { totalAmount: null } });
      db.productVariant!.findMany!.mockResolvedValue([]);
      db.productVariant!.count!.mockResolvedValue(0);
      db.order!.findMany!.mockResolvedValue([]);
      db.order!.count!.mockResolvedValue(0);

      const res = await request(full).get('/api/admin/dashboard').set(bearer(superAdmin.token));

      expect(res.status).toBe(200);
      expect(db.adminPermission!.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('permission assignment', () => {
    const catalog = [
      {
        id: 'perm-view',
        code: 'PRODUCTS_VIEW',
        name: 'View Products',
        description: 'List and read products',
      },
      {
        id: 'perm-create',
        code: 'PRODUCTS_CREATE',
        name: 'Create Products',
        description: 'Create products',
      },
    ];
    let assignedIds: string[];

    beforeEach(() => {
      assignedIds = ['perm-view'];
      db.permission!.findMany!.mockImplementation(async ({ where }: { where: { code: { in: string[] } } }) =>
        catalog.filter((permission) => where.code.in.includes(permission.code)),
      );
      db.permissionModule!.findMany!.mockResolvedValue([
        { name: 'Products', code: 'PRODUCTS', permissions: catalog },
      ]);
      db.adminPermission!.findMany!.mockImplementation(async () =>
        assignedIds.map((id) => {
          const permission = catalog.find((item) => item.id === id);
          return { permission: { ...permission, module: { name: 'Products' } } };
        }),
      );
      db.adminPermission!.deleteMany!.mockImplementation(async () => {
        const count = assignedIds.length;
        assignedIds = [];
        return { count };
      });
      db.adminPermission!.createMany!.mockImplementation(async ({ data }: { data: Array<{ permissionId: string }> }) => {
        assignedIds = data.map((row) => row.permissionId);
        return { count: data.length };
      });
      db.user!.findFirst!.mockResolvedValue(null);
      db.user!.create!.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
        id: data.id,
        fullName: data.fullName,
        email: data.email,
        phoneE164: data.phoneE164,
        role: data.role,
        status: data.status,
        deletedAt: null,
      }));
    });

    const createBody = {
      fullName: 'Clinic Admin',
      email: 'clinic.admin@orecare.com',
      password: PASSWORD,
      phone: '01012345678',
      permissions: ['PRODUCTS_VIEW', 'PRODUCTS_CREATE'],
    };

    it('lets SUPER_ADMIN create an admin and assign permissions', async () => {
      const res = await request(app).post('/api/admin/users/admins').set(bearer(superAdmin.token)).send(createBody);

      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({
        fullName: 'Clinic Admin',
        email: 'clinic.admin@orecare.com',
        phoneE164: '+201012345678',
        role: 'ADMIN',
        permissions: [
          expect.objectContaining({ code: 'PRODUCTS_VIEW' }),
          expect.objectContaining({ code: 'PRODUCTS_CREATE' }),
        ],
      });
      expect(res.body.data).not.toHaveProperty('passwordHash');
      expect(JSON.stringify(res.body)).not.toContain(PASSWORD);
      expect(db.user!.create!.mock.calls[0]![0].data.role).toBe('ADMIN');
      expect(db.user!.create!.mock.calls[0]![0].data.passwordHash).toMatch(/^scrypt:/);

      const createdLog = auditLogs.find((entry) => entry.action === 'ADMIN_CREATED');
      expect(createdLog).toMatchObject({
        action: 'ADMIN_CREATED',
        module: 'USERS',
        entityType: 'User',
      });
      expect(JSON.stringify(createdLog)).not.toContain(PASSWORD);
      expect(JSON.stringify(createdLog)).not.toContain('passwordHash');
    });

    it('rejects unknown permission codes and does not create the user', async () => {
      const res = await request(app)
        .post('/api/admin/users/admins')
        .set(bearer(superAdmin.token))
        .send({ ...createBody, permissions: ['NOT_A_PERMISSION'] });

      expect(res.status).toBe(422);
      expect(db.user!.create).not.toHaveBeenCalled();
    });

    it('forbids ADMIN from creating another admin', async () => {
      grantCodes(db, admin.user.id, ['USERS_CREATE', 'USERS_UPDATE', 'USERS_VIEW']);
      const res = await request(app).post('/api/admin/users/admins').set(bearer(admin.token)).send(createBody);
      expect(res.status).toBe(403);
      expect(db.user!.create).not.toHaveBeenCalled();
    });

    it('updates and removes permissions, and writes an audit row', async () => {
      const updated = await request(app)
        .patch(`/api/admin/users/${otherAdmin.user.id}/permissions`)
        .set(bearer(superAdmin.token))
        .send({ permissions: ['PRODUCTS_CREATE'] });

      expect(updated.status).toBe(200);
      expect(updated.body.data.permissions.map((item: { code: string }) => item.code)).toEqual(['PRODUCTS_CREATE']);

      const removed = await request(app)
        .patch(`/api/admin/users/${otherAdmin.user.id}/permissions`)
        .set(bearer(superAdmin.token))
        .send({ permissions: [] });

      expect(removed.status).toBe(200);
      expect(removed.body.data.permissions).toEqual([]);
      expect(auditLogs.filter((entry) => entry.action === 'ADMIN_PERMISSION_UPDATED')).toHaveLength(2);
      expect(auditLogs[0]).toMatchObject({
        action: 'ADMIN_PERMISSION_UPDATED',
        oldValue: { permissions: ['PRODUCTS_VIEW'] },
        newValue: { permissions: ['PRODUCTS_CREATE'] },
      });
    });

    it('forbids an admin from changing another admin permissions, including their own', async () => {
      grantCodes(db, admin.user.id, ['USERS_UPDATE', 'USERS_VIEW']);

      const other = await request(app)
        .patch(`/api/admin/users/${otherAdmin.user.id}/permissions`)
        .set(bearer(admin.token))
        .send({ permissions: [] });
      const own = await request(app)
        .patch(`/api/admin/users/${superAdmin.user.id}/permissions`)
        .set(bearer(superAdmin.token))
        .send({ permissions: ['PRODUCTS_VIEW'] });

      expect(other.status).toBe(403);
      expect(own.status).toBe(403);
      expect(db.adminPermission!.deleteMany).not.toHaveBeenCalled();
    });

    it('lists permissions grouped by module', async () => {
      const res = await request(app).get('/api/admin/permissions').set(bearer(superAdmin.token));
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([
        {
          module: 'Products',
          code: 'PRODUCTS',
          permissions: catalog.map(({ code, name, description }) => ({ code, name, description })),
        },
      ]);
    });
  });

  describe('audit log access and integration', () => {
    it('hides audit logs from an ADMIN without AUDIT_VIEW', async () => {
      grantCodes(db, admin.user.id, ['PRODUCTS_VIEW']);
      const res = await request(app).get('/api/admin/audit-logs').set(bearer(admin.token));
      expect(res.status).toBe(403);
      expect(db.adminAuditLog!.findMany).not.toHaveBeenCalled();
    });

    it('lets SUPER_ADMIN read audit logs', async () => {
      const res = await request(app).get('/api/admin/audit-logs').set(bearer(superAdmin.token));
      expect(res.status).toBe(200);
      expect(res.body.data.pagination.total).toBe(0);
    });

    it('logs a product update', async () => {
      const productId = generateUuidV7();
      const product = {
        id: productId,
        name: 'Hydra Boost Serum',
        slug: 'hydra-boost-serum',
        status: 'DRAFT',
        isFeatured: false,
        ratingAvg: '0',
        ratingCount: 0,
        publishedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
        brand: { id: generateUuidV7(), name: 'Glow Lab' },
        shortDescription: null,
        description: null,
        howToUse: null,
        ingredients: null,
        keyIngredient: null,
        images: [],
        variants: [],
        categories: [],
        skinTypes: [],
        skinConcerns: [],
        beautyGoals: [],
      };
      db.product!.findUnique!.mockImplementation(async () => product);
      db.product!.update!.mockImplementation(async ({ data }: { data: { name?: string } }) => {
        if (data.name) product.name = data.name;
        return product;
      });
      grantCodes(db, admin.user.id, ['PRODUCTS_UPDATE']);

      const res = await request(app)
        .patch(`/api/admin/products/${productId}`)
        .set(bearer(admin.token))
        .send({ name: 'Night Repair Serum' });

      expect(res.status).toBe(200);
      expect(auditLogs).toContainEqual(
        expect.objectContaining({
          action: 'PRODUCT_UPDATED',
          module: 'PRODUCTS',
          entityId: productId,
          oldValue: expect.objectContaining({ name: 'Hydra Boost Serum' }),
          newValue: expect.objectContaining({ name: 'Night Repair Serum' }),
        }),
      );
    });

    it('logs an order status update', async () => {
      const orderId = generateUuidV7();
      db.order!.findUnique!.mockResolvedValue({ status: 'CONFIRMED' });
      services.ordersService.updateOrderStatus.mockResolvedValue({
        id: orderId,
        status: 'PREPARING',
        orderNumber: 'ORE-1',
      });
      grantCodes(db, admin.user.id, ['ORDERS_UPDATE_STATUS']);

      const res = await request(app)
        .patch(`/api/admin/orders/${orderId}/status`)
        .set(bearer(admin.token))
        .send({ status: 'PREPARING' });

      expect(res.status).toBe(200);
      expect(auditLogs).toContainEqual(
        expect.objectContaining({
          action: 'ORDER_STATUS_UPDATED',
          module: 'ORDERS',
          entityId: orderId,
          oldValue: { status: 'CONFIRMED' },
          newValue: { status: 'PREPARING' },
        }),
      );
    });
  });

  it('still mounts the guarded dashboard on the full application', async () => {
    const full = buildFullApp(db);
    db.user!.count!.mockResolvedValue(0);
    db.order!.groupBy!.mockResolvedValue([]);
    db.order!.aggregate!.mockResolvedValue({ _sum: { totalAmount: null } });
    db.productVariant!.findMany!.mockResolvedValue([]);
    db.productVariant!.count!.mockResolvedValue(0);
    db.order!.findMany!.mockResolvedValue([]);
    db.order!.count!.mockResolvedValue(0);

    const res = await request(full).get('/api/admin/dashboard').set(bearer(superAdmin.token));
    expect(res.status).toBe(200);
  });
});
