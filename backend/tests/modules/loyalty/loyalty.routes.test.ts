import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { LoyaltyRepository } from '@/modules/loyalty/loyalty.repository.js';
import { LoyaltyService } from '@/modules/loyalty/loyalty.service.js';

import {
  addToCart,
  createInMemoryOrdersPrisma,
  type MockPrisma,
  type Row,
  seedAddress,
  seedUser,
  seedProduct,
  approveInErp,
} from '../orders/orders.test-helpers.js';

describe('Loyalty points', () => {
  let app: Express;
  let db: MockPrisma;
  let loyalty: LoyaltyService;
  let customer: { id: string; token: string };
  let otherCustomer: { id: string; token: string };
  let admin: { id: string; token: string };
  let addressId: string;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const balanceOf = (userId: string) => db.state.loyaltyAccounts.find((a) => a.userId === userId)?.balance ?? 0;
  const ledgerOf = (userId: string) => db.state.loyaltyTransactions.filter((t) => t.userId === userId);

  /** Starting balance for redemption scenarios (an earlier delivered order). */
  const seedBalance = (userId: string, points: number) => {
    db.state.loyaltyAccounts.push({ userId, balance: points });
  };

  const cartOf = (userId: string, price: string, quantity = 1, compareAtPrice: string | null = null) => {
    addToCart(db, userId, seedProduct(db, { price, compareAtPrice, stock: 50 }), quantity);
  };

  const preview = (body: Record<string, unknown>, token = customer.token) =>
    request(app).post('/api/orders/preview').set(auth(token)).send({ addressId, ...body });

  const placeOrder = (body: Record<string, unknown> = {}, token = customer.token) =>
    request(app).post('/api/orders').set(auth(token)).send({ addressId, ...body });

  const advance = (orderId: string, status: string) =>
    request(app).patch(`/api/orders/${orderId}/status`).set(auth(admin.token)).send({ status });

  const deliver = async (orderId: string) => {
    await request(app).patch(`/api/orders/${orderId}/confirm`).set(auth(admin.token)).expect(200);
    approveInErp(db, orderId);
    await advance(orderId, 'PREPARING').expect(200);
    await advance(orderId, 'OUT_FOR_DELIVERY').expect(200);
    const res = await advance(orderId, 'DELIVERED');
    expect(res.status).toBe(200);
    return res.body.data;
  };

  const orderFor = async (price: string, quantity = 1, compareAtPrice: string | null = null) => {
    cartOf(customer.id, price, quantity, compareAtPrice);
    const res = await placeOrder();
    expect(res.status).toBe(201);
    return res.body.data;
  };

  beforeEach(() => {
    db = createInMemoryOrdersPrisma();
    app = createApp({ config: env, appInfo, prisma: db as unknown as PrismaClient, orderIntegration: { async confirm() {}, async ensureShipment() {} } });
    loyalty = new LoyaltyService(new LoyaltyRepository(db as unknown as PrismaClient));
    customer = seedUser(db, 'CUSTOMER', 'Sarah Nour');
    otherCustomer = seedUser(db, 'CUSTOMER', 'Ahmed Ali');
    admin = seedUser(db, 'ADMIN', 'Ops Admin');
    db.grants.push({ userId: admin.id, code: 'ORDERS_VIEW' }, { userId: admin.id, code: 'ORDERS_UPDATE_STATUS' });
    addressId = seedAddress(db, customer.id);
  });

  // ===========================================================================
  // Earning
  // ===========================================================================
  describe('Earning', () => {
    it('awards 20 points for 100 SAR, only when the order is delivered', async () => {
      const order = await orderFor('100.00');
      expect(balanceOf(customer.id)).toBe(0);

      await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(admin.token)).expect(200);
      approveInErp(db, order.id);
      await advance(order.id, 'PREPARING').expect(200);
      await advance(order.id, 'OUT_FOR_DELIVERY').expect(200);
      expect(balanceOf(customer.id)).toBe(0);
      expect(ledgerOf(customer.id)).toHaveLength(0);

      const delivered = (await advance(order.id, 'DELIVERED').expect(200)).body.data;

      expect(balanceOf(customer.id)).toBe(20);
      expect(delivered.loyaltyPointsEarned).toBe(20);
      expect(ledgerOf(customer.id)).toEqual([
        expect.objectContaining({
          type: 'EARN',
          orderId: order.id,
          pointsDelta: 20,
          balanceAfter: 20,
          monetaryAmount: '100.00',
          idempotencyKey: `EARN:${order.id}`,
          createdBy: admin.id,
          description: `Order ${order.orderNumber} delivered`,
        }),
      ]);
    });

    it('awards 30 points for 150 SAR', async () => {
      const order = await orderFor('75.00', 2);
      await deliver(order.id);
      expect(balanceOf(customer.id)).toBe(30);
    });

    it('earns on the price after product discounts (500 − 100 = 400 SAR → 80 points)', async () => {
      const order = await orderFor('400.00', 1, '500.00');
      expect(order.subtotalAmount).toBe(400);
      await deliver(order.id);
      expect(balanceOf(customer.id)).toBe(80);
    });

    it('subtracts order-level discounts from the eligible amount', async () => {
      const order = await orderFor('500.00');
      (db.state.orders.find((o) => o.id === order.id) as Row).discountAmount = '100.00';
      await deliver(order.id);
      expect(balanceOf(customer.id)).toBe(80);
    });

    it('does not earn on the delivery fee', async () => {
      const order = await orderFor('100.00');
      Object.assign(db.state.orders.find((o) => o.id === order.id) as Row, { deliveryFee: '35.00', totalAmount: '135.00' });
      await deliver(order.id);
      expect(balanceOf(customer.id)).toBe(20);
    });

    it('truncates fractional points and records nothing when an order earns 0', async () => {
      const order = await orderFor('99.99');
      await deliver(order.id);
      expect(balanceOf(customer.id)).toBe(19);

      const small = await orderFor('4.99');
      const delivered = await deliver(small.id);
      expect(delivered.loyaltyPointsEarned).toBe(0);
      expect(ledgerOf(customer.id)).toHaveLength(1);
    });

    it('awards nothing for an order cancelled before delivery', async () => {
      const order = await orderFor('100.00');
      await request(app).delete(`/api/orders/${order.id}`).set(auth(customer.token)).expect(200);

      await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(admin.token)).expect(409);
      await advance(order.id, 'DELIVERED').expect(409);
      expect(balanceOf(customer.id)).toBe(0);
      expect(ledgerOf(customer.id)).toHaveLength(0);
    });

    it('does not award twice when DELIVERED is repeated', async () => {
      const order = await orderFor('100.00');
      await deliver(order.id);

      await advance(order.id, 'DELIVERED').expect(409);
      const source = db.state.orders.find((o) => o.id === order.id) as Row;
      await expect(loyalty.awardForDeliveredOrder(source as never, admin.id, db as never)).resolves.toBe(0);

      expect(balanceOf(customer.id)).toBe(20);
      expect(ledgerOf(customer.id).filter((t) => t.type === 'EARN')).toHaveLength(1);
    });

    it('rolls the award back with the delivery when a later write fails', async () => {
      const order = await orderFor('100.00');
      await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(admin.token)).expect(200);
      approveInErp(db, order.id);
      await advance(order.id, 'PREPARING').expect(200);
      await advance(order.id, 'OUT_FOR_DELIVERY').expect(200);

      vi.mocked(db.orderStatusHistory.create).mockRejectedValueOnce(new Error('history write failed'));
      await advance(order.id, 'DELIVERED').expect(500);

      expect(balanceOf(customer.id)).toBe(0);
      expect(ledgerOf(customer.id)).toHaveLength(0);
      expect(db.state.orders.find((o) => o.id === order.id)?.status).toBe('OUT_FOR_DELIVERY');
    });
  });

  // ===========================================================================
  // Redemption
  // ===========================================================================
  describe('Redemption', () => {
    it('quotes the balance, the redeemable maximum and the points to earn in the preview', async () => {
      seedBalance(customer.id, 1_250);
      cartOf(customer.id, '150.00');

      const res = await preview({}).expect(200);

      expect(res.body.data).toMatchObject({
        currency: 'SAR',
        subtotalAmount: 150,
        loyaltyDiscountAmount: 0,
        totalAmount: 150,
        loyalty: {
          availablePoints: 1_250,
          maxRedeemablePoints: 1_250,
          pointsApplied: 0,
          discountAmount: 0,
          pointValue: 0.1,
          pointsToEarn: 30,
        },
      });
    });

    it('applies 10 points = 1 SAR: 1000 points on 150 SAR leaves 50 SAR to pay', async () => {
      seedBalance(customer.id, 1_000);
      cartOf(customer.id, '150.00');

      const quoted = await preview({ loyaltyPoints: 1_000 }).expect(200);
      expect(quoted.body.data).toMatchObject({ loyaltyDiscountAmount: 100, totalAmount: 50 });
      expect(balanceOf(customer.id)).toBe(1_000);

      const res = await placeOrder({ loyaltyPoints: 1_000 }).expect(201);
      expect(res.body.data).toMatchObject({
        subtotalAmount: 150,
        loyaltyPointsRedeemed: 1_000,
        loyaltyDiscountAmount: 100,
        totalAmount: 50,
        payment: { method: 'CASH_ON_DELIVERY', amount: 50 },
      });
      expect(balanceOf(customer.id)).toBe(0);
      expect(ledgerOf(customer.id)).toEqual([
        expect.objectContaining({
          type: 'REDEEM',
          orderId: res.body.data.id,
          pointsDelta: -1_000,
          balanceAfter: 0,
          monetaryAmount: '100.00',
          idempotencyKey: `REDEEM:${res.body.data.id}`,
        }),
      ]);
    });

    it('lets the customer use all of their points on one order', async () => {
      seedBalance(customer.id, 37);
      cartOf(customer.id, '150.00');

      const res = await placeOrder({ loyaltyPoints: 37 }).expect(201);
      expect(res.body.data).toMatchObject({ loyaltyDiscountAmount: 3.7, totalAmount: 146.3 });
      expect(balanceOf(customer.id)).toBe(0);
    });

    it('never discounts more than the amount payable, so the total cannot go negative', async () => {
      seedBalance(customer.id, 2_000);
      cartOf(customer.id, '150.00');

      const tooMany = await placeOrder({ loyaltyPoints: 2_000 }).expect(409);
      expect(tooMany.body.error.details).toMatchObject({
        reason: 'LOYALTY_POINTS_UNAVAILABLE',
        availablePoints: 2_000,
        maxRedeemablePoints: 1_500,
        requestedPoints: 2_000,
      });

      const res = await placeOrder({ loyaltyPoints: 1_500 }).expect(201);
      expect(res.body.data).toMatchObject({ loyaltyDiscountAmount: 150, totalAmount: 0 });
      expect(balanceOf(customer.id)).toBe(500);
    });

    it('rejects spending more points than the balance without changing anything', async () => {
      seedBalance(customer.id, 100);
      cartOf(customer.id, '150.00');

      const res = await placeOrder({ loyaltyPoints: 101 }).expect(409);

      expect(res.body.error.details.reason).toBe('LOYALTY_POINTS_UNAVAILABLE');
      expect(balanceOf(customer.id)).toBe(100);
      expect(db.state.orders).toHaveLength(0);
      expect(db.state.cartItems).toHaveLength(1);
      expect(ledgerOf(customer.id)).toHaveLength(0);
    });

    it('rejects points for a customer with no loyalty account', async () => {
      cartOf(customer.id, '150.00');
      const res = await preview({ loyaltyPoints: 1 }).expect(409);
      expect(res.body.error.details).toMatchObject({ availablePoints: 0, maxRedeemablePoints: 0 });
    });

    it.each([[-1], [1.5], ['100'], [null]])('rejects loyaltyPoints=%j with 422', async (value) => {
      seedBalance(customer.id, 1_000);
      cartOf(customer.id, '150.00');
      await placeOrder({ loyaltyPoints: value }).expect(422);
      expect(balanceOf(customer.id)).toBe(1_000);
    });

    it('keeps an order without points unchanged', async () => {
      seedBalance(customer.id, 1_000);
      cartOf(customer.id, '150.00');

      const res = await placeOrder().expect(201);
      expect(res.body.data).toMatchObject({
        loyaltyPointsRedeemed: 0,
        loyaltyDiscountAmount: 0,
        totalAmount: 150,
        payment: { amount: 150 },
      });
      expect(balanceOf(customer.id)).toBe(1_000);
      expect(ledgerOf(customer.id)).toHaveLength(0);
    });

    it('cannot spend the same points on two orders', async () => {
      seedBalance(customer.id, 1_000);
      cartOf(customer.id, '150.00');
      await placeOrder({ loyaltyPoints: 600 }).expect(201);

      cartOf(customer.id, '150.00');
      const second = await placeOrder({ loyaltyPoints: 600 }).expect(409);

      expect(second.body.error.details.reason).toBe('LOYALTY_POINTS_UNAVAILABLE');
      expect(balanceOf(customer.id)).toBe(400);
      expect(db.state.orders).toHaveLength(1);
    });

    it('fails safely and rolls the order back when the balance was spent after the quote', async () => {
      seedBalance(customer.id, 100);
      cartOf(customer.id, '150.00');
      // The quote sees a stale balance; the conditional debit inside the order transaction must still refuse.
      vi.mocked(db.loyaltyAccount.findUnique).mockResolvedValueOnce({ balance: 1_000 });

      const res = await placeOrder({ loyaltyPoints: 1_000 }).expect(409);

      expect(res.body.error.details.reason).toBe('INSUFFICIENT_LOYALTY_POINTS');
      expect(balanceOf(customer.id)).toBe(100);
      expect(db.state.orders).toHaveLength(0);
      expect(db.state.payments).toHaveLength(0);
      expect(db.state.cartItems).toHaveLength(1);
      expect(ledgerOf(customer.id)).toHaveLength(0);
    });

    it('lets only one of several concurrent redemptions spend the balance', async () => {
      seedBalance(customer.id, 1_000);
      const orders = [generateUuidV7(), generateUuidV7(), generateUuidV7()];

      const results = await Promise.allSettled(
        orders.map((orderId) =>
          loyalty.redeemForOrder({ userId: customer.id, orderId, orderNumber: orderId, points: 800 }, db as never),
        ),
      );

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      expect(rejected).toHaveLength(2);
      rejected.forEach((r) => expect(r.reason.details.reason).toBe('INSUFFICIENT_LOYALTY_POINTS'));
      expect(balanceOf(customer.id)).toBe(200);
      expect(ledgerOf(customer.id)).toHaveLength(1);
    });

    it('refuses to record the same redemption twice for one order', async () => {
      seedBalance(customer.id, 1_000);
      const orderId = generateUuidV7();
      const redeem = () =>
        loyalty.redeemForOrder({ userId: customer.id, orderId, orderNumber: 'ORE-1', points: 100 }, db as never);

      await redeem();
      await expect(redeem()).rejects.toMatchObject({ code: 'P2002' });
      expect(ledgerOf(customer.id)).toHaveLength(1);
    });
  });

  // ===========================================================================
  // Reversal
  // ===========================================================================
  describe('Reversal', () => {
    it('returns redeemed points when the order is cancelled', async () => {
      seedBalance(customer.id, 1_000);
      cartOf(customer.id, '150.00');
      const order = (await placeOrder({ loyaltyPoints: 1_000 }).expect(201)).body.data;

      await request(app).delete(`/api/orders/${order.id}`).set(auth(customer.token)).expect(200);

      expect(balanceOf(customer.id)).toBe(1_000);
      const redeem = ledgerOf(customer.id).find((t) => t.type === 'REDEEM') as Row;
      expect(ledgerOf(customer.id).find((t) => t.type === 'REVERSAL')).toMatchObject({
        orderId: order.id,
        pointsDelta: 1_000,
        balanceAfter: 1_000,
        reversedTransactionId: redeem.id,
        idempotencyKey: `REVERSAL:${redeem.id}`,
        createdBy: customer.id,
      });
    });

    it('returns redeemed points when an admin cancels the order', async () => {
      seedBalance(customer.id, 500);
      cartOf(customer.id, '150.00');
      const order = (await placeOrder({ loyaltyPoints: 500 }).expect(201)).body.data;

      await request(app)
        .patch(`/api/admin/orders/${order.id}/status`)
        .set(auth(admin.token))
        .send({ status: 'CANCELLED', reasonCode: 'PRODUCT_UNAVAILABLE', note: 'Out of stock' })
        .expect(200);

      expect(balanceOf(customer.id)).toBe(500);
      expect(ledgerOf(customer.id).find((t) => t.type === 'REVERSAL')).toMatchObject({
        pointsDelta: 500,
        createdBy: admin.id,
      });
    });

    it('never reverses the same entry twice', async () => {
      seedBalance(customer.id, 1_000);
      cartOf(customer.id, '150.00');
      const order = (await placeOrder({ loyaltyPoints: 1_000 }).expect(201)).body.data;
      await request(app).delete(`/api/orders/${order.id}`).set(auth(customer.token)).expect(200);

      await loyalty.reverseOrder({ ...order, userId: customer.id }, admin.id, db as never);
      await request(app).delete(`/api/orders/${order.id}`).set(auth(customer.token)).expect(409);

      expect(balanceOf(customer.id)).toBe(1_000);
      expect(ledgerOf(customer.id).filter((t) => t.type === 'REVERSAL')).toHaveLength(1);
    });

    it('takes back earned points when a delivered order is invalidated, once', async () => {
      const order = await orderFor('100.00');
      await deliver(order.id);
      expect(balanceOf(customer.id)).toBe(20);

      const source = { id: order.id, userId: customer.id, orderNumber: order.orderNumber };
      await loyalty.reverseOrder(source, admin.id, db as never);
      await loyalty.reverseOrder(source, admin.id, db as never);

      expect(balanceOf(customer.id)).toBe(0);
      const reversals = ledgerOf(customer.id).filter((t) => t.type === 'REVERSAL');
      expect(reversals).toEqual([
        expect.objectContaining({ pointsDelta: -20, balanceAfter: 0, description: `Order ${order.orderNumber} reversal` }),
      ]);
    });

    it('refuses to reverse earned points that were already spent instead of going negative', async () => {
      const first = await orderFor('100.00');
      await deliver(first.id);
      cartOf(customer.id, '50.00');
      await placeOrder({ loyaltyPoints: 20 }).expect(201);

      const source = { id: first.id, userId: customer.id, orderNumber: first.orderNumber };
      await expect(loyalty.reverseOrder(source, admin.id, db as never)).rejects.toMatchObject({
        statusCode: 409,
        details: { reason: 'LOYALTY_REVERSAL_INSUFFICIENT_BALANCE', pointsToReverse: 20 },
      });
      expect(balanceOf(customer.id)).toBe(0);
      expect(ledgerOf(customer.id).filter((t) => t.type === 'REVERSAL')).toHaveLength(0);
    });
  });

  // ===========================================================================
  // Customer API
  // ===========================================================================
  describe('Customer API', () => {
    it('requires authentication', async () => {
      await request(app).get('/api/loyalty').expect(401);
      await request(app).get('/api/loyalty/transactions').expect(401);
    });

    it('returns a zero balance for a customer who has not earned yet', async () => {
      const res = await request(app).get('/api/loyalty').set(auth(customer.token)).expect(200);
      expect(res.body.data).toEqual({
        balance: 0,
        balanceValue: 0,
        currency: 'SAR',
        rates: { earnSpendAmount: 100, earnPoints: 20, pointValue: 0.1, pointsPerCurrencyUnit: 10 },
      });
    });

    it('shows only the signed-in customer’s balance and history', async () => {
      const order = await orderFor('100.00');
      await deliver(order.id);
      seedBalance(otherCustomer.id, 5_000);

      const own = await request(app).get('/api/loyalty').set(auth(customer.token)).expect(200);
      expect(own.body.data).toMatchObject({ balance: 20, balanceValue: 2 });

      const other = await request(app).get('/api/loyalty/transactions').set(auth(otherCustomer.token)).expect(200);
      expect(other.body.data.items).toEqual([]);
    });

    it('lists the history newest first with the related order', async () => {
      const order = await orderFor('100.00');
      await deliver(order.id);
      cartOf(customer.id, '50.00');
      const spent = (await placeOrder({ loyaltyPoints: 20 }).expect(201)).body.data;
      await request(app).delete(`/api/orders/${spent.id}`).set(auth(customer.token)).expect(200);

      const res = await request(app).get('/api/loyalty/transactions?limit=10').set(auth(customer.token)).expect(200);

      expect(res.body.data.pagination).toEqual({ page: 1, limit: 10, total: 3, totalPages: 1 });
      expect(res.body.data.items.map((t: Row) => [t.type, t.pointsDelta, t.balanceAfter, t.reversedType])).toEqual([
        ['REVERSAL', 20, 20, 'REDEEM'],
        ['REDEEM', -20, 0, null],
        ['EARN', 20, 20, null],
      ]);
      expect(res.body.data.items[2]).toMatchObject({
        order: { id: order.id, orderNumber: order.orderNumber },
        monetaryAmount: 100,
      });
    });

    it('cannot redeem another customer’s points or target their account', async () => {
      seedBalance(otherCustomer.id, 1_000);
      cartOf(customer.id, '150.00');

      const res = await placeOrder({ loyaltyPoints: 100, userId: otherCustomer.id }).expect(409);

      expect(res.body.error.details.availablePoints).toBe(0);
      expect(balanceOf(otherCustomer.id)).toBe(1_000);
    });

    it('ignores client-supplied balances, discounts and totals', async () => {
      seedBalance(customer.id, 100);
      cartOf(customer.id, '150.00');

      const res = await placeOrder({
        loyaltyPoints: 10,
        balance: 1_000_000,
        loyaltyDiscountAmount: 150,
        discountAmount: 150,
        totalAmount: 0,
        pointValue: 100,
      }).expect(201);

      expect(res.body.data).toMatchObject({ loyaltyDiscountAmount: 1, discountAmount: 0, totalAmount: 149 });
      expect(balanceOf(customer.id)).toBe(90);
    });
  });

  // ===========================================================================
  // Admin API
  // ===========================================================================
  describe('Admin API', () => {
    const adminGet = (path: string, token = admin.token) => request(app).get(`/api/admin${path}`).set(auth(token));

    const grantLoyalty = () => db.grants.push({ userId: admin.id, code: 'LOYALTY_VIEW' });

    it('rejects unauthenticated users, customers and admins without LOYALTY_VIEW', async () => {
      await request(app).get('/api/admin/loyalty/customers').expect(401);
      await adminGet('/loyalty/customers', customer.token).expect(403);
      await adminGet('/loyalty/transactions').expect(403);
      await adminGet(`/loyalty/customers/${customer.id}`).expect(403);
    });

    it('lets a super admin read loyalty without an explicit grant', async () => {
      const superAdmin = seedUser(db, 'SUPER_ADMIN');
      await adminGet('/loyalty/customers', superAdmin.token).expect(200);
    });

    it('lists customers by balance and shows one customer’s totals', async () => {
      grantLoyalty();
      const order = await orderFor('100.00');
      await deliver(order.id);
      cartOf(customer.id, '50.00');
      await placeOrder({ loyaltyPoints: 5 }).expect(201);
      seedBalance(otherCustomer.id, 500);

      const list = await adminGet('/loyalty/customers').expect(200);
      expect(list.body.data.currency).toBe('SAR');
      expect(list.body.data.items.map((c: Row) => [c.customer.id, c.balance])).toEqual([
        [otherCustomer.id, 500],
        [customer.id, 15],
      ]);

      const searched = await adminGet('/loyalty/customers?search=Sarah').expect(200);
      expect(searched.body.data.items).toHaveLength(1);

      const detail = await adminGet(`/loyalty/customers/${customer.id}`).expect(200);
      expect(detail.body.data).toMatchObject({
        customer: { id: customer.id, fullName: 'Sarah Nour' },
        balance: 15,
        balanceValue: 1.5,
        totals: { earned: 20, redeemed: 5, reversed: 0 },
      });

      await adminGet(`/loyalty/customers/${admin.id}`).expect(404);
      await adminGet(`/loyalty/customers/${generateUuidV7()}`).expect(404);
    });

    it('filters the ledger by customer, type, search and date', async () => {
      grantLoyalty();
      const order = await orderFor('100.00');
      await deliver(order.id);
      cartOf(customer.id, '50.00');
      await placeOrder({ loyaltyPoints: 5 }).expect(201);

      const all = await adminGet('/loyalty/transactions').expect(200);
      expect(all.body.data.items).toHaveLength(2);
      expect(all.body.data.items[0].customer).toMatchObject({ id: customer.id, fullName: 'Sarah Nour' });

      const earned = await adminGet('/loyalty/transactions?type=EARN').expect(200);
      expect(earned.body.data.items).toEqual([
        expect.objectContaining({ type: 'EARN', order: { id: order.id, orderNumber: order.orderNumber } }),
      ]);

      const byOrder = await adminGet(`/loyalty/transactions?search=${order.orderNumber}`).expect(200);
      expect(byOrder.body.data.items).toHaveLength(1);

      const byOther = await adminGet(`/loyalty/transactions?userId=${otherCustomer.id}`).expect(200);
      expect(byOther.body.data.items).toHaveLength(0);

      const future = await adminGet('/loyalty/transactions?from=2999-01-01T00:00:00.000Z').expect(200);
      expect(future.body.data.items).toHaveLength(0);
    });

    it('validates admin filters', async () => {
      grantLoyalty();
      await adminGet('/loyalty/transactions?type=BONUS').expect(422);
      await adminGet('/loyalty/transactions?userId=nope').expect(422);
      await adminGet('/loyalty/transactions?from=2026-02-01&to=2026-01-01').expect(422);
      await adminGet('/loyalty/customers/not-a-uuid').expect(422);
    });

    it('exposes no endpoint for manual point adjustments', async () => {
      grantLoyalty();
      await request(app)
        .post('/api/admin/loyalty/transactions')
        .set(auth(admin.token))
        .send({ userId: customer.id, pointsDelta: 1_000 })
        .expect(404);
      expect(balanceOf(customer.id)).toBe(0);
    });
  });
});
