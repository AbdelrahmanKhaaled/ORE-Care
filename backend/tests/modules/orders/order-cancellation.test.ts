import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '@/app.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { createOrdersModule } from '@/modules/orders/orders.module.js';

import {
  addToCart,
  createInMemoryOrdersPrisma,
  type MockPrisma,
  type Row,
  seedAddress,
  seedCoupon,
  seedProduct,
  seedUser,
} from './orders.test-helpers.js';

const SCOPE = 'orders.cancel';

describe('Order cancellation (policy section 5)', () => {
  let app: Express;
  let db: MockPrisma;
  let customer: { id: string; token: string };
  let other: { id: string; token: string };
  let admin: { id: string; token: string };
  let productA: string;
  let addressId: string;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const orderRow = (id?: string) => (id ? db.state.orders.find((o) => o.id === id) : db.state.orders[0]) as Row;
  const reserved = () => db.state.inventories.find((i) => i.productId === productA)!.reservedQuantity as number;
  const place = async (token = customer.token, userId = customer.id): Promise<string> => {
    addToCart(db, userId, productA, 2);
    const res = await request(app).post('/api/v1/orders').set(auth(token)).send({ addressId: userId === customer.id ? addressId : seedAddress(db, userId) });
    expect(res.status).toBe(201);
    return res.body.data.id as string;
  };
  const cancel = (id: string, body: Record<string, unknown> = {}, token = customer.token, key?: string) => {
    const req = request(app).post(`/api/v1/orders/${id}/cancel`).set(auth(token));
    if (key) req.set('Idempotency-Key', key);
    return req.send(body);
  };
  const adminCancel = (id: string, body: Record<string, unknown> = { status: 'CANCELLED', reasonCode: 'PRODUCT_UNAVAILABLE' }, token = admin.token) =>
    request(app).patch(`/api/v1/admin/orders/${id}/status`).set(auth(token)).send(body);
  const setStatus = (id: string, status: string) => { orderRow(id).status = status; };
  const cancelledHistory = () => db.state.statusHistory.filter((h) => h.toStatus === 'CANCELLED');
  const cancelNotifications = () => db.state.notifications.filter((n) => n.data?.status === 'CANCELLED');

  beforeEach(() => {
    db = createInMemoryOrdersPrisma();
    app = createApp({ config: env, appInfo, prisma: db as unknown as PrismaClient, orderIntegration: { async confirm() {}, async ensureShipment() {} } });
    customer = seedUser(db, 'CUSTOMER', 'Sarah Nour');
    other = seedUser(db, 'CUSTOMER', 'Ahmed Ali');
    admin = seedUser(db, 'SUPER_ADMIN');
    productA = seedProduct(db, { price: '250.50', stock: 20, name: 'Hydrating Serum' });
    addressId = seedAddress(db, customer.id);
  });

  describe('customer', () => {
    it('cancels a PENDING order: CANCELLED with reason code, history, payment cancelled, stock released', async () => {
      const id = await place();
      expect(reserved()).toBe(2);
      const res = await cancel(id, { reason: 'Ordered by mistake' });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        status: 'CANCELLED', canCancel: false,
        cancellation: { reasonCode: 'CUSTOMER_REQUEST', reason: 'Ordered by mistake', refundRequired: false },
      });
      expect(orderRow(id)).toMatchObject({ status: 'CANCELLED', cancelReasonCode: 'CUSTOMER_REQUEST' });
      expect(db.state.payments[0]).toMatchObject({ status: 'CANCELLED' });
      expect(reserved()).toBe(0);
      expect(cancelledHistory()).toEqual([expect.objectContaining({ fromStatus: 'PENDING', changedBy: customer.id })]);
    });

    it.each(['CONFIRMED', 'PREPARING'])('also cancels a %s order (it has not left the store)', async (status) => {
      const id = await place();
      setStatus(id, status);
      expect((await cancel(id)).status).toBe(200);
      expect(orderRow(id).status).toBe('CANCELLED');
    });

    it.each([
      ['READY_FOR_PICKUP', 'ORDER_LEFT_THE_STORE'],
      ['OUT_FOR_DELIVERY', 'ORDER_LEFT_THE_STORE'],
      ['DELIVERED', 'ORDER_COMPLETED'],
      ['PICKED_UP', 'ORDER_COMPLETED'],
    ])('refuses a %s order with 409 %s and changes nothing', async (status, reason) => {
      const id = await place();
      setStatus(id, status);
      const res = await cancel(id);
      expect(res.status).toBe(409);
      expect(res.body.error.details).toMatchObject({ reason, currentStatus: status });
      expect(orderRow(id).status).toBe(status);
      expect(cancelledHistory()).toHaveLength(0);
      expect(reserved()).toBe(2);
    });

    it('an already cancelled order and repeated attempts: 409 ORDER_ALREADY_CANCELLED, side effects only once', async () => {
      const id = await place();
      await cancel(id).then((r) => expect(r.status).toBe(200));
      for (let i = 0; i < 3; i++) {
        const again = await cancel(id);
        expect(again.status).toBe(409);
        expect(again.body.error.details.reason).toBe('ORDER_ALREADY_CANCELLED');
      }
      expect((await request(app).delete(`/api/v1/orders/${id}`).set(auth(customer.token))).status).toBe(409);
      expect(cancelledHistory()).toHaveLength(1);
      expect(reserved()).toBe(0);
      expect(db.state.movements.filter((m) => m.type === 'ORDER_CANCELLED')).toHaveLength(1);
    });

    it('rejects an invalid reason code, an over-long reason and unknown fields with 422', async () => {
      const id = await place();
      for (const body of [{ reasonCode: 'SUSPECTED_FRAUD' }, { reasonCode: 'nope' }, { reason: 'x'.repeat(256) }, { reason: '   ' }, { reason: 5 }]) {
        expect((await cancel(id, body)).status, JSON.stringify(body)).toBe(422);
      }
      expect(orderRow(id).status).toBe('PENDING');
    });

    it('needs no reason (policy 5.1 asks for none): an empty body cancels with the default code', async () => {
      const id = await place();
      expect((await cancel(id)).status).toBe(200);
      expect(orderRow(id)).toMatchObject({ cancelReasonCode: 'CUSTOMER_REQUEST', cancelReason: 'Cancelled by customer' });
    });

    it('DELETE /orders/:id still works as the same cancellation', async () => {
      const id = await place();
      expect((await request(app).delete(`/api/v1/orders/${id}`).set(auth(customer.token))).status).toBe(200);
      expect(orderRow(id).cancelReasonCode).toBe('CUSTOMER_REQUEST');
    });

    it('requires authentication', async () => {
      const id = await place();
      expect((await request(app).post(`/api/v1/orders/${id}/cancel`).send({})).status).toBe(401);
      expect((await request(app).post(`/api/v1/orders/not-a-uuid/cancel`).set(auth(customer.token)).send({})).status).toBe(422);
    });
  });

  describe('security', () => {
    it('another customer cannot cancel the order (404, nothing changes) - no IDOR', async () => {
      const id = await place();
      for (const res of [await cancel(id, {}, other.token), await request(app).delete(`/api/v1/orders/${id}`).set(auth(other.token))]) {
        expect(res.status).toBe(404);
      }
      expect(orderRow(id).status).toBe('PENDING');
      expect(reserved()).toBe(2);
    });

    it('rejects a client-supplied userId or status instead of honouring it', async () => {
      const id = await place();
      expect((await cancel(id, { userId: other.id }, other.token)).status).toBe(422);
      expect((await cancel(id, { userId: customer.id, status: 'DELIVERED' })).status).toBe(422);
      expect((await cancel(id, { status: 'CANCELLED' })).status).toBe(422);
      expect(orderRow(id).status).toBe('PENDING');
    });

    it('a customer cannot use the admin endpoint, and a customer token cannot cancel via PATCH status', async () => {
      const id = await place();
      expect((await adminCancel(id, undefined, customer.token)).status).toBe(403);
      expect(orderRow(id).status).toBe('PENDING');
    });

    it('hides payment details: the response only says whether a refund is required', async () => {
      const id = await place();
      const res = await cancel(id);
      expect(res.body.data.cancellation).toEqual({ reasonCode: 'CUSTOMER_REQUEST', reason: 'Cancelled by customer', cancelledAt: expect.any(String), refundRequired: false });
      expect(JSON.stringify(res.body)).not.toMatch(/iban|cardNumber|providerReference/i);
    });

    it('does not leak internal errors in production mode', async () => {
      const prod = createApp({ config: { ...env, NODE_ENV: 'production' }, appInfo, prisma: db as unknown as PrismaClient });
      const id = await place();
      db.order.findUnique = (async () => { throw new Error('SECRET mysql://root:hunter2@db'); }) as never;
      const res = await request(prod).post(`/api/v1/orders/${id}/cancel`).set(auth(customer.token)).send({});
      expect(res.status).toBe(500);
      expect(JSON.stringify(res.body)).not.toMatch(/hunter2|SECRET/);
    });
  });

  describe('administrator', () => {
    it('cancels with a policy reason code; audit records actor, previous and new status, reason code', async () => {
      const id = await place();
      setStatus(id, 'PREPARING');
      const res = await adminCancel(id, { status: 'CANCELLED', reasonCode: 'SUSPECTED_FRAUD', note: 'Flagged by risk team' });
      expect(res.status).toBe(200);
      expect(res.body.data.cancellation).toMatchObject({ reasonCode: 'SUSPECTED_FRAUD', reason: 'Flagged by risk team' });
      expect(cancelledHistory()[0]).toMatchObject({ fromStatus: 'PREPARING', changedBy: admin.id, note: 'Flagged by risk team' });
      expect(db.auditLogs).toEqual([
        expect.objectContaining({
          action: 'ORDER_CANCELLED',
          oldValue: { status: 'PREPARING' },
          newValue: expect.objectContaining({ status: 'CANCELLED', reasonCode: 'SUSPECTED_FRAUD', actorType: 'ADMIN' }),
        }),
      ]);
    });

    it('requires a valid reason code to cancel (422) and refuses one on other transitions', async () => {
      const id = await place();
      expect((await adminCancel(id, { status: 'CANCELLED' })).status).toBe(422);
      expect((await adminCancel(id, { status: 'CANCELLED', reasonCode: 'BECAUSE' })).status).toBe(422);
      expect((await adminCancel(id, { status: 'CONFIRMED', reasonCode: 'CUSTOMER_REQUEST' })).status).toBe(422);
      expect(orderRow(id).status).toBe('PENDING');
    });

    it.each([...['READY_FOR_PICKUP', 'OUT_FOR_DELIVERY', 'DELIVERED', 'PICKED_UP', 'CANCELLED']])('refuses an order that is %s with 409', async (status) => {
      const id = await place();
      setStatus(id, status);
      const res = await adminCancel(id);
      expect(res.status).toBe(409);
      expect(orderRow(id).status).toBe(status);
    });

    it('unknown orders are 404; the order endpoint needs the existing ORDERS_UPDATE_STATUS permission (401 without a token)', async () => {
      expect((await adminCancel(generateUuidV7())).status).toBe(404);
      const id = await place();
      expect((await request(app).patch(`/api/v1/admin/orders/${id}/status`).send({ status: 'CANCELLED', reasonCode: 'CUSTOMER_REQUEST' })).status).toBe(401);
    });
  });

  describe('concurrency (in-memory database: serialized transactions, not proof of InnoDB behaviour)', () => {
    it('two simultaneous customer cancellations: exactly one wins', async () => {
      const id = await place();
      const results = await Promise.all([cancel(id), cancel(id), cancel(id)]);
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(2);
      expect(cancelledHistory()).toHaveLength(1);
      expect(reserved()).toBe(0);
      expect(db.state.movements.filter((m) => m.type === 'ORDER_CANCELLED')).toHaveLength(1);
      expect(cancelNotifications()).toHaveLength(1);
    });

    it('customer vs admin cancellation: exactly one wins, one 409', async () => {
      const id = await place();
      const [c, a] = await Promise.all([cancel(id), adminCancel(id)]);
      expect([c.status, a.status].sort()).toEqual([200, 409]);
      expect(cancelledHistory()).toHaveLength(1);
      expect(orderRow(id).status).toBe('CANCELLED');
      expect(reserved()).toBe(0);
    });

    it('cancellation vs another status transition (confirm / prepare): one valid final state, loser 409, no 5xx', async () => {
      const id = await place();
      const [c, k] = await Promise.all([cancel(id), request(app).patch(`/api/v1/orders/${id}/confirm`).set(auth(admin.token))]);
      expect(c.status).toBeLessThan(500);
      expect(k.status).toBeLessThan(500);
      const status = orderRow(id).status;
      expect(['CANCELLED', 'CONFIRMED']).toContain(status);
      if (status === 'CANCELLED') {
        expect(c.status).toBe(200);
        // Either the cancellation won (confirm 409) or the confirmation ran first and was then cancelled (CONFIRMED is cancellable).
        expect([200, 409]).toContain(k.status);
        expect(reserved()).toBe(0);
      } else {
        // The confirmation won first; the customer's cancellation then ran against CONFIRMED (still allowed).
        expect(k.status).toBe(200);
      }
      expect(cancelledHistory().length).toBe(status === 'CANCELLED' ? 1 : 0);
    });
  });

  describe('side effects', () => {
    it('releases stock exactly once and writes one ORDER_CANCELLED movement', async () => {
      const id = await place();
      await cancel(id);
      await cancel(id);
      expect(reserved()).toBe(0);
      expect(db.state.movements.filter((m) => m.type === 'ORDER_CANCELLED')).toEqual([expect.objectContaining({ quantityDelta: 2 })]);
      expect(orderRow(id).status).toBe('CANCELLED');
    });

    it('releases the coupon use and returns redeemed loyalty points exactly once', async () => {
      const coupon = seedCoupon(db, { discountType: 'PERCENTAGE', discountValue: '10.00' });
      db.state.loyaltyAccounts.push({ userId: customer.id, balance: 500 });
      addToCart(db, customer.id, productA, 2);
      db.state.carts.find((c) => c.userId === customer.id)!.couponId = coupon.id;
      const placed = await request(app).post('/api/v1/orders').set(auth(customer.token)).send({ addressId, loyaltyPoints: 100 });
      expect(placed.status).toBe(201);
      expect(db.state.loyaltyAccounts[0]!.balance).toBe(400);
      const timesUsed = () => db.state.coupons.find((c) => c.id === coupon.id)!.timesUsed;
      expect(timesUsed()).toBe(1);

      await cancel(placed.body.data.id);
      await cancel(placed.body.data.id);

      expect(db.state.loyaltyAccounts[0]!.balance).toBe(500);
      expect(timesUsed()).toBe(0);
      expect(db.state.loyaltyTransactions.filter((t) => t.type === 'REVERSAL' || t.reversedTransactionId)).toHaveLength(1);
    });

    it('payment record stays consistent: the pending COD payment is CANCELLED, never refunded, no Refund row is created', async () => {
      const id = await place();
      await cancel(id);
      expect(db.state.payments).toEqual([expect.objectContaining({ orderId: id, status: 'CANCELLED', method: 'CASH_ON_DELIVERY' })]);
      expect(((db.state as unknown as Record<string, Row[]>).refunds ?? [])).toHaveLength(0);
    });

    it('a collected (PAID) payment is left untouched and flagged refundRequired for the refund phase', async () => {
      const id = await place();
      db.state.payments[0]!.status = 'PAID';
      const res = await cancel(id);
      expect(res.status).toBe(200);
      expect(db.state.payments[0]).toMatchObject({ status: 'PAID' });
      expect(res.body.data.cancellation.refundRequired).toBe(true);
    });

    it('writes one status-history entry and one localized notification, none for retries', async () => {
      const id = await place();
      await cancel(id);
      await cancel(id);
      expect(cancelledHistory()).toHaveLength(1);
      expect(cancelNotifications()).toHaveLength(1);
    });

    it('pickup and delivery orders are cancelled by the same rule', async () => {
      const id = await place();
      orderRow(id).fulfillmentType = 'PICKUP';
      expect((await cancel(id)).status).toBe(200);
    });

    it('a failure in a side effect rolls the whole cancellation back', async () => {
      const id = await place();
      const original = db.payment.updateMany;
      db.payment.updateMany = (async () => { throw new Error('boom'); }) as never;
      const res = await cancel(id);
      db.payment.updateMany = original;
      expect(res.status).toBe(500);
      expect(orderRow(id).status).toBe('PENDING');
      expect(reserved()).toBe(2);
      expect(cancelledHistory()).toHaveLength(0);
      expect((await cancel(id)).status).toBe(200);
    });
  });

  describe('Idempotency-Key', () => {
    const newKey = () => generateUuidV7();

    it('first request records the key; same key + same payload replays without side effects', async () => {
      const id = await place();
      const key = newKey();
      const first = await cancel(id, { reason: 'Changed my mind' }, customer.token, key);
      expect(first.status).toBe(200);
      expect(first.headers['idempotency-replayed']).toBe('false');
      expect(db.state.idempotencyRecords).toEqual([expect.objectContaining({ userId: customer.id, scope: SCOPE, key, resourceId: id })]);
      const snapshot = () => ({ history: db.state.statusHistory.length, movements: db.state.movements.length, notifications: db.state.notifications.length, audit: db.auditLogs.length, reserved: reserved() });
      const before = snapshot();

      const replay = await cancel(id, { reason: 'Changed my mind' }, customer.token, key);

      expect(replay.status).toBe(200);
      expect(replay.headers['idempotency-replayed']).toBe('true');
      expect(replay.body.data.id).toBe(id);
      expect(replay.body.data.status).toBe('CANCELLED');
      expect(snapshot()).toEqual(before);
    });

    it('same key + different payload (or another order) is a 409 IDEMPOTENCY_KEY_CONFLICT', async () => {
      const id = await place();
      const key = newKey();
      await cancel(id, { reason: 'A' }, customer.token, key);
      const different = await cancel(id, { reason: 'B' }, customer.token, key);
      expect(different.status).toBe(409);
      expect(different.body.error.details.reason).toBe('IDEMPOTENCY_KEY_CONFLICT');
      const id2 = await place();
      expect((await cancel(id2, { reason: 'A' }, customer.token, key)).body.error.details.reason).toBe('IDEMPOTENCY_KEY_CONFLICT');
      expect(orderRow(id2).status).toBe('PENDING');
    });

    it('lost response + retry with the same key returns the cancelled order, not a 409, and cancels once', async () => {
      const id = await place();
      const key = newKey();
      await cancel(id, {}, customer.token, key); // the client never saw this response
      const retry = await cancel(id, {}, customer.token, key);
      expect(retry.status).toBe(200);
      expect(cancelledHistory()).toHaveLength(1);
      // Without a key the same retry is the natural 409.
      expect((await cancel(id)).status).toBe(409);
    });

    it('concurrent retries with the same key: one cancellation, every caller gets the cancelled order', async () => {
      const id = await place();
      const key = newKey();
      const results = await Promise.all(Array.from({ length: 5 }, () => cancel(id, {}, customer.token, key)));
      expect(results.every((r) => r.status === 200)).toBe(true);
      expect(results.filter((r) => r.headers['idempotency-replayed'] === 'false')).toHaveLength(1);
      expect(cancelledHistory()).toHaveLength(1);
      expect(db.state.idempotencyRecords).toHaveLength(1);
      expect(cancelNotifications()).toHaveLength(1);
    });

    it('keys are per customer; a malformed key is 422; a failed cancellation leaves no record', async () => {
      const id = await place();
      expect((await cancel(id, {}, customer.token, 'not-a-uuid')).status).toBe(422);
      setStatus(id, 'OUT_FOR_DELIVERY');
      const key = newKey();
      expect((await cancel(id, {}, customer.token, key)).status).toBe(409);
      expect(db.state.idempotencyRecords).toHaveLength(0);
      // Another customer's key space is separate (and the order is not theirs).
      expect((await cancel(id, {}, other.token, key)).status).toBe(404);
    });

    it('ignores the idempotency machinery when no header is sent', async () => {
      const id = await place();
      expect((await cancel(id)).status).toBe(200);
      expect(db.state.idempotencyRecords).toHaveLength(0);
    });
  });

  describe('service boundary', () => {
    it('the module exposes no payment, refund, shipment or INBUCO call for a locally cancelled order', async () => {
      const id = await place();
      const { service } = createOrdersModule({ integration: { async confirm() {}, async ensureShipment() {} }, database: db as unknown as PrismaClient });
      const detail = await service.cancelOrderAsAdmin(admin.id, id, 'x', 'PRICE_OR_DATA_ERROR');
      expect(detail.status).toBe('CANCELLED');
      expect(db.state.shipments).toHaveLength(0);
      expect(db.state.erpSubmissions).toHaveLength(0);
    });
  });
});
