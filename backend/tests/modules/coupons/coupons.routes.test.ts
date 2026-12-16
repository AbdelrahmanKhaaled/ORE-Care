import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '@/app.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { CouponsRepository } from '@/modules/coupons/coupons.repository.js';
import { CouponsService } from '@/modules/coupons/coupons.service.js';

import {
  addToCart,
  createInMemoryOrdersPrisma,
  type MockPrisma,
  type Row,
  seedAddress,
  seedCoupon,
  seedUser,
  seedProduct,
} from '../orders/orders.test-helpers.js';

const DAY = 24 * 60 * 60 * 1000;
const COUPON_PERMISSIONS = ['COUPONS_VIEW', 'COUPONS_CREATE', 'COUPONS_UPDATE'];

describe('Coupons', () => {
  let app: Express;
  let db: MockPrisma;
  let customer: { id: string; token: string };
  let otherCustomer: { id: string; token: string };
  let admin: { id: string; token: string };
  let addressId: string;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const cartRow = (userId: string) => db.state.carts.find((c) => c.userId === userId) as Row;
  const couponRow = (id: string) => db.state.coupons.find((c) => c.id === id) as Row;

  const cartOf = (userId: string, price: string, quantity = 1) =>
    addToCart(db, userId, seedProduct(db, { price, stock: 50 }), quantity);

  const apply = (code: string, token = customer.token) =>
    request(app).post('/api/cart/coupon').set(auth(token)).send({ code });
  const removeCoupon = (token = customer.token) => request(app).delete('/api/cart/coupon').set(auth(token));
  const getCart = (token = customer.token) => request(app).get('/api/cart').set(auth(token));
  const preview = (body: Record<string, unknown> = {}, token = customer.token) =>
    request(app).post('/api/orders/preview').set(auth(token)).send({ addressId, ...body });
  const placeOrder = (body: Record<string, unknown> = {}, token = customer.token) =>
    request(app).post('/api/orders').set(auth(token)).send({ addressId, ...body });

  const adminGet = (path: string, token = admin.token) => request(app).get(`/api/admin${path}`).set(auth(token));
  const adminPost = (body: Record<string, unknown>, token = admin.token) =>
    request(app).post('/api/admin/coupons').set(auth(token)).send(body);
  const adminPatch = (path: string, body: Record<string, unknown>, token = admin.token) =>
    request(app).patch(`/api/admin${path}`).set(auth(token)).send(body);

  /** A redeemed order placed through the real checkout flow. */
  const orderWith = async (code: string, user = customer, price = '200.00') => {
    cartOf(user.id, price);
    await apply(code, user.token).expect(200);
    const address = user === customer ? addressId : seedAddress(db, user.id);
    const res = await request(app).post('/api/orders').set(auth(user.token)).send({ addressId: address });
    expect(res.status).toBe(201);
    return res.body.data;
  };

  beforeEach(() => {
    db = createInMemoryOrdersPrisma();
    app = createApp({ config: env, appInfo, prisma: db as unknown as PrismaClient, orderIntegration: { async confirm() {}, async ensureShipment() {} } });
    customer = seedUser(db, 'CUSTOMER', 'Sarah Nour');
    otherCustomer = seedUser(db, 'CUSTOMER', 'Ahmed Ali');
    admin = seedUser(db, 'ADMIN', 'Ops Admin');
    for (const code of [...COUPON_PERMISSIONS, 'ORDERS_VIEW', 'ORDERS_UPDATE_STATUS']) {
      db.grants.push({ userId: admin.id, code });
    }
    addressId = seedAddress(db, customer.id);
  });

  // ===========================================================================
  // Admin management
  // ===========================================================================
  describe('Admin management', () => {
    const validBody = (overrides: Record<string, unknown> = {}) => ({
      code: ' summer15 ',
      description: 'Summer sale',
      discountType: 'PERCENTAGE',
      discountValue: 15,
      maxDiscountAmount: 50,
      minOrderAmount: 100,
      usageLimitTotal: 100,
      usageLimitPerUser: 1,
      startsAt: '2026-06-01T00:00:00.000Z',
      endsAt: '2027-06-01T00:00:00.000Z',
      ...overrides,
    });

    it('creates a coupon with an upper-case code, records the creator and audits it', async () => {
      const res = await adminPost(validBody());

      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({
        code: 'SUMMER15',
        description: 'Summer sale',
        discountType: 'PERCENTAGE',
        discountValue: 15,
        maxDiscountAmount: 50,
        minOrderAmount: 100,
        usageLimitTotal: 100,
        usageLimitPerUser: 1,
        timesUsed: 0,
        isActive: true,
        usage: { redemptions: 0, cancelledRedemptions: 0, uniqueCustomers: 0, totalDiscount: 0, remainingUses: 100 },
      });
      expect(couponRow(res.body.data.id)).toMatchObject({ createdBy: admin.id, discountValue: '15.00' });
      expect(db.auditLogs).toEqual([
        expect.objectContaining({ action: 'COUPON_CREATED', module: 'COUPONS', entityId: res.body.data.id }),
      ]);
    });

    it('refuses a duplicate code regardless of case', async () => {
      seedCoupon(db, { code: 'SUMMER15' });
      const res = await adminPost(validBody({ code: 'Summer15' }));

      expect(res.status).toBe(409);
      expect(res.body.error.details.reason).toBe('COUPON_CODE_TAKEN');
      expect(db.state.coupons).toHaveLength(1);
    });

    it('maps a unique-constraint race on create to the same conflict', async () => {
      db.coupon.create.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'P2002' }));
      const res = await adminPost(validBody());
      expect(res.status).toBe(409);
      expect(res.body.error.details.reason).toBe('COUPON_CODE_TAKEN');
    });

    it.each([
      ['a percentage above 100', { discountValue: 120 }, 'discountValue'],
      ['a zero percentage', { discountValue: 0 }, 'discountValue'],
      ['a zero fixed amount', { discountType: 'FIXED_AMOUNT', discountValue: 0, maxDiscountAmount: null }, 'discountValue'],
      ['a free delivery value', { discountType: 'FREE_DELIVERY', discountValue: 5, maxDiscountAmount: null }, 'discountValue'],
      ['a maximum discount on a fixed coupon', { discountType: 'FIXED_AMOUNT', discountValue: 20 }, 'maxDiscountAmount'],
      ['an end before the start', { endsAt: '2026-05-01T00:00:00.000Z' }, 'endsAt'],
      ['a per-customer limit above the total', { usageLimitTotal: 1, usageLimitPerUser: 2 }, 'usageLimitPerUser'],
      ['a negative minimum order', { minOrderAmount: -5 }, 'minOrderAmount'],
      ['a zero usage limit', { usageLimitTotal: 0 }, 'usageLimitTotal'],
      ['an invalid code', { code: 'no spaces!' }, 'code'],
      ['three decimals', { discountValue: 10.555 }, 'discountValue'],
    ])('rejects %s with 422', async (_label, overrides, path) => {
      const res = await adminPost(validBody(overrides));

      expect(res.status).toBe(422);
      expect(res.body.error.details).toEqual(expect.arrayContaining([expect.objectContaining({ path })]));
      expect(db.state.coupons).toHaveLength(0);
    });

    it('creates fixed and free-delivery coupons', async () => {
      const fixed = await adminPost(
        validBody({ code: 'FLAT25', discountType: 'FIXED_AMOUNT', discountValue: 25, maxDiscountAmount: null }),
      );
      const free = await adminPost(
        validBody({ code: 'SHIPFREE', discountType: 'FREE_DELIVERY', discountValue: 0, maxDiscountAmount: null }),
      );
      expect(fixed.status).toBe(201);
      expect(free.status).toBe(201);
      expect(free.body.data).toMatchObject({ discountType: 'FREE_DELIVERY', discountValue: 0 });
    });

    it('edits a coupon, validates the merged result and audits old and new values', async () => {
      const coupon = seedCoupon(db, { code: 'EDITME', maxDiscountAmount: '40.00' });

      const res = await adminPatch(`/coupons/${coupon.id}`, { discountValue: 20, usageLimitTotal: 5 });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ discountValue: 20, usageLimitTotal: 5, maxDiscountAmount: 40 });
      expect(db.auditLogs.at(-1)).toMatchObject({
        action: 'COUPON_UPDATED',
        oldValue: expect.objectContaining({ discountValue: '10.00' }),
        newValue: expect.objectContaining({ discountValue: '20.00' }),
      });

      // Switching to a fixed amount while the stored maximum discount remains is not allowed.
      const invalid = await adminPatch(`/coupons/${coupon.id}`, { discountType: 'FIXED_AMOUNT' });
      expect(invalid.status).toBe(422);
      expect(invalid.body.error.details[0]).toMatchObject({ path: 'maxDiscountAmount' });
      expect(couponRow(coupon.id).discountType).toBe('PERCENTAGE');

      const fixed = await adminPatch(`/coupons/${coupon.id}`, { discountType: 'FIXED_AMOUNT', maxDiscountAmount: null });
      expect(fixed.status).toBe(200);
    });

    it('refuses to rename to an existing code and locks the code once used', async () => {
      seedCoupon(db, { code: 'TAKEN' });
      const coupon = seedCoupon(db, { code: 'MINE' });

      const taken = await adminPatch(`/coupons/${coupon.id}`, { code: 'taken' });
      expect(taken.status).toBe(409);
      expect(taken.body.error.details.reason).toBe('COUPON_CODE_TAKEN');

      await orderWith('MINE');
      const locked = await adminPatch(`/coupons/${coupon.id}`, { code: 'RENAMED' });
      expect(locked.status).toBe(409);
      expect(locked.body.error.details.reason).toBe('COUPON_CODE_LOCKED');

      const sameCode = await adminPatch(`/coupons/${coupon.id}`, { code: 'mine', description: 'still fine' });
      expect(sameCode.status).toBe(200);
    });

    it('rejects an empty edit and unknown coupons', async () => {
      const coupon = seedCoupon(db);
      expect((await adminPatch(`/coupons/${coupon.id}`, {})).status).toBe(422);
      expect((await adminPatch(`/coupons/${generateUuidV7()}`, { discountValue: 5 })).status).toBe(404);
      expect((await adminGet(`/coupons/${generateUuidV7()}`)).status).toBe(404);
      expect((await adminGet('/coupons/not-a-uuid')).status).toBe(422);
    });

    it('disables and re-enables a coupon, auditing only real changes', async () => {
      const coupon = seedCoupon(db, { code: 'TOGGLE' });

      const disabled = await adminPatch(`/coupons/${coupon.id}/status`, { isActive: false });
      expect(disabled.status).toBe(200);
      expect(disabled.body.data).toMatchObject({ isActive: false, status: 'INACTIVE' });

      await adminPatch(`/coupons/${coupon.id}/status`, { isActive: false }).expect(200);
      const enabled = await adminPatch(`/coupons/${coupon.id}/status`, { isActive: true });
      expect(enabled.body.data).toMatchObject({ isActive: true, status: 'ACTIVE' });

      expect(db.auditLogs.map((log) => log.action)).toEqual(['COUPON_DISABLED', 'COUPON_ENABLED']);
    });

    it('lists coupons newest first with search, type and status filters and pagination', async () => {
      const now = Date.now();
      seedCoupon(db, { code: 'ACTIVE10' });
      seedCoupon(db, { code: 'SOON20', startsAt: new Date(now + DAY) });
      seedCoupon(db, { code: 'OLD30', endsAt: new Date(now - DAY) });
      seedCoupon(db, { code: 'GONE40', usageLimitTotal: 2, timesUsed: 2 });
      seedCoupon(db, { code: 'OFF50', isActive: false });
      seedCoupon(db, { code: 'FLAT60', discountType: 'FIXED_AMOUNT', discountValue: '60.00' });
      seedCoupon(db, { code: 'DELETED', deletedAt: new Date() });

      const all = await adminGet('/coupons');
      expect(all.status).toBe(200);
      expect(all.body.data.items.map((c: Row) => c.code)).toEqual([
        'FLAT60',
        'OFF50',
        'GONE40',
        'OLD30',
        'SOON20',
        'ACTIVE10',
      ]);
      expect(all.body.data.items.map((c: Row) => c.status)).toEqual([
        'ACTIVE',
        'INACTIVE',
        'EXHAUSTED',
        'EXPIRED',
        'SCHEDULED',
        'ACTIVE',
      ]);

      const codes = async (query: string) =>
        (await adminGet(`/coupons?${query}`)).body.data.items.map((c: Row) => c.code);
      expect(await codes('search=old')).toEqual(['OLD30']);
      expect(await codes('type=FIXED_AMOUNT')).toEqual(['FLAT60']);
      expect(await codes('status=ACTIVE')).toEqual(['FLAT60', 'ACTIVE10']);
      expect(await codes('status=SCHEDULED')).toEqual(['SOON20']);
      expect(await codes('status=EXPIRED')).toEqual(['OLD30']);
      expect(await codes('status=EXHAUSTED')).toEqual(['GONE40']);
      expect(await codes('status=INACTIVE')).toEqual(['OFF50']);

      const page = await adminGet('/coupons?page=2&limit=4');
      expect(page.body.data.items.map((c: Row) => c.code)).toEqual(['SOON20', 'ACTIVE10']);
      expect(page.body.data.pagination).toEqual({ page: 2, limit: 4, total: 6, totalPages: 2 });

      expect((await adminGet('/coupons?status=SOMETIMES')).status).toBe(422);
    });

    it('shows usage and the redemption history with filters and pagination', async () => {
      const coupon = seedCoupon(db, { code: 'TRACK', discountType: 'FIXED_AMOUNT', discountValue: '20.00' });
      const other = seedCoupon(db, { code: 'OTHER' });
      const first = await orderWith('TRACK');
      const second = await orderWith('TRACK', otherCustomer);
      await orderWith('OTHER');
      await request(app).delete(`/api/orders/${first.id}`).set(auth(customer.token)).expect(200);

      const detail = await adminGet(`/coupons/${coupon.id}`);
      expect(detail.body.data).toMatchObject({
        timesUsed: 1,
        usage: { redemptions: 1, cancelledRedemptions: 1, uniqueCustomers: 1, totalDiscount: 20, remainingUses: null },
      });

      const history = await adminGet(`/coupons/redemptions?couponId=${coupon.id}`);
      expect(history.status).toBe(200);
      expect(history.body.data.items).toEqual([
        expect.objectContaining({
          couponCode: 'TRACK',
          discountAmount: 20,
          customer: { id: otherCustomer.id, fullName: 'Ahmed Ali', phone: expect.any(String) },
          order: expect.objectContaining({ id: second.id, orderNumber: second.orderNumber, status: 'PENDING' }),
        }),
        expect.objectContaining({ order: expect.objectContaining({ id: first.id, status: 'CANCELLED' }) }),
      ]);

      const all = await adminGet('/coupons/redemptions?limit=2');
      expect(all.body.data.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
      const byCustomer = await adminGet('/coupons/redemptions?search=Ahmed');
      expect(byCustomer.body.data.items.map((r: Row) => r.order.id)).toEqual([second.id]);
      const byCode = await adminGet('/coupons/redemptions?search=other');
      expect(byCode.body.data.items.map((r: Row) => r.couponId)).toEqual([other.id]);
      const future = await adminGet(`/coupons/redemptions?from=${new Date(Date.now() + DAY).toISOString()}`);
      expect(future.body.data.items).toHaveLength(0);
      expect((await adminGet('/coupons/redemptions?from=2026-10-05&to=2026-10-01')).status).toBe(422);
    });

    it('keeps the code charged on old orders after a coupon is edited', async () => {
      const coupon = seedCoupon(db, { code: 'FIRST' });
      const order = await orderWith('FIRST');
      couponRow(coupon.id).code = 'RENAMED';
      couponRow(coupon.id).discountValue = '90.00';

      const res = await request(app).get(`/api/orders/${order.id}`).set(auth(customer.token));
      expect(res.body.data.coupon).toEqual({ code: 'FIRST', discountAmount: 20 });
      const history = await adminGet('/coupons/redemptions');
      expect(history.body.data.items[0].couponCode).toBe('FIRST');
    });

    describe('Access control', () => {
      const endpoints = (id: string) => [
        { method: 'get', path: '/api/admin/coupons', code: 'COUPONS_VIEW' },
        { method: 'get', path: '/api/admin/coupons/redemptions', code: 'COUPONS_VIEW' },
        { method: 'get', path: `/api/admin/coupons/${id}`, code: 'COUPONS_VIEW' },
        { method: 'post', path: '/api/admin/coupons', code: 'COUPONS_CREATE' },
        { method: 'patch', path: `/api/admin/coupons/${id}`, code: 'COUPONS_UPDATE' },
        { method: 'patch', path: `/api/admin/coupons/${id}/status`, code: 'COUPONS_UPDATE' },
      ] as const;

      it('requires authentication', async () => {
        for (const { method, path } of endpoints(generateUuidV7())) {
          expect((await request(app)[method](path).send({})).status).toBe(401);
        }
      });

      it('forbids customers', async () => {
        for (const { method, path } of endpoints(generateUuidV7())) {
          expect((await request(app)[method](path).set(auth(customer.token)).send({})).status).toBe(403);
        }
      });

      it('requires the matching permission for each endpoint', async () => {
        const coupon = seedCoupon(db, { code: 'GUARDED' });
        const staff = seedUser(db, 'ADMIN', 'Limited Admin');

        for (const { method, path } of endpoints(coupon.id)) {
          const res = await request(app)[method](path).set(auth(staff.token)).send({ isActive: false });
          expect(res.status).toBe(403);
        }
        expect(couponRow(coupon.id).isActive).toBe(true);

        db.grants.push({ userId: staff.id, code: 'COUPONS_VIEW' });
        expect((await adminGet('/coupons', staff.token)).status).toBe(200);
        expect((await adminPatch(`/coupons/${coupon.id}/status`, { isActive: false }, staff.token)).status).toBe(403);
      });

      it('lets a SUPER_ADMIN manage coupons without explicit grants', async () => {
        const owner = seedUser(db, 'SUPER_ADMIN', 'Owner');
        expect((await adminGet('/coupons', owner.token)).status).toBe(200);
      });
    });
  });

  // ===========================================================================
  // Cart: apply and remove
  // ===========================================================================
  describe('Cart', () => {
    it('applies a percentage coupon and returns the server-side totals without internal IDs', async () => {
      seedCoupon(db, { code: 'SAVE10' });
      cartOf(customer.id, '125.25', 2);

      const res = await apply('save10');

      expect(res.status).toBe(200);
      expect(res.body.data.summary).toEqual({ totalItems: 2, totalPrice: 250.5, couponDiscount: 25.05, total: 225.45 });
      expect(res.body.data.coupon).toEqual({
        code: 'SAVE10',
        discountType: 'PERCENTAGE',
        discountValue: 10,
        maxDiscountAmount: null,
        minOrderAmount: null,
        status: 'APPLIED',
        discountAmount: 25.05,
        freeDelivery: false,
        reason: null,
        message: null,
        shortfallAmount: null,
      });
      expect(JSON.stringify(res.body.data.coupon)).not.toContain(couponRow(db.state.coupons[0]!.id).id);
      expect(cartRow(customer.id).couponId).toBe(db.state.coupons[0]!.id);
      expect((await getCart()).body.data.summary.total).toBe(225.45);
    });

    it('caps a percentage at the maximum discount', async () => {
      seedCoupon(db, { code: 'HALF', discountValue: '50.00', maxDiscountAmount: '30.00' });
      cartOf(customer.id, '200.00');
      const res = await apply('HALF');
      expect(res.body.data.summary).toMatchObject({ couponDiscount: 30, total: 170 });
    });

    it('applies a fixed amount but never below zero', async () => {
      seedCoupon(db, { code: 'FLAT50', discountType: 'FIXED_AMOUNT', discountValue: '50.00' });
      seedCoupon(db, { code: 'FLAT500', discountType: 'FIXED_AMOUNT', discountValue: '500.00' });
      cartOf(customer.id, '120.00');

      expect((await apply('FLAT50')).body.data.summary).toMatchObject({ couponDiscount: 50, total: 70 });
      expect((await apply('FLAT500')).body.data.summary).toMatchObject({ couponDiscount: 120, total: 0 });
    });

    it('accepts free delivery without discounting the products', async () => {
      seedCoupon(db, { code: 'SHIPFREE', discountType: 'FREE_DELIVERY', discountValue: '0.00' });
      cartOf(customer.id, '80.00');
      const res = await apply('SHIPFREE');
      expect(res.body.data.summary).toMatchObject({ couponDiscount: 0, total: 80 });
      expect(res.body.data.coupon).toMatchObject({ status: 'APPLIED', freeDelivery: true, discountAmount: 0 });
    });

    it.each([
      ['unknown', {}, 'NOPE', 'COUPON_NOT_FOUND'],
      ['deleted', { deletedAt: new Date() }, 'DELETED', 'COUPON_NOT_FOUND'],
      ['inactive', { isActive: false }, 'PAUSED', 'COUPON_INACTIVE'],
      ['not started', { startsAt: new Date(Date.now() + DAY) }, 'LATER', 'COUPON_NOT_STARTED'],
      ['expired', { endsAt: new Date(Date.now() - 1000) }, 'BYGONE', 'COUPON_EXPIRED'],
      ['used up', { usageLimitTotal: 5, timesUsed: 5 }, 'POPULAR', 'COUPON_USAGE_LIMIT_REACHED'],
    ])('refuses an %s coupon with a safe 409 and leaves the cart untouched', async (_label, overrides, code, reason) => {
      if (code !== 'NOPE') seedCoupon(db, { code, ...overrides });
      cartOf(customer.id, '100.00');

      const res = await apply(code);

      expect(res.status).toBe(409);
      expect(res.body.error.details).toEqual({ reason });
      expect(res.body.message).not.toMatch(/prisma|sql|constraint/i);
      expect(cartRow(customer.id).couponId).toBeNull();
    });

    it('explains how much is missing for the minimum order', async () => {
      seedCoupon(db, { code: 'BIG', minOrderAmount: '300.00' });
      cartOf(customer.id, '250.50');

      const res = await apply('BIG');

      expect(res.status).toBe(409);
      expect(res.body.error.details).toEqual({
        reason: 'COUPON_MIN_ORDER_NOT_MET',
        minOrderAmount: 300,
        shortfallAmount: 49.5,
      });
      expect(res.body.message).toBe('Add 49.50 SAR more to use this coupon (minimum order 300.00 SAR).');
    });

    it('enforces the per-customer limit against earlier orders', async () => {
      seedCoupon(db, { code: 'ONCE', usageLimitPerUser: 1 });
      await orderWith('ONCE');
      cartOf(customer.id, '100.00');

      const res = await apply('ONCE');
      expect(res.status).toBe(409);
      expect(res.body.error.details.reason).toBe('COUPON_PER_USER_LIMIT_REACHED');

      // Another customer still has their own quota.
      cartOf(otherCustomer.id, '100.00');
      expect((await apply('ONCE', otherCustomer.token)).status).toBe(200);
    });

    it('keeps the current coupon when another code is refused', async () => {
      seedCoupon(db, { code: 'GOOD' });
      cartOf(customer.id, '100.00');
      await apply('GOOD').expect(200);

      expect((await apply('BAD')).status).toBe(409);
      expect((await getCart()).body.data.coupon.code).toBe('GOOD');
    });

    it('replaces the coupon when another valid code is applied', async () => {
      seedCoupon(db, { code: 'FIRST' });
      seedCoupon(db, { code: 'SECOND', discountType: 'FIXED_AMOUNT', discountValue: '5.00' });
      cartOf(customer.id, '100.00');
      await apply('FIRST').expect(200);
      const res = await apply('SECOND');
      expect(res.body.data.coupon.code).toBe('SECOND');
      expect(res.body.data.summary.couponDiscount).toBe(5);
    });

    it('asks for products before a coupon can be applied', async () => {
      seedCoupon(db, { code: 'SAVE10' });
      const res = await apply('SAVE10');
      expect(res.status).toBe(400);
      expect(res.body.error.details.reason).toBe('CART_EMPTY');
    });

    it('validates the code input', async () => {
      cartOf(customer.id, '100.00');
      expect((await apply('   ')).status).toBe(422);
      expect((await apply('X'.repeat(41))).status).toBe(422);
      expect((await request(app).post('/api/cart/coupon').set(auth(customer.token)).send({})).status).toBe(422);
    });

    it('removes the coupon and recalculates (idempotently)', async () => {
      seedCoupon(db, { code: 'SAVE10' });
      cartOf(customer.id, '100.00');
      await apply('SAVE10').expect(200);

      const res = await removeCoupon();
      expect(res.status).toBe(200);
      expect(res.body.data.coupon).toBeNull();
      expect(res.body.data.summary).toMatchObject({ couponDiscount: 0, total: 100 });
      expect((await removeCoupon()).status).toBe(200);
    });

    it('marks a coupon INVALID when it is disabled after being applied, without dropping it', async () => {
      const coupon = seedCoupon(db, { code: 'SAVE10' });
      cartOf(customer.id, '100.00');
      await apply('SAVE10').expect(200);
      couponRow(coupon.id).isActive = false;

      const res = await getCart();
      expect(res.body.data.coupon).toMatchObject({
        code: 'SAVE10',
        status: 'INVALID',
        reason: 'COUPON_INACTIVE',
        message: 'This coupon is no longer active.',
        discountAmount: 0,
      });
      expect(res.body.data.summary).toMatchObject({ couponDiscount: 0, total: 100 });
    });

    it('marks a coupon INVALID with the shortfall when the cart drops below the minimum', async () => {
      seedCoupon(db, { code: 'MIN150', minOrderAmount: '150.00' });
      cartOf(customer.id, '100.00', 2);
      await apply('MIN150').expect(200);
      db.state.cartItems[0]!.quantity = 1;

      const res = await getCart();
      expect(res.body.data.coupon).toMatchObject({
        status: 'INVALID',
        reason: 'COUPON_MIN_ORDER_NOT_MET',
        shortfallAmount: 50,
      });
    });

    it('limits failed code attempts per customer', async () => {
      seedCoupon(db, { code: 'REAL' });
      cartOf(customer.id, '100.00');

      for (let attempt = 0; attempt < 10; attempt++) {
        expect((await apply(`GUESS${attempt}`)).status).toBe(409);
      }
      const blocked = await apply('REAL');
      expect(blocked.status).toBe(429);
      expect(blocked.body.error.details.reason).toBe('COUPON_ATTEMPTS_EXCEEDED');

      cartOf(otherCustomer.id, '100.00');
      expect((await apply('REAL', otherCustomer.token)).status).toBe(200);
    });

    it('only touches the signed-in customer’s cart and requires authentication', async () => {
      seedCoupon(db, { code: 'SAVE10' });
      cartOf(customer.id, '100.00');
      cartOf(otherCustomer.id, '100.00');
      await apply('SAVE10').expect(200);

      await removeCoupon(otherCustomer.token).expect(200);
      expect(cartRow(customer.id).couponId).not.toBeNull();

      expect((await request(app).post('/api/cart/coupon').send({ code: 'SAVE10' })).status).toBe(401);
      expect((await request(app).delete('/api/cart/coupon')).status).toBe(401);
    });
  });

  // ===========================================================================
  // Checkout and redemption
  // ===========================================================================
  describe('Checkout', () => {
    it('prices preview and order identically and snapshots the coupon on the order', async () => {
      const coupon = seedCoupon(db, { code: 'SAVE10', usageLimitTotal: 10 });
      cartOf(customer.id, '125.25', 2);
      await apply('SAVE10').expect(200);

      const quote = await preview({ couponCode: 'save10' });
      expect(quote.status).toBe(200);
      expect(quote.body.data).toMatchObject({
        subtotalAmount: 250.5,
        discountAmount: 25.05,
        deliveryFee: 0,
        totalAmount: 225.45,
        coupon: { code: 'SAVE10', discountType: 'PERCENTAGE', discountAmount: 25.05, deliveryDiscountAmount: 0 },
      });

      const res = await placeOrder({ couponCode: 'SAVE10' });
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({
        subtotalAmount: 250.5,
        discountAmount: 25.05,
        totalAmount: 225.45,
        coupon: { code: 'SAVE10', discountAmount: 25.05 },
        payment: expect.objectContaining({ amount: 225.45 }),
      });

      const order = db.state.orders[0]!;
      expect(order).toMatchObject({ couponId: coupon.id, couponCode: 'SAVE10', discountAmount: '25.05' });
      expect(db.state.couponRedemptions).toEqual([
        expect.objectContaining({ couponId: coupon.id, userId: customer.id, orderId: order.id, discountAmount: '25.05' }),
      ]);
      expect(couponRow(coupon.id).timesUsed).toBe(1);
      expect(cartRow(customer.id).couponId).toBeNull();
    });

    it('ignores forged amounts in the request body', async () => {
      seedCoupon(db, { code: 'SAVE10' });
      cartOf(customer.id, '100.00');
      await apply('SAVE10').expect(200);

      const res = await placeOrder({ discountAmount: 99, totalAmount: 1, couponDiscount: 100, deliveryFee: 0, shippingFee: 0 });
      expect(res.status).toBe(201);
      // 100.00 is below the 150.00 free-shipping threshold: the configured 20.00 shipping fee applies.
      expect(res.body.data).toMatchObject({ discountAmount: 10, deliveryFee: 20, totalAmount: 110 });
    });

    it('orders without a discount once the coupon was removed', async () => {
      seedCoupon(db, { code: 'SAVE10' });
      cartOf(customer.id, '100.00');
      await apply('SAVE10').expect(200);
      await removeCoupon().expect(200);

      const res = await placeOrder();
      expect(res.body.data).toMatchObject({ discountAmount: 0, deliveryFee: 20, totalAmount: 120, coupon: null });
      expect(db.state.couponRedemptions).toHaveLength(0);
    });

    it('refuses an order when the page showed a different coupon', async () => {
      seedCoupon(db, { code: 'SAVE10' });
      cartOf(customer.id, '100.00');

      const unexpected = await placeOrder({ couponCode: 'SAVE10' });
      expect(unexpected.status).toBe(409);
      expect(unexpected.body.error.details).toEqual({ reason: 'COUPON_CHANGED', couponCode: null });

      await apply('SAVE10').expect(200);
      const missing = await preview({ couponCode: null });
      expect(missing.status).toBe(409);
      expect(missing.body.error.details).toEqual({ reason: 'COUPON_CHANGED', couponCode: 'SAVE10' });
      expect(db.state.orders).toHaveLength(0);
    });

    it.each([
      ['disabled', (c: Row) => (c.isActive = false), 'COUPON_INACTIVE'],
      ['expired', (c: Row) => (c.endsAt = new Date(Date.now() - 1000)), 'COUPON_EXPIRED'],
      ['used up', (c: Row) => Object.assign(c, { usageLimitTotal: 1, timesUsed: 1 }), 'COUPON_USAGE_LIMIT_REACHED'],
      ['soft-deleted', (c: Row) => (c.deletedAt = new Date()), 'COUPON_NOT_FOUND'],
    ])('refuses preview and order when the coupon was %s after it was applied', async (_label, mutate, reason) => {
      const coupon = seedCoupon(db, { code: 'STALE' });
      cartOf(customer.id, '100.00');
      await apply('STALE').expect(200);
      mutate(couponRow(coupon.id));

      const quote = await preview();
      expect(quote.status).toBe(409);
      expect(quote.body.error.details.reason).toBe(reason);
      expect(quote.body.message).toMatch(/^Your coupon can no longer be used: /);

      const res = await placeOrder();
      expect(res.status).toBe(409);
      expect(db.state.orders).toHaveLength(0);
      expect(db.state.cartItems).toHaveLength(1);
      expect(cartRow(customer.id).couponId).toBe(coupon.id);
    });

    it('refuses an order whose coupon changed between pricing and placement', async () => {
      const coupon = seedCoupon(db, { code: 'MOVING' });
      cartOf(customer.id, '100.00');
      await apply('MOVING').expect(200);
      // The checkout quote sees 50%; by the time the order transaction locks the coupon it is 10% again.
      db.coupon.findUnique.mockImplementationOnce(async () => ({ ...couponRow(coupon.id), discountValue: '50.00' }));

      const res = await placeOrder();
      expect(res.status).toBe(409);
      expect(res.body.error.details.reason).toBe('COUPON_CHANGED');
      expect(db.state.orders).toHaveLength(0);
      expect(couponRow(coupon.id).timesUsed).toBe(0);
      expect(db.state.couponRedemptions).toHaveLength(0);
    });

    it('rolls the coupon use back when the order fails after redemption', async () => {
      const coupon = seedCoupon(db, { code: 'ROLLBACK', usageLimitTotal: 1 });
      cartOf(customer.id, '100.00');
      await apply('ROLLBACK').expect(200);
      db.orderItem.createMany.mockRejectedValueOnce(new Error('disk full'));

      const res = await placeOrder();
      expect(res.status).toBe(500);
      expect(db.state.orders).toHaveLength(0);
      expect(db.state.couponRedemptions).toHaveLength(0);
      expect(couponRow(coupon.id).timesUsed).toBe(0);
      expect(cartRow(customer.id).couponId).toBe(coupon.id);
      expect(db.state.cartItems).toHaveLength(1);

      // The coupon is still usable afterwards.
      expect((await placeOrder()).status).toBe(201);
      expect(couponRow(coupon.id).timesUsed).toBe(1);
    });

    it('creates only one order and one redemption for a double submission', async () => {
      const coupon = seedCoupon(db, { code: 'DOUBLE' });
      cartOf(customer.id, '100.00');
      await apply('DOUBLE').expect(200);

      const responses = await Promise.all([placeOrder(), placeOrder()]);
      const statuses = responses.map((r) => r.status).sort();
      expect(statuses[0]).toBe(201);
      expect([400, 409]).toContain(statuses[1]);
      expect(db.state.orders).toHaveLength(1);
      expect(db.state.couponRedemptions).toHaveLength(1);
      expect(couponRow(coupon.id).timesUsed).toBe(1);
    });

    it('gives the use back when a pending order is cancelled, keeping the redemption for history', async () => {
      const coupon = seedCoupon(db, { code: 'ONCE', usageLimitTotal: 1, usageLimitPerUser: 1 });
      const order = await orderWith('ONCE');
      expect(couponRow(coupon.id).timesUsed).toBe(1);

      await request(app).delete(`/api/orders/${order.id}`).set(auth(customer.token)).expect(200);
      expect(couponRow(coupon.id).timesUsed).toBe(0);
      expect(db.state.couponRedemptions).toHaveLength(1);

      const again = await orderWith('ONCE');
      expect(again.coupon).toEqual({ code: 'ONCE', discountAmount: 20 });
      expect(couponRow(coupon.id).timesUsed).toBe(1);
    });

    it('does not release usage when an order without a coupon is cancelled', async () => {
      const coupon = seedCoupon(db, { code: 'KEEP', timesUsed: 3 });
      cartOf(customer.id, '100.00');
      const order = (await placeOrder()).body.data;
      await request(app).delete(`/api/orders/${order.id}`).set(auth(customer.token)).expect(200);
      expect(couponRow(coupon.id).timesUsed).toBe(3);
    });

    it('waives the configured shipping fee with a free-delivery coupon', async () => {
      seedCoupon(db, { code: 'SHIPFREE', discountType: 'FREE_DELIVERY', discountValue: '0.00' });
      const order = await orderWith('SHIPFREE', customer, '80.00');
      // 80.00 < 150.00 would pay 20.00 shipping; the coupon waives it and products are not discounted.
      expect(order).toMatchObject({ deliveryFee: 0, discountAmount: 0, totalAmount: 80 });
      expect(order.coupon).toEqual({ code: 'SHIPFREE', discountAmount: 20 });
      expect(db.state.couponRedemptions[0]).toMatchObject({ discountAmount: '20.00' });
    });

    it('records a free-delivery coupon with no monetary effect when shipping is already free', async () => {
      seedCoupon(db, { code: 'SHIPFREE', discountType: 'FREE_DELIVERY', discountValue: '0.00' });
      const order = await orderWith('SHIPFREE', customer, '150.00');
      expect(order).toMatchObject({ deliveryFee: 0, discountAmount: 0, totalAmount: 150 });
      expect(order.coupon).toEqual({ code: 'SHIPFREE', discountAmount: 0 });
      expect(db.state.couponRedemptions[0]).toMatchObject({ discountAmount: '0.00' });
    });

    describe('With loyalty points', () => {
      it('applies the coupon first, then caps points at what is left to pay', async () => {
        db.state.loyaltyAccounts.push({ userId: customer.id, balance: 5_000 });
        seedCoupon(db, { code: 'FLAT50', discountType: 'FIXED_AMOUNT', discountValue: '50.00' });
        cartOf(customer.id, '200.00');
        await apply('FLAT50').expect(200);

        const quote = await preview({ loyaltyPoints: 300 });
        expect(quote.body.data).toMatchObject({
          subtotalAmount: 200,
          discountAmount: 50,
          loyaltyDiscountAmount: 30,
          totalAmount: 120,
          loyalty: expect.objectContaining({ maxRedeemablePoints: 1_500, pointsToEarn: 30 }),
        });

        const tooMany = await preview({ loyaltyPoints: 1_501 });
        expect(tooMany.status).toBe(409);
        expect(tooMany.body.error.details.reason).toBe('LOYALTY_POINTS_UNAVAILABLE');

        const res = await placeOrder({ loyaltyPoints: 300 });
        expect(res.body.data).toMatchObject({ discountAmount: 50, loyaltyDiscountAmount: 30, totalAmount: 120 });
        expect(db.state.loyaltyAccounts[0]!.balance).toBe(4_700);
      });

      it('never produces a negative total when the coupon covers everything', async () => {
        db.state.loyaltyAccounts.push({ userId: customer.id, balance: 1_000 });
        seedCoupon(db, { code: 'ALL', discountType: 'FIXED_AMOUNT', discountValue: '999.00' });
        cartOf(customer.id, '60.00');
        await apply('ALL').expect(200);

        const quote = await preview();
        // The coupon discounts products only; the 20.00 shipping fee (60.00 < 150.00) is still due.
        expect(quote.body.data).toMatchObject({ discountAmount: 60, deliveryFee: 20, totalAmount: 20 });
        // Points may pay what is left (the shipping fee) and never more.
        expect(quote.body.data.loyalty.maxRedeemablePoints).toBe(200);
        expect((await preview({ loyaltyPoints: 200 })).body.data).toMatchObject({ loyaltyDiscountAmount: 20, totalAmount: 0 });
        expect((await preview({ loyaltyPoints: 201 })).status).toBe(409);
      });

      it('rolls back the coupon when the loyalty debit fails inside the order', async () => {
        db.state.loyaltyAccounts.push({ userId: customer.id, balance: 500 });
        const coupon = seedCoupon(db, { code: 'SAVE10' });
        cartOf(customer.id, '100.00');
        await apply('SAVE10').expect(200);
        db.loyaltyAccount.updateMany.mockResolvedValueOnce({ count: 0 });

        const res = await placeOrder({ loyaltyPoints: 100 });
        expect(res.status).toBe(409);
        expect(res.body.error.details.reason).toBe('INSUFFICIENT_LOYALTY_POINTS');
        expect(couponRow(coupon.id).timesUsed).toBe(0);
        expect(db.state.couponRedemptions).toHaveLength(0);
        expect(cartRow(customer.id).couponId).toBe(coupon.id);
      });
    });
  });

  // ===========================================================================
  // Redemption concurrency (service level, one conditional update per call)
  // ===========================================================================
  describe('Redemption concurrency', () => {
    let coupons: CouponsService;

    beforeEach(() => {
      coupons = new CouponsService(new CouponsRepository(db as unknown as PrismaClient));
    });

    const redeemInput = (coupon: Row, userId: string, orderId = generateUuidV7()) => {
      cartOf(userId, '100.00');
      const cart = cartRow(userId);
      cart.couponId = coupon.id;
      return {
        quote: {
          couponId: coupon.id,
          code: coupon.code,
          discountType: coupon.discountType,
          discountCents: 1_000,
          deliveryDiscountCents: 0,
        },
        cartId: cart.id,
        userId,
        orderId,
        subtotalCents: 10_000,
        deliveryFeeCents: 0,
      };
    };

    it('lets only one of many simultaneous customers take the last use', async () => {
      const coupon = seedCoupon(db, { code: 'LAST', usageLimitTotal: 1 });
      const buyers = [customer, otherCustomer, seedUser(db, 'CUSTOMER'), seedUser(db, 'CUSTOMER')];
      const inputs = buyers.map((buyer) => redeemInput(coupon, buyer.id));

      const results = await Promise.allSettled(inputs.map((input) => coupons.redeemForOrder(input, db as never)));

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      rejected.forEach((r) => expect(r.reason.details.reason).toBe('COUPON_USAGE_LIMIT_REACHED'));
      expect(couponRow(coupon.id).timesUsed).toBe(1);
      expect(db.state.couponRedemptions).toHaveLength(1);
    });

    it('enforces the per-customer limit after the use is counted', async () => {
      const coupon = seedCoupon(db, { code: 'PERUSER', usageLimitPerUser: 1 });
      await coupons.redeemForOrder(redeemInput(coupon, customer.id), db as never);

      await expect(coupons.redeemForOrder(redeemInput(coupon, customer.id), db as never)).rejects.toMatchObject({
        details: { reason: 'COUPON_PER_USER_LIMIT_REACHED' },
      });
      expect(db.state.couponRedemptions).toHaveLength(1);
    });

    it('refuses a second redemption for the same order (retry or replay)', async () => {
      const coupon = seedCoupon(db, { code: 'REPLAY' });
      const orderId = generateUuidV7();
      await coupons.redeemForOrder(redeemInput(coupon, customer.id, orderId), db as never);

      await expect(
        coupons.redeemForOrder(redeemInput(coupon, customer.id, orderId), db as never),
      ).rejects.toMatchObject({ details: { reason: 'COUPON_ALREADY_REDEEMED' } });
      expect(db.state.couponRedemptions).toHaveLength(1);
    });

    it('refuses when the cart no longer carries the coupon', async () => {
      const coupon = seedCoupon(db, { code: 'DETACHED' });
      const input = redeemInput(coupon, customer.id);
      cartRow(customer.id).couponId = null;

      await expect(coupons.redeemForOrder(input, db as never)).rejects.toMatchObject({
        details: { reason: 'COUPON_CHANGED' },
      });
      expect(couponRow(coupon.id).timesUsed).toBe(0);
    });
  });
});
