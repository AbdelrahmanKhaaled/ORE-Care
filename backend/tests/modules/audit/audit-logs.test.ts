import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { logger } from '@/common/utils/logger.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { REDACTED, sanitizeAuditValue } from '@/modules/audit/audit.sanitize.js';

import {
  bearer,
  buildAdminApp,
  createPrismaStub,
  createServiceMocks,
  makeUser,
  registerUsers,
  type PrismaStub,
  type ServiceMocks,
} from '../admin/admin.test-helpers.js';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function grantCodes(db: PrismaStub, userId: string, codes: readonly string[]) {
  db.adminPermission!.findFirst!.mockImplementation(
    async ({ where }: { where: { userId: string; permission: { code: string } } }) =>
      where.userId === userId && codes.includes(where.permission.code) ? { id: 'granted' } : null,
  );
}

function bannerRecord(overrides: Row = {}): Row {
  return {
    id: generateUuidV7(),
    subheading: null,
    heading: 'Summer Glow',
    description: null,
    imageUrl: 'https://cdn.example.com/summer.webp',
    highlights: [],
    ctaLabel: null,
    ctaUrl: null,
    secondaryCtaLabel: null,
    secondaryCtaUrl: null,
    placement: 'HOME_CAROUSEL',
    sortOrder: 0,
    startsAt: null,
    endsAt: null,
    isActive: true,
    createdAt: new Date('2026-09-01T10:00:00Z'),
    updatedAt: new Date('2026-09-01T10:00:00Z'),
    ...overrides,
  };
}

/** ERP product as `AdminProductsRepository.getProductById` returns it. */
function productDetailRecord(overrides: Row = {}): Row {
  const now = new Date('2026-09-01T10:00:00Z');
  return {
    id: generateUuidV7(),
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
    brand: null,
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
    keyIngredient: 'Hyaluronic acid',
    images: [],
    categories: [],
    tags: [],
    skinTypes: [],
    skinConcerns: [],
    beautyGoals: [],
    branchStock: [],
    ...overrides,
  };
}

