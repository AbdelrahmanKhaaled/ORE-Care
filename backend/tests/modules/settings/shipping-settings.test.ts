import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '@/app.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { calculateShipping } from '@/modules/settings/shipping-pricing.js';
import { DEFAULT_SHIPPING_SETTINGS, SHIPPING_SETTINGS_KEY } from '@/modules/settings/shipping-settings.types.js';

import {
  addToCart,
  createInMemoryOrdersPrisma,
  type MockPrisma,
  seedAddress,
  seedCoupon,
  seedProduct,
  seedUser,
} from '../orders/orders.test-helpers.js';

const SETTINGS_URL = '/api/admin/settings/shipping';

describe('Shipping settings (fee + free-shipping threshold, all regions)', () => {
  let db: MockPrisma;
  let app: Express;
  let customer: { id: string; token: string };
  let superAdmin: { id: string; token: string };
  let addressId: string;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const buildApp = () =>
    createApp({ config: env, appInfo, prisma: db as unknown as PrismaClient, orderIntegration: { async confirm() {}, async ensureShipment() {} } });
  const getSettings = (token = superAdmin.token) => request(app).get(SETTINGS_URL).set(auth(token));
  const patchSettings = (body: unknown, token = superAdmin.token) => request(app).patch(SETTINGS_URL).set(auth(token)).send(body as object);
  /** Replaces the customer's cart with one line worth `amount` SAR (the products subtotal). */
  const cartWorth = (amount: string) => {
    db.state.cartItems.splice(0, db.state.cartItems.length);
    addToCart(db, customer.id, seedProduct(db, { price: amount, stock: 50 }), 1);
  };
  const preview = (body: Record<string, unknown> = { addressId }) =>
    request(app).post('/api/orders/preview').set(auth(customer.token)).send(body);
  const place = (body: Record<string, unknown> = { addressId }) => request(app).post('/api/orders').set(auth(customer.token)).send(body);

  beforeEach(() => {
    db = createInMemoryOrdersPrisma();
    app = buildApp();
    customer = seedUser(db, 'CUSTOMER', 'Sarah Nour');
    superAdmin = seedUser(db, 'SUPER_ADMIN', 'Store Owner');
    addressId = seedAddress(db, customer.id);
  });

  describe('pure shipping rule', () => {
    const policy = { shippingFeeCents: 2_000, freeShippingThresholdCents: 15_000 };
    it.each([
      [10_000, 2_000, 'BELOW_FREE_SHIPPING_THRESHOLD', 5_000],
      [14_999, 2_000, 'BELOW_FREE_SHIPPING_THRESHOLD', 1],
      [15_000, 0, 'FREE_SHIPPING_THRESHOLD_REACHED', 0],
      [15_100, 0, 'FREE_SHIPPING_THRESHOLD_REACHED', 0],
      [50_000, 0, 'FREE_SHIPPING_THRESHOLD_REACHED', 0],
    ])('qualifying %i cents -> fee %i cents', (qualifyingAmountCents, feeCents, rule, remaining) => {
      expect(calculateShipping({ fulfillmentType: 'DELIVERY', qualifyingAmountCents }, policy)).toEqual({
        feeCents, rule, remainingForFreeShippingCents: remaining, shippingFeeCents: 2_000, freeShippingThresholdCents: 15_000,
      });
    });

    it('never charges shipping for pickup', () => {
      expect(calculateShipping({ fulfillmentType: 'PICKUP', qualifyingAmountCents: 100 }, policy)).toMatchObject({ feeCents: 0, rule: 'PICKUP' });
    });

    it('uses only the policy it is given (no built-in amounts)', () => {
      const custom = { shippingFeeCents: 2_500, freeShippingThresholdCents: 20_000 };
      expect(calculateShipping({ fulfillmentType: 'DELIVERY', qualifyingAmountCents: 19_900 }, custom).feeCents).toBe(2_500);
      expect(calculateShipping({ fulfillmentType: 'DELIVERY', qualifyingAmountCents: 20_000 }, custom).feeCents).toBe(0);
    });
  });

  // 1. Default settings
  describe('defaults', () => {
    it('serves 20.00 SAR shipping / 150.00 SAR threshold before anything was saved', async () => {
      const res = await getSettings();
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        shippingFee: 20, freeShippingThreshold: 150, currency: 'SAR', scope: 'ALL_REGIONS',
        isConfigured: false, updatedAt: null, updatedBy: null,
      });
    });

    it('serves the row the migration inserts, which holds the same defaults', async () => {
      const sql = readFileSync(
        fileURLToPath(new URL('../../../prisma/migrations/20261216120000_shipping_settings/migration.sql', import.meta.url)),
        'utf8',
      );
      const match = /JSON_OBJECT\('shippingFee', ([\d.]+), 'freeShippingThreshold', ([\d.]+)\)/.exec(sql);
      expect(match).not.toBeNull();
      expect({ shippingFee: Number(match![1]), freeShippingThreshold: Number(match![2]) }).toEqual(DEFAULT_SHIPPING_SETTINGS);
      expect(sql).toContain(`'${SHIPPING_SETTINGS_KEY}'`);

      db.state.appSettings.push({
        key: SHIPPING_SETTINGS_KEY, value: { shippingFee: Number(match![1]), freeShippingThreshold: Number(match![2]) },
        updatedBy: null, updatedAt: new Date(),
      });
      const res = await getSettings();
      expect(res.body.data).toMatchObject({ shippingFee: 20, freeShippingThreshold: 150, isConfigured: true });
    });
  });

  // 2-4, 9. Below / at / above the threshold through the real checkout preview and order creation
  describe('checkout preview and order creation with the default settings', () => {
    it.each([
      ['100.00', 20, 120, 50],
      ['149.99', 20, 169.99, 0.01],
      ['150.00', 0, 150, 0],
      ['151.00', 0, 151, 0],
      ['500.00', 0, 500, 0],
    ])('products %s SAR -> shipping %d SAR', async (amount, fee, total, remaining) => {
      cartWorth(amount);

      const quote = await preview();
      expect(quote.status).toBe(200);
      expect(quote.body.data).toMatchObject({
        subtotalAmount: Number(amount), deliveryFee: fee, totalAmount: total,
        shipping: {
          fee, chargedFee: fee, freeShippingThreshold: 150, qualifyingAmount: Number(amount),
          remainingForFreeShipping: remaining, freeShippingApplied: fee === 0,
        },
      });

      const placed = await place();
      expect(placed.status).toBe(201);
      expect(placed.body.data).toMatchObject({ subtotalAmount: Number(amount), deliveryFee: fee, totalAmount: total });
      expect(db.state.orders[0]).toMatchObject({ deliveryFee: fee.toFixed(2), totalAmount: total.toFixed(2) });
      expect(Number(db.state.payments[0]!.amount)).toBe(total);
    });

    it('compares the threshold with the products subtotal before the coupon discount', async () => {
      // 160.00 of products with a 20 SAR coupon: the customer pays 140.00 for products, yet shipping stays free.
      const coupon = seedCoupon(db, { code: 'FLAT20', discountType: 'FIXED_AMOUNT', discountValue: '20.00' });
      cartWorth('160.00');
      db.state.carts[0]!.couponId = coupon.id;
      const quote = await preview();
      expect(quote.body.data).toMatchObject({ subtotalAmount: 160, discountAmount: 20, deliveryFee: 0, totalAmount: 140 });
    });

    it('never charges shipping for pickup orders', async () => {
      cartWorth('100.00');
      const quote = await preview({ fulfillmentType: 'PICKUP' });
      expect(quote.body.data).toMatchObject({ deliveryFee: 0, totalAmount: 100, shipping: { fee: 0, rule: 'PICKUP' } });
    });
  });

  // 10. Client-supplied amounts are ignored
  it('ignores shipping and total amounts sent by the client in preview and order creation', async () => {
    cartWorth('100.00');
    const forged = { addressId, shippingFee: 0, deliveryFee: 0, shipping: 0, totalAmount: 1, freeShipping: true };

    const quote = await preview(forged);
    expect(quote.status).toBe(200);
    expect(quote.body.data).toMatchObject({ deliveryFee: 20, totalAmount: 120 });

    const placed = await place(forged);
    expect(placed.status).toBe(201);
    expect(placed.body.data).toMatchObject({ deliveryFee: 20, totalAmount: 120 });
    expect(db.state.orders[0]).toMatchObject({ deliveryFee: '20.00', totalAmount: '120.00' });
  });

  // 5. Admin update, effective immediately
  describe('admin update', () => {
    it('changes 20/150 to 25/200: 199.00 pays 25.00, 200.00 ships free, and the change is audited', async () => {
      const updated = await patchSettings({ shippingFee: 25, freeShippingThreshold: 200 });
      expect(updated.status).toBe(200);
      expect(updated.body.data).toMatchObject({
        shippingFee: 25, freeShippingThreshold: 200, currency: 'SAR', scope: 'ALL_REGIONS', isConfigured: true,
        updatedBy: { id: superAdmin.id, fullName: 'Store Owner' },
      });
      expect((await getSettings()).body.data).toMatchObject({ shippingFee: 25, freeShippingThreshold: 200 });
      expect(db.state.appSettings).toEqual([
        expect.objectContaining({ key: SHIPPING_SETTINGS_KEY, value: { shippingFee: 25, freeShippingThreshold: 200 }, updatedBy: superAdmin.id }),
      ]);

      cartWorth('199.00');
      expect((await preview()).body.data).toMatchObject({ deliveryFee: 25, totalAmount: 224, shipping: { remainingForFreeShipping: 1 } });
      expect((await place()).body.data).toMatchObject({ deliveryFee: 25, totalAmount: 224 });

      cartWorth('200.00');
      expect((await preview()).body.data).toMatchObject({ deliveryFee: 0, totalAmount: 200 });
      expect((await place()).body.data).toMatchObject({ deliveryFee: 0, totalAmount: 200 });

      expect(db.auditLogs).toEqual([
        expect.objectContaining({
          action: 'SHIPPING_SETTINGS_UPDATED', module: 'SETTINGS', entityType: 'AppSetting', entityId: SHIPPING_SETTINGS_KEY,
          admin: { connect: { id: superAdmin.id } },
          oldValue: { shippingFee: 20, freeShippingThreshold: 150, currency: 'SAR' },
          newValue: { shippingFee: 25, freeShippingThreshold: 200, currency: 'SAR' },
        }),
      ]);
    });

    it('applies to another running instance at once (no cache, no restart)', async () => {
      const otherWorker = buildApp();
      cartWorth('100.00');
      expect((await request(otherWorker).post('/api/orders/preview').set(auth(customer.token)).send({ addressId })).body.data.deliveryFee).toBe(20);

      await patchSettings({ shippingFee: 12.5 }).expect(200);
      expect((await request(otherWorker).post('/api/orders/preview').set(auth(customer.token)).send({ addressId })).body.data.deliveryFee).toBe(12.5);
    });

    it('keeps the omitted field on a partial update and accepts zero values', async () => {
      await patchSettings({ shippingFee: 30 }).expect(200);
      expect((await getSettings()).body.data).toMatchObject({ shippingFee: 30, freeShippingThreshold: 150 });
      await patchSettings({ freeShippingThreshold: 99.95 }).expect(200);
      expect((await getSettings()).body.data).toMatchObject({ shippingFee: 30, freeShippingThreshold: 99.95 });

      // Threshold 0: every order ships free.
      await patchSettings({ freeShippingThreshold: 0 }).expect(200);
      cartWorth('10.00');
      expect((await preview()).body.data.deliveryFee).toBe(0);
      // Fee 0 with a threshold: still free.
      await patchSettings({ shippingFee: 0, freeShippingThreshold: 150 }).expect(200);
      expect((await preview()).body.data.deliveryFee).toBe(0);
    });

    it('refuses to price checkout from a corrupted stored value instead of guessing', async () => {
      db.state.appSettings.push({ key: SHIPPING_SETTINGS_KEY, value: { shippingFee: 'twenty' }, updatedBy: null, updatedAt: new Date() });
      cartWorth('100.00');
      const res = await preview();
      expect(res.status).toBe(503);
      expect(res.body.error.details).toMatchObject({ reason: 'SHIPPING_SETTINGS_INVALID' });
      expect((await place()).status).toBe(503);
      expect(db.state.orders).toHaveLength(0);
    });
  });

  // 8. Historical orders keep their shipping amount
  it('never changes an existing order when the settings change', async () => {
    cartWorth('100.00');
    const old = (await place()).body.data;
    expect(old).toMatchObject({ deliveryFee: 20, totalAmount: 120 });

    await patchSettings({ shippingFee: 25, freeShippingThreshold: 200 }).expect(200);

    const reread = await request(app).get(`/api/orders/${old.id}`).set(auth(customer.token));
    expect(reread.body.data).toMatchObject({ deliveryFee: 20, totalAmount: 120 });
    const asAdmin = await request(app).get(`/api/admin/orders/${old.id}`).set(auth(superAdmin.token));
    expect(asAdmin.status).toBe(200);
    expect(JSON.stringify(asAdmin.body.data)).toContain('"deliveryFee":20');
    expect(db.state.orders.find((order) => order.id === old.id)).toMatchObject({ deliveryFee: '20.00', totalAmount: '120.00' });
    expect(Number(db.state.payments.find((payment) => payment.orderId === old.id)!.amount)).toBe(120);

    cartWorth('100.00');
    expect((await place()).body.data).toMatchObject({ deliveryFee: 25, totalAmount: 125 });
  });

  // 6. Authorization
  describe('authorization', () => {
    it('hides the settings from customers and unauthenticated callers', async () => {
      expect((await getSettings(customer.token)).status).toBe(403);
      expect((await patchSettings({ shippingFee: 0 }, customer.token)).status).toBe(403);
      expect((await request(app).get(SETTINGS_URL)).status).toBe(401);
      expect((await request(app).patch(SETTINGS_URL).send({ shippingFee: 0 })).status).toBe(401);
      expect(db.state.appSettings).toHaveLength(0);
      expect(db.auditLogs).toHaveLength(0);
    });

    it('requires SETTINGS_VIEW to read and SETTINGS_UPDATE to change for ADMIN accounts', async () => {
      const admin = seedUser(db, 'ADMIN');
      expect((await getSettings(admin.token)).status).toBe(403);
      expect((await patchSettings({ shippingFee: 0 }, admin.token)).status).toBe(403);

      db.grants.push({ userId: admin.id, code: 'SETTINGS_VIEW' });
      expect((await getSettings(admin.token)).status).toBe(200);
      expect((await patchSettings({ shippingFee: 0 }, admin.token)).status).toBe(403);
      expect(db.state.appSettings).toHaveLength(0);

      db.grants.push({ userId: admin.id, code: 'SETTINGS_UPDATE' });
      expect((await patchSettings({ shippingFee: 22 }, admin.token)).status).toBe(200);
      expect((await getSettings(admin.token)).body.data.shippingFee).toBe(22);
    });

    it('lets an ADMIN holding only SETTINGS_UPDATE read the settings it edits', async () => {
      const admin = seedUser(db, 'ADMIN');
      db.grants.push({ userId: admin.id, code: 'SETTINGS_UPDATE' });
      expect((await getSettings(admin.token)).status).toBe(200);
    });

    it('rejects a missing permission before validating the body', async () => {
      const admin = seedUser(db, 'ADMIN');
      expect((await patchSettings({ shippingFee: -1 }, admin.token)).status).toBe(403);
    });
  });

  // 7. Validation
  describe('validation', () => {
    it.each([
      [{ shippingFee: -1 }],
      [{ freeShippingThreshold: -0.01 }],
      [{ shippingFee: 20.001 }],
      [{ freeShippingThreshold: 150.555 }],
      [{ shippingFee: '20' }],
      [{ freeShippingThreshold: '150' }],
      [{ shippingFee: null }],
      [{ shippingFee: true }],
      [{ shippingFee: [20] }],
      [{ shippingFee: { value: 20 } }],
      [{ shippingFee: 20, zone: 'RIYADH' }],
      [{ shippingFee: 20, currency: 'USD' }],
      [{}],
      [{ shippingFee: 1e12 }],
    ])('rejects %j with 422 and changes nothing', async (body) => {
      const res = await patchSettings(body);
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(db.state.appSettings).toHaveLength(0);
      expect(db.auditLogs).toHaveLength(0);
    });

    it('rejects a body that is not a JSON object', async () => {
      const res = await request(app).patch(SETTINGS_URL).set(auth(superAdmin.token)).set('Content-Type', 'application/json').send('20');
      expect([400, 422]).toContain(res.status);
      expect(db.state.appSettings).toHaveLength(0);
    });

    it('accepts whole numbers and up to two decimals', async () => {
      expect((await patchSettings({ shippingFee: 19.99, freeShippingThreshold: 149.5 })).body.data).toMatchObject({
        shippingFee: 19.99, freeShippingThreshold: 149.5,
      });
    });
  });
});
