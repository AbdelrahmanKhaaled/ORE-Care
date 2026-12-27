/**
 * Post-delivery refund requests: full / partial, delivery and pickup, review (approve / reject with customer-facing notes),
 * manual payout processing (processing / failure / retry / unknown / completion), duplicate and over-refund prevention,
 * notifications per transition, customer vs admin views.
 */
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '@/app.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';

import { createInMemoryOrdersPrisma, type MockPrisma, seedUser } from './orders.test-helpers.js';

const K1 = '0190a1b2-0000-7000-8000-0000000000a1';
const K2 = '0190a1b2-0000-7000-8000-0000000000a2';
const IBAN = 'SA0380000000608010167519';

describe('Post-delivery refund requests', () => {
  let app: ReturnType<typeof createApp>;
  let db: MockPrisma;
  let customer: { id: string; token: string };
  let other: { id: string; token: string };
  let admin: { id: string; token: string };
  let orderId: string;
  let serum: string; // 2 x 50.00
  let cleanser: string; // 1 x 100.00
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  /** A received order: 2 x 50 + 1 x 100 = 200 products + 5 fees = 205 paid (cash on delivery, collected). */
  const seedReceived = (opts: { userId?: string; status?: string; fulfillmentType?: string; discount?: string; payment?: string; paid?: string } = {}) => {
    const id = generateUuidV7();
    const now = new Date();
    const a = generateUuidV7();
    const b = generateUuidV7();
    db.state.orders.push({ id, orderNumber: `ORE-${id.slice(-6)}`, userId: opts.userId ?? customer.id, status: opts.status ?? 'DELIVERED',
      fulfillmentType: opts.fulfillmentType ?? 'DELIVERY', currency: 'SAR', subtotalAmount: '200.00', discountAmount: opts.discount ?? '0.00',
      loyaltyDiscountAmount: '0.00', deliveryFee: '0.00', codFee: '5.00', totalAmount: opts.paid ?? '205.00', completedAt: now, placedAt: now, createdAt: now, customerName: 'Sarah Nour' });
    db.state.orderItems.push(
      { id: a, orderId: id, productId: generateUuidV7(), productName: 'Hydrating Serum', brandName: 'ORE', sku: 'S1', sizeLabel: '30 ml', imageUrl: null, unitPrice: '50.00', quantity: 2, lineTotal: '100.00' },
      { id: b, orderId: id, productId: generateUuidV7(), productName: 'Gentle Cleanser', brandName: 'ORE', sku: 'C1', sizeLabel: null, imageUrl: null, unitPrice: '100.00', quantity: 1, lineTotal: '100.00' },
    );
    db.state.payments.push({ id: generateUuidV7(), orderId: id, method: 'CASH_ON_DELIVERY', status: opts.payment ?? 'PAID', amount: opts.paid ?? '205.00', createdAt: now });
    return { id, a, b };
  };

  const list = (id = orderId, token = customer.token) => request(app).get(`/api/orders/${id}/refund-requests`).set(auth(token));
  const ask = (items: Array<{ orderItemId: string; quantity: number }>, extra: Record<string, unknown> = {}, id = orderId, token = customer.token, key?: string) => {
    const req = request(app).post(`/api/orders/${id}/refund-requests`).set(auth(token));
    if (key) req.set('Idempotency-Key', key);
    return req.send({ items, reasonCode: 'DAMAGED', reason: 'The pump arrived broken', ...extra });
  };
  const adm = (method: 'get' | 'patch' | 'post', path: string, payload?: Record<string, unknown>, token = admin.token) => {
    const req = request(app)[method](`/api/orders/admin/refund-requests${path}`).set(auth(token));
    return payload ? req.send(payload) : req;
  };
  const review = (id: string, payload: Record<string, unknown> = { status: 'APPROVED' }) => adm('patch', `/${id}`, payload);
  /** Every unit of the request received in resellable condition: the inspection a returned-goods payout requires (policy 1.6). */
  const inspectAll = (id: string) => adm('post', `/${id}/inspection`, {
    items: db.state.refundRequestItems.filter((i) => i.refundRequestId === id).map((i) => ({ orderItemId: i.orderItemId, receivedQuantity: i.quantity, inspectionOutcome: 'RESELLABLE' })),
  });
  const payout = (id: string, requestId: string, destination = IBAN) =>
    request(app).put(`/api/orders/${id}/refund-requests/${requestId}/payout`).set(auth(customer.token)).send({ payoutMethod: 'IBAN', destination });
  const row = (id: string) => db.state.refundRequests.find((r) => r.id === id)!;
  const events = (requestId: string) => db.state.notifications.filter((n) => n.data?.refundRequestId === requestId).map((n) => n.data.event as string);
  const notificationOf = (requestId: string, event: string) => db.state.notifications.find((n) => n.data?.refundRequestId === requestId && n.data.event === event)!;

  beforeEach(() => {
    db = createInMemoryOrdersPrisma();
    app = createApp({ config: env, appInfo, prisma: db as unknown as PrismaClient, orderIntegration: { async confirm() {}, async ensureShipment() {} } });
    customer = seedUser(db, 'CUSTOMER', 'Sarah Nour');
    other = seedUser(db, 'CUSTOMER', 'Ahmed Ali');
    admin = seedUser(db, 'SUPER_ADMIN');
    const seeded = seedReceived();
    orderId = seeded.id; serum = seeded.a; cleanser = seeded.b;
  });

  describe('eligibility', () => {
    it('describes what can still be refunded', async () => {
      const res = await list();
      expect(res.status).toBe(200);
      expect(res.body.data.eligibility).toMatchObject({ eligible: true, reason: null, currency: 'SAR', paidAmount: 205, refundableAmount: 205 });
      const byId = Object.fromEntries(res.body.data.eligibility.items.map((i: { orderItemId: string }) => [i.orderItemId, i]));
      expect(byId[serum]).toMatchObject({ quantity: 2, claimedQuantity: 0, availableQuantity: 2, unitPrice: 50, productName: 'Hydrating Serum' });
      expect(byId[cleanser]).toMatchObject({ quantity: 1, availableQuantity: 1, unitPrice: 100 });
      expect(res.body.data.requests).toEqual([]);
    });

    it.each([
      ['an order that is not received yet', { status: 'OUT_FOR_DELIVERY' }, 'REFUND_ORDER_NOT_RECEIVED'],
      ['a cancelled order', { status: 'CANCELLED' }, 'REFUND_ORDER_NOT_RECEIVED'],
      ['an order whose payment was not collected', { payment: 'PENDING' }, 'REFUND_PAYMENT_NOT_PAID'],
    ])('refuses %s', async (_label, over, reason) => {
      const seeded = seedReceived(over);
      expect((await list(seeded.id)).body.data.eligibility).toMatchObject({ eligible: false, reason });
      const res = await ask([{ orderItemId: seeded.a, quantity: 1 }], {}, seeded.id);
      expect(res.status).toBe(409);
      expect(res.body.error.details.reason).toBe(reason);
      expect(db.state.refundRequests).toHaveLength(0);
    });

    it('is only visible to the owner and customers only', async () => {
      expect((await list(orderId, other.token)).status).toBe(404);
      expect((await ask([{ orderItemId: serum, quantity: 1 }], {}, orderId, other.token)).status).toBe(404);
      expect((await list(orderId, admin.token)).status).toBe(403);
      expect((await request(app).get(`/api/orders/${orderId}/refund-requests`)).status).toBe(401);
    });

    it('is advertised on the order as canRequestRefund', async () => {
      expect((await request(app).get(`/api/orders/${orderId}`).set(auth(customer.token))).body.data.canRequestRefund).toBe(true);
      const early = seedReceived({ status: 'PREPARING' });
      expect((await request(app).get(`/api/orders/${early.id}`).set(auth(customer.token))).body.data.canRequestRefund).toBe(false);
    });
  });

  describe('customer request', () => {
    it('creates a PARTIAL request (one unit) with the server-computed amount, history and a notification', async () => {
      const res = await ask([{ orderItemId: serum, quantity: 1 }]);
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ status: 'REQUESTED', isFullRefund: false, requestedAmount: 50, approvedAmount: null, currency: 'SAR', moneyReturned: false,
        awaitingPayoutDetails: true, reasonCode: 'DAMAGED', items: [{ orderItemId: serum, quantity: 1, unitPrice: 50, amount: 50, productName: 'Hydrating Serum' }] });
      expect(res.body.data.history).toEqual([expect.objectContaining({ fromStatus: null, toStatus: 'REQUESTED' })]);
      expect(db.state.refundRequestHistory).toEqual([expect.objectContaining({ toStatus: 'REQUESTED', changedBy: customer.id })]);
      expect(events(res.body.data.id)).toEqual(['REFUND_REQUEST_RECEIVED']);
      expect((await request(app).get(`/api/orders/${orderId}`).set(auth(customer.token))).body.data.status).toBe('DELIVERED'); // order status untouched
    });

    it('creates a FULL request: all products (delivery and COD fees are not refunded by default)', async () => {
      const res = await ask([{ orderItemId: serum, quantity: 2 }, { orderItemId: cleanser, quantity: 1 }]);
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ isFullRefund: true, requestedAmount: 200 });
      expect((await list()).body.data.eligibility).toMatchObject({ eligible: false, reason: 'REFUND_NOTHING_LEFT', refundableAmount: 5 });
    });

    it('works for PICKUP orders (PICKED_UP) too', async () => {
      const pickup = seedReceived({ status: 'PICKED_UP', fulfillmentType: 'PICKUP' });
      const res = await ask([{ orderItemId: pickup.b, quantity: 1 }], {}, pickup.id);
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ requestedAmount: 100, isFullRefund: false });
    });

    it('scales line prices by the order-level coupon discount, so a full refund never exceeds what was paid for the products', async () => {
      const discounted = seedReceived({ discount: '20.00', paid: '185.00' }); // 200 - 20 coupon + 5 fee
      const res = await ask([{ orderItemId: discounted.a, quantity: 2 }, { orderItemId: discounted.b, quantity: 1 }], {}, discounted.id);
      expect(res.status).toBe(201);
      expect(res.body.data.requestedAmount).toBe(180);
      const partial = seedReceived({ discount: '20.00', paid: '185.00' });
      expect((await ask([{ orderItemId: partial.b, quantity: 1 }], {}, partial.id)).body.data.requestedAmount).toBe(90);
    });

    it('rejects unknown, foreign and duplicated lines, too many units, extra fields and a missing reason', async () => {
      expect((await ask([{ orderItemId: generateUuidV7(), quantity: 1 }])).status).toBe(422);
      const foreign = seedReceived({ userId: other.id });
      expect((await ask([{ orderItemId: foreign.a, quantity: 1 }])).status).toBe(422);
      expect((await ask([{ orderItemId: serum, quantity: 1 }, { orderItemId: serum, quantity: 1 }])).status).toBe(422);
      const tooMany = await ask([{ orderItemId: serum, quantity: 3 }]);
      expect(tooMany.status).toBe(409);
      expect(tooMany.body.error.details).toMatchObject({ reason: 'REFUND_QUANTITY_EXCEEDED', availableQuantity: 2 });
      expect((await ask([{ orderItemId: serum, quantity: 1 }], { amount: 999 })).status).toBe(422);
      expect((await ask([{ orderItemId: serum, quantity: 1 }], { status: 'REFUNDED' })).status).toBe(422);
      expect((await ask([{ orderItemId: serum, quantity: 1 }], { reason: 'x' })).status).toBe(422);
      expect((await ask([], {})).status).toBe(422);
      expect((await ask([{ orderItemId: serum, quantity: 0 }])).status).toBe(422);
      expect(db.state.refundRequests).toHaveLength(0);
    });

    it('prevents duplicates: the same units cannot be claimed twice, even concurrently', async () => {
      expect((await ask([{ orderItemId: serum, quantity: 2 }])).status).toBe(201);
      const again = await ask([{ orderItemId: serum, quantity: 1 }]);
      expect(again.status).toBe(409);
      expect(again.body.error.details.reason).toBe('REFUND_QUANTITY_EXCEEDED');
      expect((await ask([{ orderItemId: cleanser, quantity: 1 }])).status).toBe(201); // other items are still free

      const fresh = seedReceived();
      const race = await Promise.all([1, 2, 3].map(() => ask([{ orderItemId: fresh.b, quantity: 1 }], {}, fresh.id)));
      expect(race.map((r) => r.status).sort()).toEqual([201, 409, 409]);
      expect(db.state.refundRequests.filter((r) => r.orderId === fresh.id)).toHaveLength(1);
    });

    it('can never refund more than was paid: partial requests add up to the paid amount at most', async () => {
      const cheap = seedReceived({ paid: '120.00' }); // paid 120 for 200 of goods (anomalous data) -> the paid cap applies
      const first = await ask([{ orderItemId: cheap.b, quantity: 1 }], {}, cheap.id); // 100 * 120/200? no coupon: 100
      expect(first.status).toBe(201);
      const second = await ask([{ orderItemId: cheap.a, quantity: 1 }], {}, cheap.id); // 50 > 20 left
      expect(second.status).toBe(409);
      expect(second.body.error.details).toMatchObject({ reason: 'REFUND_EXCEEDS_PAID', refundableAmount: 20 });
    });

    it('a rejected request gives its units back', async () => {
      const first = await ask([{ orderItemId: serum, quantity: 2 }]);
      await review(first.body.data.id, { status: 'REJECTED', note: 'Used product' });
      expect((await ask([{ orderItemId: serum, quantity: 2 }])).status).toBe(201);
    });

    it('is idempotent with an Idempotency-Key: a replay returns the same request, a different payload is a conflict', async () => {
      const first = await ask([{ orderItemId: serum, quantity: 1 }], {}, orderId, customer.token, K1);
      const replay = await ask([{ orderItemId: serum, quantity: 1 }], {}, orderId, customer.token, K1);
      expect(first.status).toBe(201);
      expect(replay.status).toBe(200);
      expect(replay.headers['idempotency-replayed']).toBe('true');
      expect(replay.body.data.id).toBe(first.body.data.id);
      expect(db.state.refundRequests).toHaveLength(1);
      expect(events(first.body.data.id)).toEqual(['REFUND_REQUEST_RECEIVED']); // no second notification
      const conflict = await ask([{ orderItemId: serum, quantity: 2 }], {}, orderId, customer.token, K1);
      expect(conflict.status).toBe(409);
      expect((await ask([{ orderItemId: cleanser, quantity: 1 }], {}, orderId, customer.token, K2)).status).toBe(201);
    });

    it('does not coexist with a return request on the same order, in either direction', async () => {
      db.state.shipments.push({ id: generateUuidV7(), orderId, operationStatus: 'SUCCEEDED', externalId: 'pkg-1', barcode: null, invoice: null });
      expect((await ask([{ orderItemId: serum, quantity: 1 }])).status).toBe(201);
      const ret = await request(app).post(`/api/orders/${orderId}/returns`).set(auth(customer.token)).send({ reasonCode: 'DEFECTIVE', reason: 'Broken pump' });
      expect(ret.status).toBe(409);
      expect(ret.body.error.details.reason).toBe('RETURN_REFUND_REQUEST_EXISTS');

      const withReturn = seedReceived();
      db.state.shipments.push({ id: generateUuidV7(), orderId: withReturn.id, operationStatus: 'SUCCEEDED', externalId: 'pkg-2', barcode: null, invoice: null });
      expect((await request(app).post(`/api/orders/${withReturn.id}/returns`).set(auth(customer.token)).send({ reasonCode: 'DEFECTIVE', reason: 'Broken pump' })).status).toBe(201);
      const blocked = await ask([{ orderItemId: withReturn.a, quantity: 1 }], {}, withReturn.id);
      expect(blocked.status).toBe(409);
      expect(blocked.body.error.details.reason).toBe('REFUND_RETURN_EXISTS');
    });
  });

  describe('administrator review', () => {
    let requestId: string;
    beforeEach(async () => {
      requestId = (await ask([{ orderItemId: serum, quantity: 1 }])).body.data.id;
    });

    it('approves with a customer-facing note; APPROVED does not mean the money was returned', async () => {
      const res = await review(requestId, { status: 'APPROVED', note: 'Please add your IBAN so we can pay you' });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ status: 'APPROVED', approvedAmount: 50, moneyReturned: false, reviewNote: 'Please add your IBAN so we can pay you', reviewedBy: admin.id });
      expect(db.state.payments.find((p) => p.orderId === orderId)!.status).toBe('PAID'); // nothing paid back yet
      const n = notificationOf(requestId, 'REFUND_REQUEST_APPROVED');
      expect(n.body).toContain('approved');
      expect(n.body).toContain('has not been sent yet');
      expect(n.body).toContain('Note from ORE Care: Please add your IBAN so we can pay you');
      expect(n.data).toMatchObject({ note: 'Please add your IBAN so we can pay you', refundRequestId: requestId, refundStatus: 'APPROVED' });
      expect(n.data).not.toHaveProperty('status'); // never mistaken for an order status by clients
      expect(events(requestId)).toEqual(['REFUND_REQUEST_RECEIVED', 'REFUND_REQUEST_APPROVED', 'REFUND_PAYOUT_DETAILS_NEEDED']);
      expect(db.auditLogs.some((l) => l.action === 'REFUND_REQUEST_APPROVED')).toBe(true);
    });

    it('can approve a LOWER amount but never raise it above the requested amount or the remaining paid amount', async () => {
      expect((await review(requestId, { status: 'APPROVED', approvedAmount: 40 })).body.data.approvedAmount).toBe(40);
      const second = (await ask([{ orderItemId: cleanser, quantity: 1 }])).body.data.id; // requested 100
      const raised = await review(second, { status: 'APPROVED', approvedAmount: 150 });
      expect(raised.status).toBe(409);
      expect(raised.body.error.details).toMatchObject({ reason: 'REFUND_APPROVED_ABOVE_REQUESTED', requestedAmount: 100 });
      expect(row(second).status).toBe('REQUESTED');
      expect((await review(second, { status: 'APPROVED', approvedAmount: 100 })).status).toBe(200);

      const cheap = seedReceived({ paid: '120.00' }); // data anomaly: paid less than the goods are worth
      const claim = (await ask([{ orderItemId: cheap.b, quantity: 1 }], {}, cheap.id)).body.data.id; // requested 100
      await review(claim, { status: 'APPROVED', approvedAmount: 90 });
      const other2 = (await ask([{ orderItemId: cheap.a, quantity: 1 }], {}, cheap.id)); // 50 > 120 - 90 = 30 left
      expect(other2.status).toBe(409);
      expect(other2.body.error.details).toMatchObject({ reason: 'REFUND_EXCEEDS_PAID', refundableAmount: 30 });
    });

    it('rejects with a required, customer-facing reason', async () => {
      expect((await review(requestId, { status: 'REJECTED' })).status).toBe(422);
      const res = await review(requestId, { status: 'REJECTED', note: 'The product was used' });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ status: 'REJECTED', reviewNote: 'The product was used', approvedAmount: null });
      expect(notificationOf(requestId, 'REFUND_REQUEST_REJECTED').body).toContain('Note from ORE Care: The product was used');
    });

    it('repeating a decision is a no-op (one history row, one notification, one audit row); the opposite decision is a 409', async () => {
      await review(requestId, { status: 'APPROVED', note: 'ok' });
      const again = await review(requestId, { status: 'APPROVED', note: 'ok again' });
      expect(again.status).toBe(200);
      expect(db.state.refundRequestHistory.filter((h) => h.toStatus === 'APPROVED')).toHaveLength(1);
      expect(events(requestId).filter((e) => e === 'REFUND_REQUEST_APPROVED')).toHaveLength(1);
      expect(db.auditLogs.filter((l) => l.action === 'REFUND_REQUEST_APPROVED')).toHaveLength(1);
      const flip = await review(requestId, { status: 'REJECTED', note: 'no' });
      expect(flip.status).toBe(409);
      expect(flip.body.error.details.reason).toBe('REFUND_REQUEST_INVALID_STATE');
    });

    it('two concurrent opposite decisions: exactly one wins', async () => {
      const results = await Promise.all([review(requestId, { status: 'APPROVED' }), review(requestId, { status: 'REJECTED', note: 'No' })]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(db.state.refundRequestHistory.filter((h) => h.fromStatus === 'REQUESTED')).toHaveLength(1);
    });

    it('requires the right permissions', async () => {
      expect((await adm('get', '', undefined, customer.token)).status).toBe(403);
      expect((await adm('patch', `/${requestId}`, { status: 'APPROVED' }, customer.token)).status).toBe(403);
      const viewer = seedUser(db, 'ADMIN');
      db.grants.push({ userId: viewer.id, code: 'ORDERS_VIEW' });
      expect((await adm('get', '', undefined, viewer.token)).status).toBe(200);
      expect((await adm('patch', `/${requestId}`, { status: 'APPROVED' }, viewer.token)).status).toBe(403);
    });

    it('lists and filters requests for the admin, with customer and order context', async () => {
      await ask([{ orderItemId: cleanser, quantity: 1 }]);
      const all = await adm('get', '');
      expect(all.body.data.items).toHaveLength(2);
      expect(all.body.data.pagination).toMatchObject({ total: 2 });
      expect((await adm('get', '?status=APPROVED')).body.data.items).toHaveLength(0);
      expect((await adm('get', `?orderId=${orderId}`)).body.data.items).toHaveLength(2);
      const detail = await adm('get', `/${requestId}`);
      expect(detail.body.data).toMatchObject({ id: requestId, userId: customer.id, attempts: 0, order: { orderNumber: expect.any(String), customerName: 'Sarah Nour', fulfillmentType: 'DELIVERY' } });
    });
  });

  describe('payout processing', () => {
    let requestId: string;
    beforeEach(async () => {
      requestId = (await ask([{ orderItemId: serum, quantity: 1 }])).body.data.id as string;
      await review(requestId, { status: 'APPROVED', note: 'Approved' });
      expect((await inspectAll(requestId)).status).toBe(200);
    });

    it('cannot start before the customer gave payout details; the destination is stored but only ever returned masked', async () => {
      const early = await adm('post', `/${requestId}/process`, {});
      expect(early.status).toBe(409);
      expect(early.body.error.details.reason).toBe('REFUND_PAYOUT_DETAILS_MISSING');
      expect(row(requestId).status).toBe('APPROVED');

      const saved = await payout(orderId, requestId);
      expect(saved.status).toBe(200);
      expect(saved.body.data).toMatchObject({ payoutMethod: 'IBAN', payoutMask: '•••• 7519', awaitingPayoutDetails: false });
      expect(JSON.stringify(saved.body)).not.toContain(IBAN);
      expect(JSON.stringify((await adm('get', `/${requestId}`)).body)).not.toContain(IBAN);
      expect(JSON.stringify((await list()).body)).not.toContain(IBAN);
      expect(row(requestId).payoutDestination).toMatch(/^enc:v1:k1:/); // encrypted at rest
      expect(row(requestId).payoutDestination).not.toContain(IBAN);
      expect((await payout(orderId, requestId, 'x')).status).toBe(422);
      expect((await request(app).put(`/api/orders/${orderId}/refund-requests/${requestId}/payout`).set(auth(other.token)).send({ payoutMethod: 'IBAN', destination: IBAN })).status).toBe(404);
    });

    it('runs processing -> refunded with evidence; a partial refund leaves the payment PAID and clears the destination', async () => {
      await payout(orderId, requestId);
      const started = await adm('post', `/${requestId}/process`, { note: 'We are transferring your money' });
      expect(started.status).toBe(200);
      expect(started.body.data).toMatchObject({ status: 'PROCESSING', attempts: 1, moneyReturned: false });
      expect((await adm('post', `/${requestId}/process`, {})).status).toBe(409); // a second payout can never be claimed
      expect((await payout(orderId, requestId, 'SA0000000000000000000001')).status).toBe(409); // payout details are frozen while processing

      expect((await adm('post', `/${requestId}/result`, { outcome: 'REFUNDED' })).status).toBe(422); // evidence required
      const done = await adm('post', `/${requestId}/result`, { outcome: 'REFUNDED', payoutReference: 'TRX-778899', confirmPayoutCompleted: true, note: 'Sent to your IBAN' });
      expect(done.status).toBe(200);
      expect(done.body.data).toMatchObject({ status: 'REFUNDED', moneyReturned: true, payoutReference: 'TRX-778899', processedAt: expect.any(String) });
      expect(row(requestId).payoutDestination).toBeNull();
      expect(db.state.payments.find((p) => p.orderId === orderId)!.status).toBe('PAID');
      const n = notificationOf(requestId, 'REFUND_REQUEST_REFUNDED');
      expect(n.body).toContain('Your refund of 50.00 SAR');
      expect(n.body).toContain('Note from ORE Care: Sent to your IBAN');
      const customerView = (await list()).body.data.requests[0];
      expect(customerView).toMatchObject({ status: 'REFUNDED', moneyReturned: true, payoutMask: '•••• 7519' });
      expect(customerView).not.toHaveProperty('payoutReference');
      expect(customerView).not.toHaveProperty('lastError');
      expect(customerView).not.toHaveProperty('reviewedBy');
      expect((await adm('post', `/${requestId}/result`, { outcome: 'REFUNDED', payoutReference: 'TRX-2', confirmPayoutCompleted: true })).status).toBe(409); // never recorded twice
      expect(events(requestId)).toEqual(['REFUND_REQUEST_RECEIVED', 'REFUND_REQUEST_APPROVED', 'REFUND_PAYOUT_DETAILS_NEEDED', 'RETURN_ITEMS_INSPECTED', 'REFUND_REQUEST_PROCESSING', 'REFUND_REQUEST_REFUNDED']);
    });

    it('recording a completed payout needs the explicit confirmation, a reference, and is audited without the destination', async () => {
      await payout(orderId, requestId);
      await adm('post', `/${requestId}/process`, {});
      const unconfirmed = await adm('post', `/${requestId}/result`, { outcome: 'REFUNDED', payoutReference: 'TRX-1' });
      expect(unconfirmed.status).toBe(422);
      expect(row(requestId).status).toBe('PROCESSING');
      expect((await adm('post', `/${requestId}/result`, { outcome: 'FAILED', error: 'x', confirmPayoutCompleted: true })).status).toBe(422);
      expect((await adm('post', `/${requestId}/result`, { outcome: 'REFUNDED', payoutReference: 'TRX-1', confirmPayoutCompleted: true })).status).toBe(200);
      const audit = db.auditLogs.find((l) => l.action === 'REFUND_REQUEST_REFUNDED')!;
      expect(audit).toMatchObject({ entityId: requestId, newValue: { payoutReference: 'TRX-1', payoutConfirmed: true } });
      expect(audit.admin).toBeDefined();
      expect(JSON.stringify(db.auditLogs)).not.toContain(IBAN);
      expect(JSON.stringify(db.state.notifications)).not.toContain(IBAN);
    });

    it('a provider failure is recorded, hidden from the customer, retryable, and every attempt is notified once', async () => {
      await payout(orderId, requestId);
      await adm('post', `/${requestId}/process`, {});
      expect((await adm('post', `/${requestId}/result`, { outcome: 'FAILED' })).status).toBe(422); // description required
      const failed = await adm('post', `/${requestId}/result`, { outcome: 'FAILED', error: 'Bank rejected the transfer: closed account', note: 'We will retry shortly' });
      expect(failed.body.data).toMatchObject({ status: 'FAILED', lastError: 'Bank rejected the transfer: closed account', moneyReturned: false });
      const customerView = (await list()).body.data.requests[0];
      expect(customerView.status).toBe('FAILED');
      expect(JSON.stringify(customerView)).not.toContain('closed account');
      expect(notificationOf(requestId, 'REFUND_REQUEST_FAILED').body).toContain('Note from ORE Care: We will retry shortly');
      expect(JSON.stringify(db.state.notifications)).not.toContain('closed account');

      const retry = await adm('post', `/${requestId}/process`, {});
      expect(retry.body.data).toMatchObject({ status: 'PROCESSING', attempts: 2, lastError: null });
      await adm('post', `/${requestId}/result`, { outcome: 'REFUNDED', payoutReference: 'TRX-1', confirmPayoutCompleted: true });
      expect(db.state.notifications.filter((n) => n.data?.refundRequestId === requestId && n.data.event === 'REFUND_REQUEST_PROCESSING')).toHaveLength(2);
      expect(row(requestId).status).toBe('REFUNDED');
    });

    it('an UNKNOWN outcome is never retried blindly, only resolved by recording the verified result', async () => {
      await payout(orderId, requestId);
      await adm('post', `/${requestId}/process`, {});
      const unknown = await adm('post', `/${requestId}/result`, { outcome: 'UNKNOWN', error: 'Timeout talking to the bank' });
      expect(unknown.body.data.status).toBe('UNKNOWN');
      expect((await adm('post', `/${requestId}/process`, {})).status).toBe(409);
      expect((await adm('post', `/${requestId}/result`, { outcome: 'UNKNOWN', error: 'again' })).status).toBe(409);
      expect(notificationOf(requestId, 'REFUND_REQUEST_UNKNOWN').body).toContain('being verified');
      expect((await adm('post', `/${requestId}/result`, { outcome: 'REFUNDED', payoutReference: 'TRX-9', confirmPayoutCompleted: true })).body.data.status).toBe('REFUNDED');
    });

    it('result/process are refused in the wrong state', async () => {
      expect((await adm('post', `/${requestId}/result`, { outcome: 'REFUNDED', payoutReference: 'x1', confirmPayoutCompleted: true })).status).toBe(409); // still APPROVED
      const fresh = (await ask([{ orderItemId: cleanser, quantity: 1 }])).body.data.id;
      await payout(orderId, fresh);
      const refused = await adm('post', `/${fresh}/process`, {}); // not approved yet
      expect(refused.status).toBe(409);
      expect(refused.body.error.details.reason).toBe('REFUND_REQUEST_INVALID_STATE');
      expect(row(fresh).status).toBe('REQUESTED');
    });

    it('concurrent processing claims exactly one payout attempt', async () => {
      await payout(orderId, requestId);
      const results = await Promise.all([1, 2, 3].map(() => adm('post', `/${requestId}/process`, {})));
      expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
      expect(row(requestId).attempts).toBe(1);
    });

    it('the order payment becomes REFUNDED only when the whole paid amount has been paid back', async () => {
      // Whole paid amount refunded: 200 of 200 paid.
      const fresh = seedReceived({ paid: '200.00' }); // paid exactly the goods value
      const full = (await ask([{ orderItemId: fresh.a, quantity: 2 }, { orderItemId: fresh.b, quantity: 1 }], {}, fresh.id)).body.data.id;
      expect((await review(full, { status: 'APPROVED', note: 'Full refund' })).status).toBe(200);
      expect((await inspectAll(full)).status).toBe(200);
      await payout(fresh.id, full);
      await adm('post', `/${full}/process`, {});
      await adm('post', `/${full}/result`, { outcome: 'REFUNDED', payoutReference: 'TRX-FULL', confirmPayoutCompleted: true });
      expect(db.state.payments.find((p) => p.orderId === fresh.id)!.status).toBe('REFUNDED');
      expect((await list(fresh.id)).body.data.eligibility).toMatchObject({ eligible: false, reason: 'REFUND_NOTHING_LEFT' });
      expect((await ask([{ orderItemId: fresh.a, quantity: 1 }], {}, fresh.id)).status).toBe(409);
    });
  });
});