describe('Admin audit logs', () => {
  let app: Express;
  let db: PrismaStub;
  let services: ServiceMocks;
  let customer: ReturnType<typeof makeUser>;
  let admin: ReturnType<typeof makeUser>;
  let superAdmin: ReturnType<typeof makeUser>;
  let written: Row[];

  const auditRow = (overrides: Row = {}): Row => ({
    id: generateUuidV7(),
    adminId: admin.user.id,
    action: 'PRODUCT_UPDATED',
    module: 'PRODUCTS',
    entityType: 'Product',
    entityId: generateUuidV7(),
    oldValue: { name: 'Old' },
    newValue: { name: 'New' },
    changes: null,
    ipAddress: '10.0.0.1',
    userAgent: 'vitest',
    createdAt: new Date('2026-09-30T08:00:00Z'),
    admin: { id: admin.user.id, fullName: admin.user.fullName, email: admin.user.email, role: 'ADMIN' },
    ...overrides,
  });

  beforeEach(() => {
    db = createPrismaStub();
    services = createServiceMocks();
    customer = makeUser('CUSTOMER');
    admin = makeUser('ADMIN', { fullName: 'Mona Admin' });
    superAdmin = makeUser('SUPER_ADMIN');
    registerUsers(db, [customer.user, admin.user, superAdmin.user]);
    written = [];
    db.adminAuditLog!.create!.mockImplementation(async ({ data }: { data: Row }) => {
      written.push(data);
      return { id: data.id };
    });
    db.adminAuditLog!.findMany!.mockResolvedValue([]);
    db.adminAuditLog!.count!.mockResolvedValue(0);
    app = buildAdminApp(db, services);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ===========================================================================
  // Authorization
  // ===========================================================================
  describe('authorization', () => {
    it('rejects unauthenticated requests with 401', async () => {
      const list = await request(app).get('/api/admin/audit-logs');
      const detail = await request(app).get(`/api/admin/audit-logs/${generateUuidV7()}`);

      expect(list.status).toBe(401);
      expect(detail.status).toBe(401);
      expect(db.adminAuditLog!.findMany).not.toHaveBeenCalled();
    });

    it('rejects customers with 403', async () => {
      const res = await request(app).get('/api/admin/audit-logs').set(bearer(customer.token));

      expect(res.status).toBe(403);
      expect(db.adminAuditLog!.findMany).not.toHaveBeenCalled();
    });

    it('rejects an ADMIN without AUDIT_VIEW on list and detail', async () => {
      grantCodes(db, admin.user.id, ['PRODUCTS_VIEW', 'ORDERS_VIEW']);

      const list = await request(app).get('/api/admin/audit-logs').set(bearer(admin.token));
      const detail = await request(app).get(`/api/admin/audit-logs/${generateUuidV7()}`).set(bearer(admin.token));

      expect(list.status).toBe(403);
      expect(detail.status).toBe(403);
      expect(db.adminAuditLog!.findMany).not.toHaveBeenCalled();
      expect(db.adminAuditLog!.findUnique).not.toHaveBeenCalled();
    });

    it('allows an ADMIN with AUDIT_VIEW', async () => {
      grantCodes(db, admin.user.id, ['AUDIT_VIEW']);

      const res = await request(app).get('/api/admin/audit-logs').set(bearer(admin.token));

      expect(res.status).toBe(200);
    });

    it('allows SUPER_ADMIN without permission rows', async () => {
      const res = await request(app).get('/api/admin/audit-logs').set(bearer(superAdmin.token));

      expect(res.status).toBe(200);
      expect(db.adminPermission!.findFirst).not.toHaveBeenCalled();
    });
  });

  // ===========================================================================
  // List API
  // ===========================================================================
  describe('GET /admin/audit-logs', () => {
    it('returns paginated, mapped items with the actor summary', async () => {
      const row = auditRow();
      db.adminAuditLog!.findMany!.mockResolvedValue([row]);
      db.adminAuditLog!.count!.mockResolvedValue(41);

      const res = await request(app).get('/api/admin/audit-logs?page=3&limit=20').set(bearer(superAdmin.token));

      expect(res.status).toBe(200);
      expect(res.body.data.pagination).toEqual({ page: 3, limit: 20, total: 41, totalPages: 3 });
      expect(res.body.data.items[0]).toMatchObject({
        id: row.id,
        action: 'PRODUCT_UPDATED',
        module: 'PRODUCTS',
        entityType: 'Product',
        entityId: row.entityId,
        actor: { id: admin.user.id, fullName: 'Mona Admin', role: 'ADMIN' },
        oldValue: { name: 'Old' },
        newValue: { name: 'New' },
      });
      expect(res.body.data.items[0]).not.toHaveProperty('adminId');
      expect(db.adminAuditLog!.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 40, take: 20, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
      );
    });

    it('applies module, action, actor and date filters', async () => {
      const from = '2026-09-01T00:00:00.000Z';
      const to = '2026-09-30T23:59:59.999Z';

      const res = await request(app)
        .get('/api/admin/audit-logs')
        .query({ module: 'ORDERS', action: 'ORDER_CANCELLED', actor: admin.user.id, from, to })
        .set(bearer(superAdmin.token));

      expect(res.status).toBe(200);
      const { where } = db.adminAuditLog!.findMany!.mock.calls[0]![0];
      expect(where).toEqual({
        module: 'ORDERS',
        action: 'ORDER_CANCELLED',
        adminId: admin.user.id,
        createdAt: { gte: new Date(from), lte: new Date(to) },
      });
      expect(db.adminAuditLog!.count).toHaveBeenCalledWith({ where });
    });

    it('searches across action, module, entity and actor', async () => {
      const res = await request(app).get('/api/admin/audit-logs?search=%20Mona%20').set(bearer(superAdmin.token));

      expect(res.status).toBe(200);
      const { where } = db.adminAuditLog!.findMany!.mock.calls[0]![0];
      expect(where.OR).toEqual(
        expect.arrayContaining([
          { action: { contains: 'Mona' } },
          { module: { contains: 'Mona' } },
          { entityType: { contains: 'Mona' } },
          { entityId: { startsWith: 'Mona' } },
          { admin: { is: { fullName: { contains: 'Mona' } } } },
          { admin: { is: { email: { contains: 'Mona' } } } },
        ]),
      );
    });

    it('ignores a blank search', async () => {
      await request(app).get('/api/admin/audit-logs?search=%20%20').set(bearer(superAdmin.token));

      expect(db.adminAuditLog!.findMany!.mock.calls[0]![0].where).toEqual({});
    });

    it.each([
      ['limit above 100', 'limit=101'],
      ['non-uppercase module', 'module=products'],
      ['invalid actor id', 'actor=not-a-uuid'],
      ['invalid date', 'from=yesterday'],
      ['from after to', 'from=2026-09-30T00:00:00Z&to=2026-09-01T00:00:00Z'],
    ])('rejects %s with 422', async (_label, query) => {
      const res = await request(app).get(`/api/admin/audit-logs?${query}`).set(bearer(superAdmin.token));

      expect(res.status).toBe(422);
      expect(db.adminAuditLog!.findMany).not.toHaveBeenCalled();
    });
  });

  // ===========================================================================
  // Detail API
  // ===========================================================================
  describe('GET /admin/audit-logs/:id', () => {
    it('returns one entry', async () => {
      const row = auditRow({ action: 'BRAND_DELETED', module: 'BRANDS' });
      db.adminAuditLog!.findUnique!.mockResolvedValue(row);
      grantCodes(db, admin.user.id, ['AUDIT_VIEW']);

      const res = await request(app).get(`/api/admin/audit-logs/${row.id}`).set(bearer(admin.token));

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ id: row.id, action: 'BRAND_DELETED', module: 'BRANDS' });
      expect(db.adminAuditLog!.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: row.id } }));
    });

    it('returns 404 for an unknown entry and 422 for a malformed id', async () => {
      db.adminAuditLog!.findUnique!.mockResolvedValue(null);

      const missing = await request(app).get(`/api/admin/audit-logs/${generateUuidV7()}`).set(bearer(superAdmin.token));
      const malformed = await request(app).get('/api/admin/audit-logs/abc').set(bearer(superAdmin.token));

      expect(missing.status).toBe(404);
      expect(malformed.status).toBe(422);
    });

    it('returns a null actor when the acting account no longer exists', async () => {
      const row = auditRow({ adminId: null, admin: null });
      db.adminAuditLog!.findUnique!.mockResolvedValue(row);

      const res = await request(app).get(`/api/admin/audit-logs/${row.id}`).set(bearer(superAdmin.token));

      expect(res.body.data.actor).toBeNull();
    });
  });

  // ===========================================================================
  // Sensitive data
  // ===========================================================================
  describe('sensitive data exclusion', () => {
    it('redacts secrets, tokens and password fields at any depth', () => {
      const result = sanitizeAuditValue({
        name: 'Ana',
        password: 'p@ss',
        passwordHash: '$argon2id$x',
        nested: { refreshToken: 'r', apiKey: 'k', items: [{ otpCode: '123456', sku: 'A1' }] },
        clientSecret: 's',
      });

      expect(result).toEqual({
        name: 'Ana',
        password: REDACTED,
        passwordHash: REDACTED,
        nested: { refreshToken: REDACTED, apiKey: REDACTED, items: [{ otpCode: REDACTED, sku: 'A1' }] },
        clientSecret: REDACTED,
      });
    });

    it('bounds very large or deep payloads', () => {
      let deep: Row = { leaf: true };
      for (let i = 0; i < 10; i += 1) deep = { child: deep };

      const result = sanitizeAuditValue({ text: 'x'.repeat(5000), list: Array.from({ length: 500 }, (_, i) => i), deep });

      expect((result as Row).text.length).toBeLessThanOrEqual(1001);
      expect((result as Row).list).toHaveLength(100);
      expect(JSON.stringify(result)).toContain('[TRUNCATED]');
    });

    it('redacts sensitive values in legacy rows returned by the API', async () => {
      const row = auditRow({
        action: 'ADMIN_LOGIN',
        module: 'AUTH',
        changes: { event: 'login', accessToken: 'eyJ...', email: 'a@b.c' },
        newValue: { password: 'plain' },
      });
      db.adminAuditLog!.findMany!.mockResolvedValue([row]);

      const res = await request(app).get('/api/admin/audit-logs').set(bearer(superAdmin.token));

      const item = res.body.data.items[0];
      expect(item.changes).toEqual({ event: 'login', accessToken: REDACTED, email: 'a@b.c' });
      expect(item.newValue).toEqual({ password: REDACTED });
      expect(JSON.stringify(res.body)).not.toContain('eyJ...');
      expect(JSON.stringify(res.body)).not.toContain('plain');
    });

    it('never persists the password when a SUPER_ADMIN creates an admin', async () => {
      db.user!.findFirst!.mockResolvedValue(null);
      db.permission!.findMany!.mockResolvedValue([]);
      db.user!.create!.mockImplementation(async ({ data }: { data: Row }) => ({
        id: data.id,
        fullName: data.fullName,
        email: data.email,
        phoneE164: data.phoneE164,
        role: 'ADMIN',
        status: 'ACTIVE',
        createdAt: new Date(),
      }));
      db.adminPermission!.createMany!.mockResolvedValue({ count: 0 });

      const res = await request(app)
        .post('/api/admin/users/admins')
        .set(bearer(superAdmin.token))
        .send({ fullName: 'New Admin', email: 'new@ore.care', password: 'Very-Secret-2026', phone: '01012345678', permissions: [] });

      expect([200, 201]).toContain(res.status);
      expect(written.length).toBeGreaterThan(0);
      expect(JSON.stringify(written)).not.toContain('Very-Secret-2026');
    });
  });

  // ===========================================================================
  // Audit creation for admin actions
  // ===========================================================================
  describe('audit creation', () => {
    it('records banner create/update/delete with the authenticated actor', async () => {
      grantCodes(db, admin.user.id, ['BANNERS_CREATE', 'BANNERS_UPDATE', 'BANNERS_DELETE']);
      const created = bannerRecord();
      db.banner!.findUnique!.mockImplementation(async ({ where }: { where: Row }) =>
        where.id === created.id ? created : null,
      );
      db.banner!.create!.mockResolvedValue(created);
      db.banner!.update!.mockResolvedValue({ ...created, heading: 'Winter Glow', isActive: false });
      db.banner!.delete!.mockResolvedValue({ id: created.id });

      const createRes = await request(app)
        .post('/api/admin/banners')
        .set(bearer(admin.token))
        .set('User-Agent', 'audit-test-agent')
        .send({ heading: 'Summer Glow', imageUrl: 'https://cdn.example.com/summer.webp', sortOrder: 0 });
      const updateRes = await request(app)
        .patch(`/api/admin/banners/${created.id}`)
        .set(bearer(admin.token))
        .send({ heading: 'Winter Glow', isActive: false });
      const deleteRes = await request(app).delete(`/api/admin/banners/${created.id}`).set(bearer(admin.token));

      expect([createRes.status, updateRes.status, deleteRes.status]).toEqual([201, 200, 200]);
      expect(written.map((w) => w.action)).toEqual(['BANNER_CREATED', 'BANNER_UPDATED', 'BANNER_DELETED']);
      for (const entry of written) {
        expect(entry).toMatchObject({
          admin: { connect: { id: admin.user.id } },
          module: 'BANNERS',
          entityType: 'Banner',
          entityId: created.id,
        });
      }
      expect(written[0]).toMatchObject({
        newValue: { heading: 'Summer Glow', imageUrl: 'https://cdn.example.com/summer.webp' },
        userAgent: 'audit-test-agent',
      });
      expect(written[1]).toMatchObject({
        oldValue: { heading: 'Summer Glow', isActive: true },
        newValue: { heading: 'Winter Glow', isActive: false },
      });
      expect(written[2]).toMatchObject({ oldValue: { heading: 'Summer Glow', imageUrl: 'https://cdn.example.com/summer.webp' } });
    });

    it('records a product enrichment update with the authenticated actor', async () => {
      grantCodes(db, admin.user.id, ['PRODUCTS_UPDATE']);
      const product = productDetailRecord();
      db.product!.findUnique!.mockImplementation(async ({ where }: { where: Row }) =>
        where.id === product.id ? structuredClone(product) : null,
      );
      db.product!.update!.mockImplementation(async ({ data }: { data: Row }) => {
        Object.assign(product, data);
        return { id: product.id };
      });

      const res = await request(app)
        .patch(`/api/admin/products/${product.id}`)
        .set(bearer(admin.token))
        .send({ isFeatured: true, keyIngredient: 'Niacinamide' });

      expect(res.status).toBe(200);
      expect(written).toEqual([
        expect.objectContaining({
          admin: { connect: { id: admin.user.id } },
          action: 'PRODUCT_UPDATED',
          module: 'PRODUCTS',
          entityType: 'Product',
          entityId: product.id,
          oldValue: { isFeatured: false, keyIngredient: 'Hyaluronic acid' },
          newValue: {
            isFeatured: true,
            keyIngredient: 'Niacinamide',
            fields: expect.arrayContaining(['isFeatured', 'keyIngredient']),
          },
        }),
      ]);
    });

    it('ignores actor ids supplied in the request body', async () => {
      grantCodes(db, admin.user.id, ['BANNERS_CREATE']);
      db.banner!.create!.mockResolvedValue(bannerRecord());

      const res = await request(app)
        .post('/api/admin/banners')
        .set(bearer(admin.token))
        .send({
          heading: 'Summer Glow',
          imageUrl: 'https://cdn.example.com/summer.webp',
          sortOrder: 0,
          adminId: superAdmin.user.id,
          actorId: superAdmin.user.id,
          userId: superAdmin.user.id,
        });

      expect(res.status).toBe(201);
      expect(written[0]).toMatchObject({ admin: { connect: { id: admin.user.id } } });
      expect(JSON.stringify(written[0])).not.toContain(superAdmin.user.id);
    });

    it('records an admin order cancellation as ORDER_CANCELLED', async () => {
      const orderId = generateUuidV7();
      db.order!.findUnique!.mockResolvedValue({ status: 'PENDING' });
      services.ordersService.cancelOrderAsAdmin.mockResolvedValue({
        id: orderId,
        status: 'CANCELLED',
        orderNumber: 'ORE-20260930-AAAA1111',
      });

      const res = await request(app)
        .patch(`/api/admin/orders/${orderId}/status`)
        .set(bearer(superAdmin.token))
        .send({ status: 'CANCELLED', reasonCode: 'CUSTOMER_UNREACHABLE', note: 'Customer unreachable' });

      expect(res.status).toBe(200);
      expect(written).toEqual([
        expect.objectContaining({
          admin: { connect: { id: superAdmin.user.id } },
          action: 'ORDER_CANCELLED',
          module: 'ORDERS',
          entityType: 'Order',
          entityId: orderId,
          oldValue: { status: 'PENDING' },
          newValue: { status: 'CANCELLED', orderNumber: 'ORE-20260930-AAAA1111', note: 'Customer unreachable', reasonCode: 'CUSTOMER_UNREACHABLE', actorType: 'ADMIN' },
        }),
      ]);
    });

    it('records review moderation', async () => {
      const reviewId = generateUuidV7();
      const review = (status: string) => ({
        id: reviewId,
        rating: 2,
        comment: 'meh',
        status,
        orderItemId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        product: { id: generateUuidV7(), name: 'Serum', slug: 'serum', images: [] },
        user: { id: customer.user.id, fullName: 'Sara' },
      });
      db.productReview!.findUnique!.mockResolvedValueOnce(review('PUBLISHED')).mockResolvedValueOnce(review('HIDDEN'));
      services.reviewsService.moderateReview.mockResolvedValue(undefined);

      const res = await request(app)
        .patch(`/api/admin/reviews/${reviewId}/status`)
        .set(bearer(superAdmin.token))
        .send({ status: 'HIDDEN' });

      expect(res.status).toBe(200);
      expect(written[0]).toMatchObject({
        action: 'REVIEW_MODERATED',
        module: 'REVIEWS',
        entityId: reviewId,
        oldValue: { status: 'PUBLISHED' },
        newValue: { status: 'HIDDEN' },
      });
    });

    it('does not record an audit entry when the action fails', async () => {
      grantCodes(db, admin.user.id, ['BANNERS_DELETE', 'PRODUCTS_UPDATE']);
      db.banner!.findUnique!.mockResolvedValue(null);
      db.product!.findUnique!.mockResolvedValue(productDetailRecord({ deletedAt: new Date('2026-09-02T00:00:00Z') }));

      const banner = await request(app).delete(`/api/admin/banners/${generateUuidV7()}`).set(bearer(admin.token));
      const product = await request(app)
        .patch(`/api/admin/products/${generateUuidV7()}`)
        .set(bearer(admin.token))
        .send({ isFeatured: true });

      expect(banner.status).toBe(404);
      expect(product.status).toBe(404);
      expect(db.banner!.delete).not.toHaveBeenCalled();
      expect(db.product!.update).not.toHaveBeenCalled();
      expect(written).toHaveLength(0);
    });
  });

  // ===========================================================================
  // Failure isolation
  // ===========================================================================
  describe('audit failure isolation', () => {
    it('keeps a successful banner creation when the audit write fails, and logs it', async () => {
      const errorLog = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
      db.adminAuditLog!.create!.mockRejectedValue(new Error('audit table locked'));
      db.banner!.create!.mockResolvedValue(bannerRecord());

      const res = await request(app)
        .post('/api/admin/banners')
        .set(bearer(superAdmin.token))
        .send({ heading: 'Summer Glow', imageUrl: 'https://cdn.example.com/summer.webp', sortOrder: 0 });

      expect(res.status).toBe(201);
      expect(res.body.data.heading).toBe('Summer Glow');
      expect(db.banner!.create).toHaveBeenCalledTimes(1);
      expect(db.banner!.delete).not.toHaveBeenCalled();
      expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('BANNERS/BANNER_CREATED'), expect.any(Error));
    });

    it('keeps a successful order status change when the audit write fails', async () => {
      vi.spyOn(logger, 'error').mockImplementation(() => undefined);
      db.adminAuditLog!.create!.mockRejectedValue(new Error('audit table locked'));
      const orderId = generateUuidV7();
      db.order!.findUnique!.mockResolvedValue({ status: 'CONFIRMED' });
      services.ordersService.updateOrderStatus.mockResolvedValue({ id: orderId, status: 'PREPARING', orderNumber: 'ORE-1' });

      const res = await request(app)
        .patch(`/api/admin/orders/${orderId}/status`)
        .set(bearer(superAdmin.token))
        .send({ status: 'PREPARING' });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('PREPARING');
      expect(services.ordersService.updateOrderStatus).toHaveBeenCalledTimes(1);
    });
  });
});
