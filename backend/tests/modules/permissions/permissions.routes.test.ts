import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { generateUuidV7 } from '@/common/utils/uuid.js';
import { permissionsVersion } from '@/modules/permissions/permissions.service.js';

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

function stubEmptyDashboard(db: PrismaStub) {
  db.user!.count!.mockResolvedValue(0);
  db.order!.groupBy!.mockResolvedValue([]);
  db.order!.aggregate!.mockResolvedValue({ _sum: { totalAmount: null } });
  db.product!.findMany!.mockResolvedValue([]);
  db.product!.count!.mockResolvedValue(0);
  db.order!.findMany!.mockResolvedValue([]);
  db.order!.count!.mockResolvedValue(0);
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
      const denied = await request(app)
        .patch(`/api/admin/products/${generateUuidV7()}`)
        .set(bearer(admin.token))
        .send({ isFeatured: true });

      expect(allowed.status).toBe(200);
      expect(denied.status).toBe(403);
      expect(db.product!.findUnique).not.toHaveBeenCalled();
      expect(db.product!.update).not.toHaveBeenCalled();
    });

    it('lets product editors read the brand and category lookups, but nothing else of those modules', async () => {
      db.brand!.findMany!.mockResolvedValue([]);
      db.brand!.count!.mockResolvedValue(0);
      db.category!.findMany!.mockResolvedValue([]);
      db.category!.count!.mockResolvedValue(0);
      grantCodes(db, admin.user.id, ['PRODUCTS_UPDATE']);
      const id = '01900000-0000-7000-8000-000000000001';

      const brands = await request(app).get('/api/admin/brands?limit=100').set(bearer(admin.token));
      const categories = await request(app).get('/api/admin/categories?limit=100').set(bearer(admin.token));
      const brandDetail = await request(app).get(`/api/admin/brands/${id}`).set(bearer(admin.token));
      const categoryDetail = await request(app).get(`/api/admin/categories/${id}`).set(bearer(admin.token));
      // Brands and categories are owned by INBUCO: the write endpoints no longer exist.
      const createBrand = await request(app).post('/api/admin/brands').set(bearer(admin.token)).send({ name: 'X' });
      const deleteCategory = await request(app).delete(`/api/admin/categories/${id}`).set(bearer(admin.token));

      expect(brands.status).toBe(200);
      expect(categories.status).toBe(200);
      expect(brandDetail.status).toBe(403);
      expect(categoryDetail.status).toBe(403);
      expect(createBrand.status).toBe(404);
      expect(deleteCategory.status).toBe(404);
      expect(db.brand!.findUnique).not.toHaveBeenCalled();
      expect(db.category!.findUnique).not.toHaveBeenCalled();
      expect(db.brand!.create).not.toHaveBeenCalled();
      expect(db.category!.delete).not.toHaveBeenCalled();
    });

    it('keeps the brand and category lookups closed to admins without catalog permissions', async () => {
      grantCodes(db, admin.user.id, ['ORDERS_VIEW', 'BRANDS_CREATE']);

      const brands = await request(app).get('/api/admin/brands').set(bearer(admin.token));
      const categories = await request(app).get('/api/admin/categories').set(bearer(admin.token));

      expect(brands.status).toBe(403);
      expect(categories.status).toBe(403);
      expect(db.brand!.findMany).not.toHaveBeenCalled();
      expect(db.category!.findMany).not.toHaveBeenCalled();
    });

    it('rejects ADMIN when the permission is missing, before validation', async () => {
      const res = await request(app).get(`/api/admin/products/not-a-uuid`).set(bearer(admin.token));
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('gives SUPER_ADMIN full access without permission rows', async () => {
      const full = buildFullApp(db);
      stubEmptyDashboard(db);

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
        { name: 'Products', code: 'PRODUCTS', description: 'Catalog products', permissions: catalog },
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

    it('lets SUPER_ADMIN create another super admin with full access and no permission rows', async () => {
      const res = await request(app)
        .post('/api/admin/users/admins')
        .set(bearer(superAdmin.token))
        .send({ ...createBody, role: 'SUPER_ADMIN' });

      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ role: 'SUPER_ADMIN', permissions: [] });
      expect(db.user!.create!.mock.calls[0]![0].data.role).toBe('SUPER_ADMIN');
      expect(db.adminPermission!.createMany).not.toHaveBeenCalled();
      expect(db.permission!.findMany).not.toHaveBeenCalled();
      expect(auditLogs.find((entry) => entry.action === 'ADMIN_CREATED')).toMatchObject({
        newValue: expect.objectContaining({ role: 'SUPER_ADMIN', permissions: [] }),
      });
    });

    it('creates an ADMIN when no role is sent, and rejects other roles', async () => {
      const { role: _ignored, ...withoutRole } = { ...createBody, role: undefined };
      const created = await request(app).post('/api/admin/users/admins').set(bearer(superAdmin.token)).send(withoutRole);
      expect(created.status).toBe(201);
      expect(created.body.data.role).toBe('ADMIN');

      const customerRole = await request(app)
        .post('/api/admin/users/admins')
        .set(bearer(superAdmin.token))
        .send({ ...createBody, role: 'CUSTOMER' });
      expect(customerRole.status).toBe(422);
      expect(customerRole.body.errors[0]).toMatchObject({ path: 'role', message: 'Role must be ADMIN or SUPER_ADMIN' });
    });

    it('reports an unsupported phone number on the phone field', async () => {
      const res = await request(app)
        .post('/api/admin/users/admins')
        .set(bearer(superAdmin.token))
        .send({ ...createBody, phone: '+12025550123' });

      expect(res.status).toBe(422);
      expect(res.body.errors).toEqual([{ location: 'body', path: 'phone', message: expect.stringContaining('valid mobile number') }]);
      expect(db.user!.create).not.toHaveBeenCalled();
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
          description: 'Catalog products',
          permissions: catalog.map(({ code, name, description }) => ({ code, name, description })),
        },
      ]);
    });

    it('returns the assigned permissions with a version token', async () => {
      const res = await request(app)
        .get(`/api/admin/users/${otherAdmin.user.id}/permissions`)
        .set(bearer(superAdmin.token));

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        userId: otherAdmin.user.id,
        role: 'ADMIN',
        fullAccess: false,
        version: permissionsVersion(['PRODUCTS_VIEW']),
        permissions: [expect.objectContaining({ code: 'PRODUCTS_VIEW', module: 'Products' })],
      });
    });

    it('reports SUPER_ADMIN as full access without reading permission rows', async () => {
      const res = await request(app)
        .get(`/api/admin/users/${superAdmin.user.id}/permissions`)
        .set(bearer(superAdmin.token));

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ role: 'SUPER_ADMIN', fullAccess: true, permissions: [] });
      expect(db.adminPermission!.findMany).not.toHaveBeenCalled();
    });

    it('saves when expectedVersion matches and locks the user row first', async () => {
      const res = await request(app)
        .patch(`/api/admin/users/${otherAdmin.user.id}/permissions`)
        .set(bearer(superAdmin.token))
        .send({ permissions: ['PRODUCTS_VIEW', 'PRODUCTS_CREATE'], expectedVersion: permissionsVersion(['PRODUCTS_VIEW']) });

      expect(res.status).toBe(200);
      expect(res.body.data.version).toBe(permissionsVersion(['PRODUCTS_CREATE', 'PRODUCTS_VIEW']));
      expect(db.$queryRaw).toHaveBeenCalled();
    });

    it('rejects a stale expectedVersion with 409 and keeps the current permissions', async () => {
      const res = await request(app)
        .patch(`/api/admin/users/${otherAdmin.user.id}/permissions`)
        .set(bearer(superAdmin.token))
        .send({ permissions: [], expectedVersion: permissionsVersion([]) });

      expect(res.status).toBe(409);
      expect(db.adminPermission!.deleteMany).not.toHaveBeenCalled();
      expect(assignedIds).toEqual(['perm-view']);
      expect(auditLogs.filter((entry) => entry.action === 'ADMIN_PERMISSION_UPDATED')).toHaveLength(0);
    });

    it.each([
      ['a SUPER_ADMIN', () => superAdmin.user.id],
      ['a CUSTOMER', () => customer.user.id],
    ])('refuses to assign permissions to %s (403)', async (_label, target) => {
      const otherSuper = makeUser('SUPER_ADMIN');
      registerUsers(db, [customer.user, admin.user, otherAdmin.user, superAdmin.user, otherSuper.user]);

      const res = await request(app)
        .patch(`/api/admin/users/${target()}/permissions`)
        .set(bearer(otherSuper.token))
        .send({ permissions: ['PRODUCTS_VIEW'] });

      expect(res.status).toBe(403);
      expect(db.adminPermission!.deleteMany).not.toHaveBeenCalled();
    });

    it('returns 404 for an unknown user', async () => {
      const res = await request(app)
        .patch(`/api/admin/users/${generateUuidV7()}/permissions`)
        .set(bearer(superAdmin.token))
        .send({ permissions: [] });

      expect(res.status).toBe(404);
    });

    it.each([
      [{ permissions: ['PRODUCTS_VIEW', 'PRODUCTS_VIEW'] }],
      [{ permissions: ['products.view'] }],
      [{ permissions: ['NOT_A_PERMISSION'] }],
      [{ permissions: 'PRODUCTS_VIEW' }],
      [{ permissions: [], expectedVersion: '' }],
    ])('rejects an invalid body %j with 422', async (body) => {
      const res = await request(app)
        .patch(`/api/admin/users/${otherAdmin.user.id}/permissions`)
        .set(bearer(superAdmin.token))
        .send(body);

      expect(res.status).toBe(422);
      expect(db.adminPermission!.deleteMany).not.toHaveBeenCalled();
    });

    describe('GET /admin/me/permissions', () => {
      it('returns full access for SUPER_ADMIN without reading permission rows', async () => {
        const res = await request(app).get('/api/admin/me/permissions').set(bearer(superAdmin.token));

        expect(res.status).toBe(200);
        expect(res.body.data).toEqual({
          userId: superAdmin.user.id,
          role: 'SUPER_ADMIN',
          fullAccess: true,
          version: 'full-access',
          permissions: [],
        });
        expect(db.adminPermission!.findMany).not.toHaveBeenCalled();
      });

      it('returns only the codes assigned to an ADMIN, without needing USERS_VIEW', async () => {
        const res = await request(app).get('/api/admin/me/permissions').set(bearer(otherAdmin.token));

        expect(res.status).toBe(200);
        expect(res.body.data).toEqual({
          userId: otherAdmin.user.id,
          role: 'ADMIN',
          fullAccess: false,
          version: permissionsVersion(['PRODUCTS_VIEW']),
          permissions: ['PRODUCTS_VIEW'],
        });
        expect(db.adminPermission!.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: otherAdmin.user.id } }));
      });

      it('returns an empty set for an ADMIN with no permissions', async () => {
        assignedIds = [];
        const res = await request(app).get('/api/admin/me/permissions').set(bearer(admin.token));

        expect(res.status).toBe(200);
        expect(res.body.data).toMatchObject({ fullAccess: false, permissions: [] });
      });

      it('reflects a permission change on the next read', async () => {
        await request(app)
          .patch(`/api/admin/users/${otherAdmin.user.id}/permissions`)
          .set(bearer(superAdmin.token))
          .send({ permissions: ['PRODUCTS_CREATE'] });

        const res = await request(app).get('/api/admin/me/permissions').set(bearer(otherAdmin.token));

        expect(res.body.data.permissions).toEqual(['PRODUCTS_CREATE']);
        expect(res.body.data.version).toBe(permissionsVersion(['PRODUCTS_CREATE']));
      });

      it('denies CUSTOMER (403) and anonymous requests (401)', async () => {
        const asCustomer = await request(app).get('/api/admin/me/permissions').set(bearer(customer.token));
        const anonymous = await request(app).get('/api/admin/me/permissions');

        expect(asCustomer.status).toBe(403);
        expect(anonymous.status).toBe(401);
      });
    });

    it('still returns 403 when an ADMIN calls an endpoint outside their assigned permissions', async () => {
      grantCodes(db, admin.user.id, ['PRODUCTS_VIEW']);

      const res = await request(app)
        .post('/api/admin/banners')
        .set(bearer(admin.token))
        .send({ heading: 'Summer Glow', imageUrl: 'https://cdn.example.com/summer.webp' });

      expect(res.status).toBe(403);
      expect(db.banner!.create).not.toHaveBeenCalled();
      expect(auditLogs).toHaveLength(0);
    });

    it('keeps CUSTOMER out of permission management entirely', async () => {
      const read = await request(app).get(`/api/admin/users/${admin.user.id}/permissions`).set(bearer(customer.token));
      const catalogRes = await request(app).get('/api/admin/permissions').set(bearer(customer.token));

      expect(read.status).toBe(403);
      expect(catalogRes.status).toBe(403);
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

    it('logs a product enrichment update', async () => {
      const productId = generateUuidV7();
      const now = new Date();
      const product: Record<string, unknown> = {
        id: productId,
        erpExternalId: 'erp-prod-1',
        name: 'Hydra Boost Serum',
        nameAr: null,
        nameEn: 'Hydra Boost Serum',
        slug: 'hydra-boost-serum',
        sku: 'HBS-30',
        barcode: null,
        status: 'ACTIVE',
        isFeatured: false,
        regularPrice: '350.00',
        salePrice: null,
        compareAtPrice: null,
        currency: 'SAR',
        erpUpdatedAt: now,
        erpSyncedAt: now,
        ratingAvg: '0',
        ratingCount: 0,
        publishedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        brand: { id: generateUuidV7(), name: 'Glow Lab' },
        inventory: null,
        shortDescription: null,
        description: null,
        descriptionAr: null,
        descriptionEn: null,
        erpPrice: '350.00',
        pricesIncludeVat: true,
        vatRate: null,
        sizeValue: null,
        sizeUnit: null,
        howToUse: null,
        ingredients: null,
        keyIngredient: null,
        images: [],
        categories: [],
        tags: [],
        skinTypes: [],
        skinConcerns: [],
        beautyGoals: [],
        branchStock: [],
      };
      db.product!.findUnique!.mockImplementation(async () => structuredClone(product));
      db.product!.update!.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(product, data);
        return { id: productId };
      });
      grantCodes(db, admin.user.id, ['PRODUCTS_UPDATE']);

      const res = await request(app)
        .patch(`/api/admin/products/${productId}`)
        .set(bearer(admin.token))
        .send({ isFeatured: true, keyIngredient: 'Retinol' });

      expect(res.status).toBe(200);
      expect(auditLogs).toContainEqual(
        expect.objectContaining({
          action: 'PRODUCT_UPDATED',
          module: 'PRODUCTS',
          entityId: productId,
          oldValue: expect.objectContaining({ isFeatured: false, keyIngredient: null }),
          newValue: expect.objectContaining({ isFeatured: true, keyIngredient: 'Retinol' }),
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
          newValue: { status: 'PREPARING', orderNumber: 'ORE-1' },
        }),
      );
    });
  });

  it('still mounts the guarded dashboard on the full application', async () => {
    const full = buildFullApp(db);
    stubEmptyDashboard(db);

    const res = await request(full).get('/api/admin/dashboard').set(bearer(superAdmin.token));
    expect(res.status).toBe(200);
  });
});
