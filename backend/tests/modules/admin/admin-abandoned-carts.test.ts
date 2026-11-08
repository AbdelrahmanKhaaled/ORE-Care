import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateAccessToken } from '@/common/utils/jwt.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { OrderStatus } from '@/generated/prisma/enums.js';
import type { AdminCartsRepository } from '@/modules/admin/carts/carts.repository.js';
import { ABANDONED_CART_THRESHOLD_MS, AdminCartsService } from '@/modules/admin/carts/carts.service.js';
import { createCartModule } from '@/modules/cart/cart.module.js';
import type { CouponsService } from '@/modules/coupons/coupons.service.js';

import {
  createInMemoryOrdersPrisma,
  type MockPrisma,
  type Row,
  seedAddress,
  seedCoupon,
  seedUser,
  seedVariant,
} from '../orders/orders.test-helpers.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

describe('Admin – abandoned carts', () => {
  let app: Express;
  let db: MockPrisma;
  let t0: Date;
  let customer: { id: string };
  let otherCustomer: { id: string };
  let admin: { id: string };
  let superAdmin: { id: string };
  let serum: string;
  let cleanser: string;

  const at = (offsetMs: number) => new Date(t0.getTime() + offsetMs);
  const moveClockTo = (offsetMs: number) => vi.setSystemTime(at(offsetMs));

  /** Access tokens last 15 minutes, so each request gets one minted at the (fake) current time. */
  const auth = (userId: string) => {
    const user = db.state.users.find((u) => u.id === userId) as Row;
    const token = generateAccessToken({ userId, phoneE164: user.phoneE164, email: user.email, role: user.role });
    return { Authorization: `Bearer ${token}` };
  };

  const addItem = (userId: string, variantId: string, quantity = 1) =>
    request(app).post('/api/cart/items').set(auth(userId)).send({ variantId, quantity });
  const cartRow = (userId: string) => db.state.carts.find((c) => c.userId === userId) as Row;
  const list = (query = '', userId = admin.id) => request(app).get(`/api/admin/carts/abandoned${query}`).set(auth(userId));
  const detail = (cartId: string, userId = admin.id) =>
    request(app).get(`/api/admin/carts/abandoned/${cartId}`).set(auth(userId));
  const listedIds = async (query = '') => ((await list(query)).body.data.items as Array<{ cartId: string }>).map((c) => c.cartId);
  const placeOrder = (userId: string) =>
    request(app).post('/api/orders').set(auth(userId)).send({ addressId: seedAddress(db, userId) });

  beforeEach(() => {
    t0 = new Date(Math.floor(Date.now() / 1000) * 1000);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(t0);

    db = createInMemoryOrdersPrisma();
    app = createApp({ config: env, appInfo, prisma: db as unknown as PrismaClient });
    customer = seedUser(db, 'CUSTOMER', 'Sarah Nour');
    otherCustomer = seedUser(db, 'CUSTOMER', 'Ahmed Ali');
    admin = seedUser(db, 'ADMIN', 'Ops Admin');
    superAdmin = seedUser(db, 'SUPER_ADMIN', 'Owner');
    db.grants.push({ userId: admin.id, code: 'CARTS_VIEW' });
    (db.state.users.find((u) => u.id === customer.id) as Row).email = 'sarah.nour@example.com';
    serum = seedVariant(db, { price: '250.50', stock: 10, name: 'Hydrating Serum' });
    cleanser = seedVariant(db, { price: '99.99', stock: 5, name: 'Gentle Cleanser' });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // ===========================================================================
  // Timer: reorder and coupons
  // ===========================================================================
  describe('last product addition', () => {
    const deliveredOrderOf = async (userId: string, variantId: string, quantity: number) => {
      await addItem(userId, variantId, quantity).expect(200);
      const order = await placeOrder(userId);
      expect(order.status).toBe(201);
      (db.state.orders.find((o) => o.id === order.body.data.id) as Row).status = OrderStatus.DELIVERED;
      return order.body.data.id as string;
    };
    const reorder = (orderId: string, userId = customer.id) =>
      request(app).post(`/api/orders/${orderId}/reorder`).set(auth(userId));

    it('moves when a reorder adds products back to the cart', async () => {
      const orderId = await deliveredOrderOf(customer.id, serum, 2);
      expect(cartRow(customer.id).lastActivityAt).toEqual(t0);

      moveClockTo(10 * MINUTE);
      const res = await reorder(orderId);

      expect(res.status).toBe(200);
      expect(cartRow(customer.id).lastActivityAt).toEqual(at(10 * MINUTE));
    });

    it('stays when a reorder cannot add anything', async () => {
      const orderId = await deliveredOrderOf(customer.id, serum, 2);
      moveClockTo(MINUTE);
      await addItem(customer.id, serum, 10).expect(200);

      moveClockTo(2 * MINUTE);
      const atStockLimit = await reorder(orderId);
      (db.state.variants.find((v) => v.id === serum) as Row).isActive = false;
      const unavailable = await reorder(orderId);

      expect(atStockLimit.status).toBe(409);
      expect(unavailable.status).toBe(409);
      expect(db.state.cartItems.find((i) => i.variantId === serum)?.quantity).toBe(10);
      expect(cartRow(customer.id).lastActivityAt).toEqual(at(MINUTE));
    });

    it('stays when a coupon is applied or removed', async () => {
      const coupon = seedCoupon(db);
      await addItem(customer.id, serum, 1).expect(200);

      moveClockTo(5 * MINUTE);
      await request(app).post('/api/cart/coupon').set(auth(customer.id)).send({ code: coupon.code }).expect(200);
      expect(cartRow(customer.id).couponId).toBe(coupon.id);
      await request(app).delete('/api/cart/coupon').set(auth(customer.id)).expect(200);

      expect(cartRow(customer.id).lastActivityAt).toEqual(t0);
    });
  });

  // ===========================================================================
  // Eligibility and the one-hour boundary
  // ===========================================================================
  describe('eligibility', () => {
    it('becomes abandoned exactly one hour after the last product addition', async () => {
      await addItem(customer.id, serum, 1).expect(200);
      const cartId = cartRow(customer.id).id as string;

      moveClockTo(HOUR - SECOND);
      expect(await listedIds()).toEqual([]);
      expect((await detail(cartId)).status).toBe(404);

      moveClockTo(HOUR);
      expect(await listedIds()).toEqual([cartId]);
      expect((await detail(cartId)).status).toBe(200);

      moveClockTo(5 * HOUR);
      expect(await listedIds()).toEqual([cartId]);
    });

    it('restarts the hour when more products are added, but not for quantity edits or removals', async () => {
      await addItem(customer.id, serum, 1).expect(200);
      await addItem(customer.id, cleanser, 1).expect(200);
      const lines = db.state.cartItems.map((i) => i.id as string);

      moveClockTo(30 * MINUTE);
      await addItem(customer.id, serum, 1).expect(200);

      moveClockTo(50 * MINUTE);
      await request(app).patch(`/api/cart/items/${lines[0]}`).set(auth(customer.id)).send({ quantity: 4 }).expect(200);
      await request(app).delete(`/api/cart/items/${lines[1]}`).set(auth(customer.id)).expect(200);

      moveClockTo(30 * MINUTE + HOUR - SECOND);
      expect(await listedIds()).toEqual([]);
      moveClockTo(30 * MINUTE + HOUR);
      expect(await listedIds()).toEqual([cartRow(customer.id).id]);
    });

    it('never lists an empty cart, whether cleared, emptied line by line or ordered', async () => {
      await addItem(customer.id, serum, 1).expect(200);
      await request(app).delete('/api/cart/clear').set(auth(customer.id)).expect(200);

      await addItem(otherCustomer.id, cleanser, 1).expect(200);
      const line = db.state.cartItems.find((i) => i.cartId === cartRow(otherCustomer.id).id) as Row;
      await request(app).patch(`/api/cart/items/${line.id}`).set(auth(otherCustomer.id)).send({ quantity: 0 }).expect(200);

      moveClockTo(3 * HOUR);
      expect(cartRow(customer.id).lastActivityAt).toEqual(t0);
      expect(await listedIds()).toEqual([]);
      expect((await detail(cartRow(customer.id).id)).status).toBe(404);
    });

    it('drops a cart once it is checked out, before or after the hour', async () => {
      await addItem(customer.id, serum, 1).expect(200);
      moveClockTo(30 * MINUTE);
      expect((await placeOrder(customer.id)).status).toBe(201);

      await addItem(otherCustomer.id, cleanser, 1).expect(200);
      moveClockTo(30 * MINUTE + 2 * HOUR);
      expect(await listedIds()).toEqual([cartRow(otherCustomer.id).id]);

      expect((await placeOrder(otherCustomer.id)).status).toBe(201);
      expect(db.state.cartItems).toHaveLength(0);
      expect(await listedIds()).toEqual([]);
    });

    it('only lists carts of non-deleted customers', async () => {
      const staff = seedUser(db, 'ADMIN', 'Staff Shopper');
      const deleted = seedUser(db, 'CUSTOMER', 'Gone Customer');
      for (const user of [customer, staff, deleted]) await addItem(user.id, serum, 1).expect(200);
      (db.state.users.find((u) => u.id === deleted.id) as Row).deletedAt = at(MINUTE);

      moveClockTo(2 * HOUR);
      expect(await listedIds()).toEqual([cartRow(customer.id).id]);
      expect((await detail(cartRow(staff.id).id)).status).toBe(404);
      expect((await detail(cartRow(deleted.id).id)).status).toBe(404);
    });
  });

  // ===========================================================================
  // List
  // ===========================================================================
  describe('GET /api/admin/carts/abandoned', () => {
    it('returns the customer, counts, value at today\'s prices and the abandonment times', async () => {
      const onSale = seedVariant(db, { price: '80.00', compareAtPrice: '100.00', stock: 10, name: 'Night Cream' });
      // An expired discount: today's price falls back to the regular price (100), as the cart and checkout charge.
      Object.assign(db.state.variants.find((v) => v.id === onSale) as Row, {
        discountType: 'PERCENTAGE',
        discountValue: '20.00',
        discountStartDate: at(-10 * HOUR),
        discountEndDate: at(-HOUR),
      });
      await addItem(customer.id, serum, 2).expect(200);
      await addItem(customer.id, cleanser, 3).expect(200);
      moveClockTo(MINUTE);
      await addItem(customer.id, onSale, 1).expect(200);
      (db.state.variants.find((v) => v.id === cleanser) as Row).isActive = false;

      moveClockTo(MINUTE + HOUR);
      const res = await list();
      const cartPage = await request(app).get('/api/cart').set(auth(customer.id));

      expect(res.status).toBe(200);
      expect(res.body.data.pagination).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
      expect(res.body.data.items).toEqual([
        {
          cartId: cartRow(customer.id).id,
          customer: {
            id: customer.id,
            fullName: 'Sarah Nour',
            phone: (db.state.users.find((u) => u.id === customer.id) as Row).phoneE164,
            email: 'sarah.nour@example.com',
          },
          itemCount: 3,
          totalUnits: 6,
          // 2 × 250.50 + 3 × 99.99 (deactivated, still in the cart) + 1 × 100.00
          currentSubtotal: 900.97,
          unavailableItemCount: 1,
          currency: 'SAR',
          lastActivityAt: at(MINUTE).toISOString(),
          abandonedSince: at(MINUTE + HOUR).toISOString(),
        },
      ]);
      expect(res.body.data.items[0].currentSubtotal).toBe(cartPage.body.data.summary.totalPrice);
      expect(new Date(res.body.data.items[0].abandonedSince).getTime() - new Date(res.body.data.items[0].lastActivityAt).getTime()).toBe(
        ABANDONED_CART_THRESHOLD_MS,
      );
    });

    it('paginates, most recently abandoned first', async () => {
      const third = seedUser(db, 'CUSTOMER', 'Mona Adel');
      await addItem(customer.id, serum).expect(200);
      moveClockTo(MINUTE);
      await addItem(otherCustomer.id, serum).expect(200);
      moveClockTo(2 * MINUTE);
      await addItem(third.id, serum).expect(200);
      moveClockTo(3 * HOUR);

      const first = await list('?page=1&limit=2');
      const second = await list('?page=2&limit=2');

      expect(first.body.data.items.map((c: Row) => c.customer.id)).toEqual([third.id, otherCustomer.id]);
      expect(first.body.data.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
      expect(second.body.data.items.map((c: Row) => c.customer.id)).toEqual([customer.id]);
    });

    it('searches by customer name, phone or email', async () => {
      await addItem(customer.id, serum).expect(200);
      await addItem(otherCustomer.id, serum).expect(200);
      moveClockTo(2 * HOUR);
      const phone = (db.state.users.find((u) => u.id === otherCustomer.id) as Row).phoneE164 as string;
      const searchIds = async (term: string) =>
        ((await list(`?search=${encodeURIComponent(term)}`)).body.data.items as Row[]).map((c) => c.customer.id);

      expect(await searchIds('sarah')).toEqual([customer.id]);
      expect(await searchIds(phone.slice(-6))).toEqual([otherCustomer.id]);
      expect(await searchIds('nour@example')).toEqual([customer.id]);
      expect(await searchIds('nobody-like-this')).toEqual([]);
    });

    it.each([['?page=0'], ['?limit=101'], [`?search=${'x'.repeat(101)}`]])('rejects invalid query %s (422)', async (query) => {
      expect((await list(query)).status).toBe(422);
    });
  });

  // ===========================================================================
  // Detail
  // ===========================================================================
  describe('GET /api/admin/carts/abandoned/:id', () => {
    it('returns the lines at today\'s prices with availability, totals and the coupon', async () => {
      const coupon = seedCoupon(db);
      await addItem(customer.id, serum, 2).expect(200);
      await addItem(customer.id, cleanser, 1).expect(200);
      await request(app).post('/api/cart/coupon').set(auth(customer.id)).send({ code: coupon.code }).expect(200);
      (db.state.inventories.find((i) => i.variantId === cleanser) as Row).quantityOnHand = 0;
      const cartId = cartRow(customer.id).id as string;

      moveClockTo(HOUR);
      const res = await detail(cartId);

      expect(res.status).toBe(200);
      const data = res.body.data;
      expect(data).toMatchObject({
        cartId,
        customer: { id: customer.id, fullName: 'Sarah Nour', email: 'sarah.nour@example.com' },
        lastActivityAt: t0.toISOString(),
        abandonedSince: at(HOUR).toISOString(),
        currency: 'SAR',
        totals: {
          itemCount: 2,
          totalUnits: 3,
          currentSubtotal: 600.99,
          // 10% of 600.99, rounded down to the cent by the coupon calculator, as the customer's cart shows.
          couponDiscount: 60.09,
          total: 540.9,
          unavailableItemCount: 1,
        },
        coupon: { code: coupon.code, status: 'APPLIED', discountAmount: 60.09 },
      });
      expect(data.items).toEqual([
        {
          productId: expect.any(String),
          productName: 'Hydrating Serum',
          brand: { id: 'brand-1', name: 'ORÈ Labs' },
          variantId: serum,
          sku: expect.stringMatching(/^SKU-/),
          sizeValue: 30,
          sizeUnit: 'ML',
          image: expect.stringMatching(/^https:\/\/cdn\.example\.com\//),
          quantity: 2,
          unitPrice: 250.5,
          compareAtPrice: null,
          lineSubtotal: 501,
          availableQuantity: 10,
          isAvailable: true,
          unavailableReason: null,
        },
        expect.objectContaining({
          productName: 'Gentle Cleanser',
          variantId: cleanser,
          quantity: 1,
          unitPrice: 99.99,
          lineSubtotal: 99.99,
          availableQuantity: 0,
          isAvailable: false,
          unavailableReason: 'OUT_OF_STOCK',
        }),
      ]);
      const cartPage = await request(app).get('/api/cart').set(auth(customer.id));
      expect(cartPage.body.data.summary).toMatchObject({ totalPrice: 600.99, couponDiscount: 60.09, total: 540.9 });
      expect(data.userId).toBeUndefined();
      expect(data.couponId).toBeUndefined();
      expect(data.items[0].id).toBeUndefined();
    });

    it('answers 404 for unknown carts and carts that are not abandoned now', async () => {
      await addItem(customer.id, serum).expect(200);
      moveClockTo(30 * MINUTE);

      const unknown = await detail(generateUuidV7());
      const tooRecent = await detail(cartRow(customer.id).id);

      expect(unknown.status).toBe(404);
      expect(unknown.body).toMatchObject({ success: false, code: 'NOT_FOUND', message: 'Abandoned cart not found' });
      expect(tooRecent.status).toBe(404);
      expect((await detail('not-a-uuid')).status).toBe(422);
    });
  });

  // ===========================================================================
  // Access control
  // ===========================================================================
  describe('access control', () => {
    let cartId: string;

    beforeEach(async () => {
      await addItem(customer.id, serum).expect(200);
      cartId = cartRow(customer.id).id as string;
      moveClockTo(2 * HOUR);
    });

    it('lets SUPER_ADMIN and ADMINs with CARTS_VIEW read abandoned carts', async () => {
      expect((await list('', superAdmin.id)).status).toBe(200);
      expect((await detail(cartId, superAdmin.id)).status).toBe(200);
      expect((await list()).status).toBe(200);
    });

    it('refuses ADMINs without CARTS_VIEW, even with order or user permissions', async () => {
      const ordersAdmin = seedUser(db, 'ADMIN', 'Orders Admin');
      db.grants.push({ userId: ordersAdmin.id, code: 'ORDERS_VIEW' }, { userId: ordersAdmin.id, code: 'USERS_VIEW' });

      for (const res of [await list('', ordersAdmin.id), await detail(cartId, ordersAdmin.id)]) {
        expect(res.status).toBe(403);
        expect(res.body.data).toBeUndefined();
      }
    });

    it('refuses customers, including the cart owner, and anonymous requests', async () => {
      expect((await list('', customer.id)).status).toBe(403);
      expect((await detail(cartId, customer.id)).status).toBe(403);
      expect((await request(app).get('/api/admin/carts/abandoned')).status).toBe(401);
      expect((await request(app).get(`/api/admin/carts/abandoned/${cartId}`)).status).toBe(401);
    });
  });

  // ===========================================================================
  // Injected clocks
  // ===========================================================================
  describe('injected clocks', () => {
    it('uses the service clock for the one-hour cutoff', async () => {
      const repository = {
        listAbandoned: vi.fn(async () => ({ items: [], total: 0 })),
        findAbandoned: vi.fn(async () => null),
      };
      const service = new AdminCartsService(
        repository as unknown as AdminCartsRepository,
        {} as CouponsService,
        () => new Date('2026-10-18T12:00:00.000Z'),
      );

      await service.listAbandoned({ page: 2, limit: 5, search: 'nour' });
      await expect(service.getAbandoned('cart-1')).rejects.toMatchObject({ statusCode: 404 });

      const cutoff = new Date('2026-10-18T11:00:00.000Z');
      expect(repository.listAbandoned).toHaveBeenCalledWith({ skip: 5, take: 5, search: 'nour', addedBefore: cutoff });
      expect(repository.findAbandoned).toHaveBeenCalledWith('cart-1', cutoff);
    });

    it('stamps additions with the cart module clock', async () => {
      const fixed = new Date('2030-01-01T08:30:00.000Z');
      const cart = createCartModule({ database: db as unknown as PrismaClient, now: () => fixed });

      await cart.service.addItem(customer.id, { variantId: serum, quantity: 1 });

      expect(cartRow(customer.id).lastActivityAt).toEqual(fixed);
    });
  });

  // ===========================================================================
  // Atomicity
  // ===========================================================================
  describe('atomic product additions', () => {
    it('keeps the line and the timestamp together when a concurrent request already added the variant', async () => {
      await addItem(customer.id, cleanser, 1).expect(200);
      const cart = cartRow(customer.id);
      // Another request inserts the same variant between this request's lookup and its write.
      const lookup = db.cartItem.findUnique.getMockImplementation()!;
      db.cartItem.findUnique.mockImplementationOnce(async (args: Row) => {
        const found = await lookup(args);
        db.state.cartItems.push({ id: generateUuidV7(), cartId: cart.id, variantId: serum, quantity: 1, createdAt: new Date() });
        return found;
      });

      moveClockTo(MINUTE);
      const res = await addItem(customer.id, serum, 2);

      expect(res.status).toBe(409);
      expect(db.state.cartItems.filter((i) => i.variantId === serum)).toEqual([expect.objectContaining({ quantity: 1 })]);
      expect(cart.lastActivityAt).toEqual(t0);
    });
  });
});
