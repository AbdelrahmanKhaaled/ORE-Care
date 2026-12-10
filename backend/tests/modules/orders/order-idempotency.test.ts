import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '@/app.js';
import { createOrdersModule } from '@/modules/orders/orders.module.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';

import {
  addToCart,
  createInMemoryOrdersPrisma,
  type MockPrisma,
  seedAddress,
  seedCoupon,
  seedProduct,
  seedUser,
} from './orders.test-helpers.js';

const SCOPE = 'orders.create';

describe('POST /orders Idempotency-Key', () => {
  let app: Express;
  let db: MockPrisma;
  let customer: { id: string; token: string };
  let other: { id: string; token: string };
  let productA: string;
  let productB: string;
  let addressId: string;
  let otherAddressId: string;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const post = (key: string | undefined, body: Record<string, unknown> = { addressId }, token = customer.token) => {
    const req = request(app).post('/api/v1/orders').set(auth(token));
    if (key !== undefined) req.set('Idempotency-Key', key);
    return req.send(body);
  };
  const fillCart = (userId = customer.id) => {
    addToCart(db, userId, productA, 2);
    addToCart(db, userId, productB, 1);
  };
  const reserved = (productId: string) => db.state.inventories.find((i) => i.productId === productId)!.reservedQuantity as number;
  const recordsOf = (userId: string) => db.state.idempotencyRecords.filter((r) => r.userId === userId);

  beforeEach(() => {
    db = createInMemoryOrdersPrisma();
    app = createApp({ config: env, appInfo, prisma: db as unknown as PrismaClient, orderIntegration: { async confirm() {}, async ensureShipment() {} } });
    customer = seedUser(db, 'CUSTOMER', 'Sarah Nour');
    other = seedUser(db, 'CUSTOMER', 'Ahmed Ali');
    productA = seedProduct(db, { price: '250.50', stock: 20, name: 'Hydrating Serum' });
    productB = seedProduct(db, { price: '99.99', stock: 20, name: 'Gentle Cleanser' });
    addressId = seedAddress(db, customer.id);
    otherAddressId = seedAddress(db, other.id);
  });

  it('first request creates exactly one order and a record owned by the caller (scope and resource server-derived)', async () => {
    fillCart();
    const key = generateUuidV7();
    const res = await post(key);

    expect(res.status).toBe(201);
    expect(res.headers['idempotency-replayed']).toBe('false');
    expect(db.state.orders).toHaveLength(1);
    expect(recordsOf(customer.id)).toEqual([
      expect.objectContaining({ userId: customer.id, scope: SCOPE, key, resourceId: res.body.data.id, requestHash: expect.stringMatching(/^[0-9a-f]{64}$/) }),
    ]);
  });

  it('same key + same payload returns the same order without creating another', async () => {
    fillCart();
    const key = generateUuidV7();
    const first = await post(key);
    const second = await post(key);

    expect(second.status).toBe(201);
    expect(second.headers['idempotency-replayed']).toBe('true');
    expect(second.body.data.id).toBe(first.body.data.id);
    expect(second.body.data.orderNumber).toBe(first.body.data.orderNumber);
    expect(db.state.orders).toHaveLength(1);
    expect(db.state.idempotencyRecords).toHaveLength(1);
  });

  it('treats an upper-case copy of the key as the same key', async () => {
    fillCart();
    const key = generateUuidV7();
    const first = await post(key);
    const second = await post(key.toUpperCase());
    expect(second.body.data.id).toBe(first.body.data.id);
    expect(db.state.orders).toHaveLength(1);
  });

  it('a replay repeats no side effect: stock, movements, coupon, loyalty, payment, notifications, ERP, shipment', async () => {
    const coupon = seedCoupon(db, { discountType: 'PERCENTAGE', discountValue: '10.00' });
    db.state.loyaltyAccounts.push({ userId: customer.id, balance: 500 });
    fillCart();
    db.state.carts.find((c) => c.userId === customer.id)!.couponId = coupon.id;
    const body = { addressId, loyaltyPoints: 100 };
    const key = generateUuidV7();

    const first = await post(key, body);
    expect(first.status).toBe(201);
    const snapshot = () => ({
      reservedA: reserved(productA),
      reservedB: reserved(productB),
      movements: db.state.movements.length,
      redemptions: db.state.couponRedemptions.length,
      couponUses: db.state.coupons.find((c) => c.id === coupon.id)!.timesUsed,
      loyaltyTx: db.state.loyaltyTransactions.length,
      balance: db.state.loyaltyAccounts[0]!.balance,
      payments: db.state.payments.length,
      items: db.state.orderItems.length,
      history: db.state.statusHistory.length,
      notifications: db.state.notifications.length,
      erp: db.state.erpSubmissions.length,
      shipments: db.state.shipments.length,
    });
    const afterFirst = snapshot();
    expect(afterFirst).toMatchObject({ redemptions: 1, couponUses: 1, payments: 1, balance: 400, reservedA: 2, reservedB: 1 });

    const retry = await post(key, body);
    expect(retry.body.data.id).toBe(first.body.data.id);
    expect(snapshot()).toEqual(afterFirst);
  });

  it('same key + different payload is rejected with IDEMPOTENCY_KEY_CONFLICT and executes nothing', async () => {
    fillCart();
    const key = generateUuidV7();
    await post(key, { addressId, notes: 'leave at the door' });
    fillCart(); // the customer would have something to order again

    const res = await post(key, { addressId, notes: 'a different note' });

    expect(res.status).toBe(409);
    expect(res.body.error.details.reason).toBe('IDEMPOTENCY_KEY_CONFLICT');
    expect(db.state.orders).toHaveLength(1);
    expect(db.state.cartItems).toHaveLength(2); // the second cart was not consumed
    expect(JSON.stringify(res.body)).not.toContain('leave at the door'); // nothing of the first request is echoed
  });

  it('treats a changed loyalty amount or fulfilment as a different payload, and the defaults as the same one', async () => {
    fillCart();
    const key = generateUuidV7();
    await post(key, { addressId });
    expect((await post(key, { addressId, loyaltyPoints: 10 })).status).toBe(409);
    expect((await post(key, { addressId, couponCode: null })).status).toBe(409);
    // loyaltyPoints: 0 and fulfillmentType: DELIVERY are the defaults, so this is the same logical request.
    const same = await post(key, { addressId, loyaltyPoints: 0, fulfillmentType: 'DELIVERY' });
    expect(same.status).toBe(201);
    expect(same.headers['idempotency-replayed']).toBe('true');
  });

  it('different users can use the same key independently', async () => {
    fillCart();
    fillCart(other.id);
    const key = generateUuidV7();

    const mine = await post(key);
    const theirs = await post(key, { addressId: otherAddressId }, other.token);

    expect(mine.status).toBe(201);
    expect(theirs.status).toBe(201);
    expect(theirs.headers['idempotency-replayed']).toBe('false');
    expect(theirs.body.data.id).not.toBe(mine.body.data.id);
    expect(db.state.orders).toHaveLength(2);
    expect(db.state.orders.find((o) => o.id === theirs.body.data.id)!.userId).toBe(other.id);
    // each user still replays only their own order
    expect((await post(key, { addressId: otherAddressId }, other.token)).body.data.id).toBe(theirs.body.data.id);
    expect((await post(key)).body.data.id).toBe(mine.body.data.id);
  });

  it('a key used by one user never reveals or conflicts with another user\'s order', async () => {
    fillCart();
    const key = generateUuidV7();
    await post(key);
    fillCart(other.id);
    // Same key, different address (a different payload for them) must not 409 against the first user's record.
    const res = await post(key, { addressId: otherAddressId, notes: 'x' }, other.token);
    expect(res.status).toBe(201);
    expect(res.body.data.customer.name).toBe('Ahmed Ali');
  });

  it.each([2, 5])('%i concurrent identical requests create exactly one order', async (count) => {
    fillCart();
    const key = generateUuidV7();

    const responses = await Promise.all(Array.from({ length: count }, () => post(key)));

    expect(responses.map((r) => r.status)).toEqual(Array(count).fill(201));
    expect(new Set(responses.map((r) => r.body.data.id)).size).toBe(1);
    expect(responses.filter((r) => r.headers['idempotency-replayed'] === 'false')).toHaveLength(1);
    expect(db.state.orders).toHaveLength(1);
    expect(db.state.idempotencyRecords).toHaveLength(1);
    expect(db.state.payments).toHaveLength(1);
    expect(db.state.orderItems).toHaveLength(2);
    expect(reserved(productA)).toBe(2); // stock reserved once
    expect(reserved(productB)).toBe(1);
  });

  it('concurrent requests with the same key but different payloads: one wins, the rest are 409 conflicts', async () => {
    fillCart();
    const key = generateUuidV7();
    const responses = await Promise.all([
      post(key, { addressId, notes: 'a' }), post(key, { addressId, notes: 'b' }), post(key, { addressId, notes: 'a' }),
    ]);
    expect(db.state.orders).toHaveLength(1);
    expect(responses.filter((r) => r.status === 201)).toHaveLength(responses.filter((r) => r.body.data?.notes === db.state.orders[0]!.notes).length);
    for (const r of responses.filter((x) => x.status !== 201)) expect(r.body.error.details.reason).toBe('IDEMPOTENCY_KEY_CONFLICT');
  });

  it.each([2, 5])('%i callers that all pass the cart read before any commit: the unique index lets exactly one create the order', async (count) => {
    fillCart();
    const { service, repository } = createOrdersModule({ database: db as unknown as PrismaClient, integration: { async confirm() {}, async ensureShipment() {} } });
    // Barrier: no caller may start its transaction until every caller has read the (still full) cart, so none of them can
    // be turned away by the cart check or the replay pre-check. Only the database uniqueness can decide.
    const readCart = repository.getCartForCheckout.bind(repository);
    let arrived = 0;
    let open!: () => void;
    const everyoneRead = new Promise<void>((resolve) => { open = resolve; });
    repository.getCartForCheckout = async (userId) => {
      const cart = await readCart(userId);
      if (++arrived === count) open();
      await everyoneRead;
      return cart;
    };
    const key = generateUuidV7();

    const results = await Promise.all(Array.from({ length: count }, () => service.placeOrder(customer.id, { fulfillmentType: 'DELIVERY', addressId }, key)));

    expect(db.idempotencyRecord.create).toHaveBeenCalledTimes(count); // every caller reached the insert
    const inserts = await Promise.allSettled(db.idempotencyRecord.create.mock.results.map((r) => r.value as Promise<unknown>));
    expect(inserts.filter((i) => i.status === 'fulfilled')).toHaveLength(1);
    expect(inserts.filter((i) => i.status === 'rejected')).toHaveLength(count - 1);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(new Set(results.map((r) => r.order.id)).size).toBe(1);
    expect(db.state.orders).toHaveLength(1);
    expect(db.state.payments).toHaveLength(1);
    expect(reserved(productA)).toBe(2);
    expect(reserved(productB)).toBe(1);
  });

  it('a request that fails before the order (empty cart) does not consume the key', async () => {
    const key = generateUuidV7();
    const failed = await post(key);
    expect(failed.status).toBe(400);
    expect(db.state.idempotencyRecords).toHaveLength(0);

    fillCart();
    const retry = await post(key);
    expect(retry.status).toBe(201);
    expect(retry.headers['idempotency-replayed']).toBe('false');
    expect(db.state.orders).toHaveLength(1);
  });

  it('a business-rule failure (insufficient stock) leaves no record and the key can be reused', async () => {
    const scarce = seedProduct(db, { stock: 1 });
    addToCart(db, customer.id, scarce, 5);
    const key = generateUuidV7();
    const failed = await post(key);
    expect(failed.status).toBe(409);
    expect(db.state.idempotencyRecords).toHaveLength(0);

    db.state.cartItems.length = 0;
    fillCart();
    expect((await post(key)).status).toBe(201);
  });

  it('a failure inside the order transaction rolls the record back with the order (same key can retry)', async () => {
    fillCart();
    const key = generateUuidV7();
    db.payment.create.mockRejectedValueOnce(new Error('connection lost'));

    const failed = await post(key);

    expect(failed.status).toBe(500);
    expect(db.state.orders).toHaveLength(0);
    expect(db.state.idempotencyRecords).toHaveLength(0);
    expect(db.state.cartItems).toHaveLength(2); // cart restored
    expect(reserved(productA)).toBe(0);

    const retry = await post(key);
    expect(retry.status).toBe(201);
    expect(db.state.orders).toHaveLength(1);
    expect(db.state.idempotencyRecords).toHaveLength(1);
  });

  it('a validation failure does not consume the key', async () => {
    fillCart();
    const key = generateUuidV7();
    const invalid = await post(key, { addressId: 'not-a-uuid' });
    expect(invalid.status).toBe(422);
    expect(db.state.idempotencyRecords).toHaveLength(0);
    expect((await post(key)).status).toBe(201);
  });

  it('a retry after a committed order whose response was lost returns the same order', async () => {
    fillCart();
    const key = generateUuidV7();
    // The client never sees this response (timeout); the order is committed.
    const lost = await post(key);
    const committedId = lost.body.data.id as string;
    // The order moves on meanwhile.
    db.state.orders.find((o) => o.id === committedId)!.status = 'CONFIRMED';

    const retry = await post(key);

    expect(retry.status).toBe(201);
    expect(retry.body.data.id).toBe(committedId);
    expect(retry.body.data.status).toBe('CONFIRMED'); // the order as it is now, not a second one
    expect(db.state.orders).toHaveLength(1);
  });

  it('different keys create different orders', async () => {
    fillCart();
    const first = await post(generateUuidV7());
    fillCart();
    const second = await post(generateUuidV7());
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.data.id).not.toBe(first.body.data.id);
    expect(db.state.orders).toHaveLength(2);
    expect(db.state.idempotencyRecords).toHaveLength(2);
  });

  it('ignores a client-supplied userId, scope and resourceId', async () => {
    fillCart();
    const key = generateUuidV7();
    const res = await request(app).post('/api/v1/orders').set(auth(customer.token)).set('Idempotency-Key', key)
      .set('X-User-Id', other.id)
      .send({ addressId, userId: other.id, scope: 'something.else', resourceId: generateUuidV7(), key: generateUuidV7() });

    expect(res.status).toBe(201);
    const [record] = db.state.idempotencyRecords;
    expect(record).toMatchObject({ userId: customer.id, scope: SCOPE, key, resourceId: res.body.data.id });
    expect(db.state.orders[0]!.userId).toBe(customer.id);
    expect(recordsOf(other.id)).toHaveLength(0);
  });

  it.each([
    ['not-a-uuid'],
    ['12345'],
    [`${generateUuidV7()}, ${generateUuidV7()}`],
    [' '],
    [`${generateUuidV7()}x`],
  ])('rejects the invalid Idempotency-Key %j with 422 and creates nothing', async (key) => {
    fillCart();
    const res = await post(key);
    expect(res.status).toBe(422);
    expect(res.body.error.details[0]).toMatchObject({ location: 'headers', path: 'Idempotency-Key' });
    expect(db.state.orders).toHaveLength(0);
    expect(db.state.cartItems).toHaveLength(2);
  });

  it('without a key the order is created as before (header optional by default)', async () => {
    fillCart();
    const res = await post(undefined);
    expect(res.status).toBe(201);
    expect(res.headers['idempotency-replayed']).toBeUndefined();
    expect(db.state.idempotencyRecords).toHaveLength(0);
  });

  it('ORDER_IDEMPOTENCY_REQUIRED=true refuses a missing key with 422 and still accepts a valid one', async () => {
    app = createApp({ config: { ...env, ORDER_IDEMPOTENCY_REQUIRED: true }, appInfo, prisma: db as unknown as PrismaClient,
      orderIntegration: { async confirm() {}, async ensureShipment() {} } });
    fillCart();
    const missing = await post(undefined);
    expect(missing.status).toBe(422);
    expect(missing.body.error.details[0].message).toContain('required');
    expect(db.state.orders).toHaveLength(0);
    expect((await post(generateUuidV7())).status).toBe(201);
  });
});
