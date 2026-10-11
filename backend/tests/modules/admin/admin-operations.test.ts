import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { AppError } from '@/common/errors/AppError.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';

import {
  bearer,
  buildAdminApp,
  createPrismaStub,
  createServiceMocks,
  grantAllAdminPermissions,
  makeUser,
  registerUsers,
  type PrismaStub,
  type ServiceMocks,
  type UserFixture,
} from './admin.test-helpers.js';

describe('Admin Module – operations', () => {
  let app: Express;
  let db: PrismaStub;
  let services: ServiceMocks;
  let admin: ReturnType<typeof makeUser>;
  let superAdmin: ReturnType<typeof makeUser>;
  let users: UserFixture[];

  const as = (token: string) => ({
    get: (path: string) => request(app).get(`/api/admin${path}`).set(bearer(token)),
    patch: (path: string, body: object) => request(app).patch(`/api/admin${path}`).set(bearer(token)).send(body),
  });

  beforeEach(() => {
    db = createPrismaStub();
    services = createServiceMocks();
    admin = makeUser('ADMIN');
    superAdmin = makeUser('SUPER_ADMIN');
    users = [admin.user, superAdmin.user];
    registerUsers(db, users);
    grantAllAdminPermissions(db);
    app = buildAdminApp(db, services);
  });

  // ===========================================================================
  // ORDERS
  // ===========================================================================
  describe('Orders', () => {
    const orderId = generateUuidV7();
    const detail = { id: orderId, orderNumber: 'ORE-20260928-ABCD1234', status: 'CONFIRMED' };

    it('lists orders through the Orders module and adds status counts', async () => {
      services.ordersService.getAllOrders.mockResolvedValue({
        items: [{ id: orderId }],
        pagination: { page: 2, limit: 10, total: 11, totalPages: 2 },
      });
      db.order!.groupBy!.mockResolvedValue([
        { status: 'PENDING', _count: { _all: 4 } },
        { status: 'DELIVERED', _count: { _all: 7 } },
      ]);

      const res = await as(admin.token).get(
        '/orders?page=2&limit=10&status=PENDING&search=ORE-2026&from=2026-09-01&to=2026-09-30',
      );

      expect(res.status).toBe(200);
      expect(res.body.data.statusCounts).toEqual({ PENDING: 4, DELIVERED: 7 });
      expect(res.body.data.items).toEqual([{ id: orderId }]);
      expect(services.ordersService.getAllOrders).toHaveBeenCalledWith({
        page: 2,
        limit: 10,
        status: 'PENDING',
        search: 'ORE-2026',
        from: new Date('2026-09-01'),
        to: new Date('2026-09-30'),
      });
    });

    it('rejects an inverted date range (422)', async () => {
      const res = await as(admin.token).get('/orders?from=2026-10-01&to=2026-09-01');
      expect(res.status).toBe(422);
    });

    it('returns order details for the admin actor', async () => {
      services.ordersService.getOrderDetails.mockResolvedValue(detail);

      const res = await as(admin.token).get(`/orders/${orderId}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual(detail);
      expect(services.ordersService.getOrderDetails).toHaveBeenCalledWith({ id: admin.user.id, role: 'ADMIN' }, orderId);
    });

    it('confirms a pending order via order confirmation (stock deduction)', async () => {
      services.ordersService.confirmOrder.mockResolvedValue(detail);

      const res = await as(admin.token).patch(`/orders/${orderId}/status`, { status: 'CONFIRMED' });

      expect(res.status).toBe(200);
      expect(services.ordersService.confirmOrder).toHaveBeenCalledWith(admin.user.id, orderId);
      expect(services.ordersService.updateOrderStatus).not.toHaveBeenCalled();
    });

    it('moves later stages through the order status flow', async () => {
      services.ordersService.updateOrderStatus.mockResolvedValue({ ...detail, status: 'OUT_FOR_DELIVERY' });

      const res = await as(admin.token).patch(`/orders/${orderId}/status`, {
        status: 'OUT_FOR_DELIVERY',
        note: 'Courier picked up',
      });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('OUT_FOR_DELIVERY');
      expect(services.ordersService.updateOrderStatus).toHaveBeenCalledWith(admin.user.id, orderId, {
        status: 'OUT_FOR_DELIVERY',
        note: 'Courier picked up',
      });
    });

    it('cancels a pending order via admin cancellation with the note as reason', async () => {
      services.ordersService.cancelOrderAsAdmin.mockResolvedValue({ ...detail, status: 'CANCELLED' });

      const res = await as(admin.token).patch(`/orders/${orderId}/status`, {
        status: 'CANCELLED',
        note: 'Customer unreachable',
      });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('CANCELLED');
      expect(services.ordersService.cancelOrderAsAdmin).toHaveBeenCalledWith(
        admin.user.id,
        orderId,
        'Customer unreachable',
      );
      expect(services.ordersService.updateOrderStatus).not.toHaveBeenCalled();
    });

    it('propagates business errors from the Orders module', async () => {
      services.ordersService.confirmOrder.mockRejectedValue(AppError.conflict('Insufficient stock'));
      const res = await as(admin.token).patch(`/orders/${orderId}/status`, { status: 'CONFIRMED' });
      expect(res.status).toBe(409);
    });

    it.each(['PENDING', 'PICKED_UP', 'SHIPPED'])('rejects target status %s (422)', async (status) => {
      const res = await as(admin.token).patch(`/orders/${orderId}/status`, { status });
      expect(res.status).toBe(422);
    });
  });

  // ===========================================================================
  // USERS
  // ===========================================================================
  describe('Users', () => {
    let customer: UserFixture;

    beforeEach(() => {
      customer = makeUser('CUSTOMER', {
        fullName: 'Sara Hassan',
        profile: { avatarUrl: null, gender: 'FEMALE', dateOfBirth: null },
        skinProfile: { id: generateUuidV7() },
        _count: { orders: 3, addresses: 2 },
      }).user;
      users.push(customer);

      db.order!.aggregate!.mockResolvedValue({ _count: { _all: 2 }, _sum: { totalAmount: '870.00' } });
      db.productReview!.aggregate!.mockResolvedValue({ _count: { _all: 3 }, _avg: { rating: 4.333333 } });
      db.productReview!.count!.mockResolvedValue(1);
      db.orderReview!.aggregate!.mockResolvedValue({ _count: { _all: 0 }, _avg: { rating: null } });
      db.skinProfile!.findUnique!.mockResolvedValue({
        updatedAt: new Date('2026-08-02T00:00:00Z'),
        currentResponse: {
          ageRange: 'AGE_25_35',
          productPreference: 'NATURAL',
          submittedAt: new Date('2026-08-01T00:00:00Z'),
          skinType: { name: 'Combination' },
          concerns: [{ skinConcern: { name: 'Acne' } }, { skinConcern: { name: 'Dark spots' } }],
          goals: [{ beautyGoal: { name: 'Glow' } }],
        },
        latestSession: { status: 'COMPLETED', headlineGoal: 'Even tone', completedAt: new Date('2026-08-02T00:00:00Z') },
      });
      db.user!.update!.mockImplementation(async ({ where, data }: { where: { id: string }; data: Partial<UserFixture> }) => {
        Object.assign(users.find((u) => u.id === where.id)!, data);
        return { id: where.id };
      });
      db.refreshToken!.updateMany!.mockResolvedValue({ count: 2 });
    });

    it('lists customers without credentials', async () => {
      db.user!.findMany!.mockResolvedValue([structuredClone(customer)]);
      db.user!.count!.mockResolvedValue(1);

      const res = await as(admin.token).get('/users?search=sara');

      expect(res.status).toBe(200);
      expect(res.body.data.items[0]).toEqual({
        id: customer.id,
        fullName: 'Sara Hassan',
        phoneE164: customer.phoneE164,
        email: customer.email,
        role: 'CUSTOMER',
        status: 'ACTIVE',
        orderCount: 3,
        lastLoginAt: null,
        createdAt: customer.createdAt.toISOString(),
      });
      const query = db.user!.findMany!.mock.calls[0]![0];
      expect(query.where).toMatchObject({ role: 'CUSTOMER', deletedAt: null });
      expect(query.select).not.toHaveProperty('passwordHash');
      expect(query.select).not.toHaveProperty('refreshTokens');
    });

    it('lists admins and super admins together with role=STAFF', async () => {
      db.user!.findMany!.mockResolvedValue([]);
      db.user!.count!.mockResolvedValue(0);

      const staff = await as(admin.token).get('/users?role=STAFF');
      const invalid = await as(admin.token).get('/users?role=OWNER');

      expect(staff.status).toBe(200);
      expect(db.user!.findMany!.mock.calls[0]![0].where).toMatchObject({ role: { in: ['ADMIN', 'SUPER_ADMIN'] } });
      expect(invalid.status).toBe(422);
    });

    it('shows a customer profile with order stats and no sensitive data', async () => {
      const res = await as(admin.token).get(`/users/${customer.id}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        id: customer.id,
        addressCount: 2,
        hasSkinProfile: true,
        profile: { gender: 'FEMALE' },
        orderStats: { completedOrders: 2, totalSpent: 870 },
      });
      expect(JSON.stringify(res.body)).not.toContain('passwordHash');
      expect(JSON.stringify(res.body)).not.toContain(customer.passwordHash);
    });

    it('includes the skin profile summary and review stats', async () => {
      const res = await as(admin.token).get(`/users/${customer.id}`);

      expect(res.status).toBe(200);
      expect(res.body.data.skinProfile).toEqual({
        skinType: 'Combination',
        ageRange: 'AGE_25_35',
        productPreference: 'NATURAL',
        concerns: ['Acne', 'Dark spots'],
        goals: ['Glow'],
        submittedAt: '2026-08-01T00:00:00.000Z',
        updatedAt: '2026-08-02T00:00:00.000Z',
        latestAnalysis: { status: 'COMPLETED', headlineGoal: 'Even tone', completedAt: '2026-08-02T00:00:00.000Z' },
      });
      expect(res.body.data.reviewStats).toEqual({
        productReviews: 3,
        hiddenProductReviews: 1,
        averageProductRating: 4.3,
        orderReviews: 0,
        averageOrderRating: null,
      });
      expect(db.skinProfile!.findUnique!.mock.calls[0]![0].where).toEqual({ userId: customer.id });
    });

    it('skips the skin profile lookup for users without one', async () => {
      customer.skinProfile = null;

      const res = await as(admin.token).get(`/users/${customer.id}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ hasSkinProfile: false, skinProfile: null });
      expect(db.skinProfile!.findUnique).not.toHaveBeenCalled();
    });

    it('suspends a customer and revokes their sessions', async () => {
      const res = await as(admin.token).patch(`/users/${customer.id}/status`, { status: 'SUSPENDED' });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('SUSPENDED');
      expect(db.refreshToken!.updateMany).toHaveBeenCalledWith({
        where: { userId: customer.id, revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
      expect(db.adminAuditLog!.create).toHaveBeenCalledTimes(1);
      expect(db.adminAuditLog!.create!.mock.calls[0]![0].data).toMatchObject({
        admin: { connect: { id: admin.user.id } },
        action: 'USER_STATUS_CHANGED',
        module: 'USERS',
        entityId: customer.id,
        oldValue: { status: 'ACTIVE' },
        newValue: { status: 'SUSPENDED' },
      });
    });

    it('re-activates a customer without touching sessions', async () => {
      customer.status = 'SUSPENDED';
      const res = await as(admin.token).patch(`/users/${customer.id}/status`, { status: 'ACTIVE' });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('ACTIVE');
      expect(db.refreshToken!.updateMany).not.toHaveBeenCalled();
    });

    it('is a no-op when the status is unchanged', async () => {
      const res = await as(admin.token).patch(`/users/${customer.id}/status`, { status: 'ACTIVE' });

      expect(res.status).toBe(200);
      expect(db.user!.update).not.toHaveBeenCalled();
      expect(db.adminAuditLog!.create).not.toHaveBeenCalled();
    });

    it('forbids changing your own status', async () => {
      const res = await as(admin.token).patch(`/users/${admin.user.id}/status`, { status: 'SUSPENDED' });
      expect(res.status).toBe(403);
    });

    it('lets only SUPER_ADMIN manage admins, and nobody manage a SUPER_ADMIN', async () => {
      const otherAdmin = makeUser('ADMIN').user;
      const otherSuper = makeUser('SUPER_ADMIN').user;
      users.push(otherAdmin, otherSuper);

      expect((await as(admin.token).patch(`/users/${otherAdmin.id}/status`, { status: 'SUSPENDED' })).status).toBe(403);
      expect((await as(superAdmin.token).patch(`/users/${otherSuper.id}/status`, { status: 'SUSPENDED' })).status).toBe(
        403,
      );

      const res = await as(superAdmin.token).patch(`/users/${otherAdmin.id}/status`, { status: 'SUSPENDED' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('SUSPENDED');
    });

    it('returns 404 for unknown users and 422 for invalid status', async () => {
      expect((await as(admin.token).get(`/users/${generateUuidV7()}`)).status).toBe(404);
      expect((await as(admin.token).patch(`/users/${customer.id}/status`, { status: 'BANNED' })).status).toBe(422);
    });
  });

  // ===========================================================================
  // INVENTORY
  // ===========================================================================
  describe('Inventory', () => {
    const variantId = generateUuidV7();

    it('lists stock levels with low-stock flags', async () => {
      db.productVariant!.findMany!.mockResolvedValue([
        {
          id: variantId,
          sku: 'SERUM-30',
          sizeValue: '30.00',
          sizeUnit: 'ML',
          price: '350.00',
          isActive: true,
          product: {
            id: generateUuidV7(),
            name: 'Serum',
            status: 'ACTIVE',
            images: [{ url: 'https://cdn.example.com/serum.jpg' }],
          },
          inventory: { quantityOnHand: 3, lowStockThreshold: 5, updatedAt: new Date('2026-09-01T00:00:00Z') },
        },
        {
          id: generateUuidV7(),
          sku: 'TONER-100',
          sizeValue: null,
          sizeUnit: null,
          price: '120.00',
          isActive: true,
          product: { id: generateUuidV7(), name: 'Toner', status: 'DRAFT', images: [] },
          inventory: null,
        },
      ]);
      db.productVariant!.count!.mockResolvedValue(2);

      const res = await as(admin.token).get('/inventory?lowStock=true&search=serum');

      expect(res.status).toBe(200);
      expect(res.body.data.items[0]).toMatchObject({
        variantId,
        sku: 'SERUM-30',
        sizeValue: 30,
        price: 350,
        quantityOnHand: 3,
        lowStockThreshold: 5,
        isLowStock: true,
        stockStatus: 'LOW_STOCK',
        product: { name: 'Serum', imageUrl: 'https://cdn.example.com/serum.jpg' },
      });
      expect(res.body.data.items[0].product).not.toHaveProperty('images');
      expect(res.body.data.items[1]).toMatchObject({
        quantityOnHand: 0,
        lowStockThreshold: 5,
        isLowStock: true,
        stockStatus: 'OUT_OF_STOCK',
        updatedAt: null,
        product: { imageUrl: null },
      });

      const where = db.productVariant!.findMany!.mock.calls[0]![0].where;
      expect(where.AND).toHaveLength(3);
      expect(where.AND[2].OR[0]).toEqual({ inventory: null });
    });

    it('filters by stock status (low excludes empty, out includes missing records)', async () => {
      db.productVariant!.findMany!.mockResolvedValue([]);
      db.productVariant!.count!.mockResolvedValue(0);

      expect((await as(admin.token).get('/inventory?stockStatus=low')).status).toBe(200);
      const lowWhere = db.productVariant!.findMany!.mock.calls[0]![0].where;
      expect(lowWhere.AND).toHaveLength(2);
      expect(lowWhere.AND[1].inventory.quantityOnHand.gt).toBe(0);

      expect((await as(admin.token).get('/inventory?stockStatus=out')).status).toBe(200);
      const outWhere = db.productVariant!.findMany!.mock.calls[1]![0].where;
      expect(outWhere.AND[1].OR).toEqual([{ inventory: null }, { inventory: { quantityOnHand: { lte: 0 } } }]);

      expect((await as(admin.token).get('/inventory?stockStatus=empty')).status).toBe(422);
    });

    it('returns the variant summary and movement history with performer names', async () => {
      const performerId = generateUuidV7();
      db.productVariant!.findFirst!.mockResolvedValue({
        id: variantId,
        sku: 'SERUM-30',
        sizeValue: '30.00',
        sizeUnit: 'ML',
        price: '350.00',
        isActive: true,
        product: { id: generateUuidV7(), name: 'Serum', status: 'ACTIVE', images: [] },
        inventory: { quantityOnHand: 12, lowStockThreshold: 5, updatedAt: new Date('2026-09-01T00:00:00Z') },
      });
      const movements = [
        { id: generateUuidV7(), variantId, type: 'RESTOCK', quantityDelta: 10, quantityAfter: 12, orderId: null, performedBy: performerId, note: 'Lot 9', createdAt: '2026-09-01T00:00:00.000Z' },
        { id: generateUuidV7(), variantId, type: 'SALE', quantityDelta: -1, quantityAfter: 2, orderId: generateUuidV7(), performedBy: null, note: null, createdAt: '2026-08-30T00:00:00.000Z' },
      ];
      services.inventoryService.getVariantMovements.mockResolvedValue({
        items: movements,
        pagination: { page: 1, limit: 5, total: 2, totalPages: 1 },
      });
      db.user!.findMany!.mockResolvedValue([{ id: performerId, fullName: 'Stock Keeper' }]);

      const res = await as(admin.token).get(`/inventory/${variantId}/movements?limit=5`);

      expect(res.status).toBe(200);
      expect(res.body.data.variant).toMatchObject({ variantId, sku: 'SERUM-30', quantityOnHand: 12, stockStatus: 'IN_STOCK' });
      expect(res.body.data.items[0].performer).toEqual({ id: performerId, fullName: 'Stock Keeper' });
      expect(res.body.data.items[1].performer).toBeNull();
      expect(res.body.data.pagination.total).toBe(2);
      expect(services.inventoryService.getVariantMovements).toHaveBeenCalledWith(variantId, { page: 1, limit: 5 });
      expect(db.user!.findMany!.mock.calls[0]![0].where).toEqual({ id: { in: [performerId] } });
    });

    it('returns 404 for movements of an unknown variant', async () => {
      db.productVariant!.findFirst!.mockResolvedValue(null);

      const res = await as(admin.token).get(`/inventory/${variantId}/movements`);

      expect(res.status).toBe(404);
      expect(services.inventoryService.getVariantMovements).not.toHaveBeenCalled();
    });

    it('adjusts stock via the Inventory module, recording the admin', async () => {
      const result = { inventory: { variantId, quantityOnHand: 15 }, movement: { id: generateUuidV7() } };
      services.inventoryService.adjustStock.mockResolvedValue(result);

      const res = await as(admin.token).patch(`/inventory/${variantId}/adjust`, {
        quantity: 10,
        movementType: 'RESTOCK',
        note: 'Supplier delivery',
      });

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual(result);
      expect(services.inventoryService.adjustStock).toHaveBeenCalledWith(
        variantId,
        { quantity: 10, movementType: 'RESTOCK', note: 'Supplier delivery' },
        admin.user.id,
      );
    });

    it('validates adjustments (422) and propagates inventory errors', async () => {
      expect(
        (await as(admin.token).patch(`/inventory/${variantId}/adjust`, { quantity: 0, movementType: 'RESTOCK' })).status,
      ).toBe(422);

      services.inventoryService.adjustStock.mockRejectedValue(AppError.badRequest('Stock quantity cannot become negative'));
      const res = await as(admin.token).patch(`/inventory/${variantId}/adjust`, { quantity: -50, movementType: 'ADJUSTMENT' });
      expect(res.status).toBe(400);
    });
  });

  // ===========================================================================
  // REVIEWS
  // ===========================================================================
  describe('Reviews', () => {
    const reviewId = generateUuidV7();
    const reviewRecord = (status: string) => ({
      id: reviewId,
      rating: 2,
      comment: 'Not for me',
      status,
      orderItemId: generateUuidV7(),
      createdAt: new Date('2026-09-20T00:00:00Z'),
      updatedAt: new Date('2026-09-20T00:00:00Z'),
      product: {
        id: generateUuidV7(),
        name: 'Serum',
        slug: 'serum',
        images: [{ url: 'https://cdn.example.com/serum.jpg' }],
      },
      user: { id: generateUuidV7(), fullName: 'Sara Hassan' },
    });

    it('lists reviews with reviewer name only', async () => {
      db.productReview!.findMany!.mockResolvedValue([reviewRecord('PUBLISHED')]);
      db.productReview!.count!.mockResolvedValue(1);

      const res = await as(admin.token).get('/reviews?status=PUBLISHED&rating=2');

      expect(res.status).toBe(200);
      expect(res.body.data.items[0]).toMatchObject({
        id: reviewId,
        status: 'PUBLISHED',
        isVerifiedPurchase: true,
        reviewer: { fullName: 'Sara Hassan' },
      });
      expect(res.body.data.items[0].reviewer).not.toHaveProperty('email');
      expect(res.body.data.items[0].reviewer).not.toHaveProperty('phoneE164');
      expect(db.productReview!.findMany!.mock.calls[0]![0].where).toEqual({ status: 'PUBLISHED', rating: 2 });
      expect(res.body.data.items[0].product).toEqual({
        id: expect.any(String),
        name: 'Serum',
        slug: 'serum',
        imageUrl: 'https://cdn.example.com/serum.jpg',
      });
    });

    it('searches reviewer name, product name and comment', async () => {
      db.productReview!.findMany!.mockResolvedValue([]);
      db.productReview!.count!.mockResolvedValue(0);

      const res = await as(admin.token).get('/reviews?search=serum');

      expect(res.status).toBe(200);
      expect(db.productReview!.findMany!.mock.calls[0]![0].where).toEqual({
        OR: [
          { user: { fullName: { contains: 'serum' } } },
          { product: { name: { contains: 'serum' } } },
          { comment: { contains: 'serum' } },
        ],
      });
      expect((await as(admin.token).get(`/reviews?search=${'x'.repeat(101)}`)).status).toBe(422);
    });

    it('hides a review via the Reviews module (rating refresh)', async () => {
      services.reviewsService.moderateReview.mockResolvedValue(undefined);
      db.productReview!.findUnique!.mockResolvedValue(reviewRecord('HIDDEN'));

      const res = await as(admin.token).patch(`/reviews/${reviewId}/status`, { status: 'HIDDEN' });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('HIDDEN');
      expect(services.reviewsService.moderateReview).toHaveBeenCalledWith(reviewId, 'HIDDEN');
    });

    it('returns 404 for an unknown review and 422 for an invalid status', async () => {
      services.reviewsService.moderateReview.mockRejectedValue(AppError.notFound('Review not found'));

      expect((await as(admin.token).patch(`/reviews/${reviewId}/status`, { status: 'PUBLISHED' })).status).toBe(404);
      expect((await as(admin.token).patch(`/reviews/${reviewId}/status`, { status: 'DELETED' })).status).toBe(422);
    });
  });
});
