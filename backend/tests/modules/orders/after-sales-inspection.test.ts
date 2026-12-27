/**
 * Regression tests: return inspection integrity, payout gate and exchange completion (review findings, item 1).
 * Request with lines A and B, 1 unit and 50.00 SAR each, approved for 100.00.
 */
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '@/app.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { JobQueue } from '@/modules/jobs/job-queue.js';

import { addToCart, createInMemoryOrdersPrisma, seedAddress, seedProduct, seedUser } from './orders.test-helpers.js';

describe('after-sales inspection, payout gate and exchange completion', () => {
  let db: ReturnType<typeof createInMemoryOrdersPrisma>;
  let app: ReturnType<typeof createApp>;
  let customer: ReturnType<typeof seedUser>;
  let admin: ReturnType<typeof seedUser>;
  let lineA: string; let lineB: string; let orderId: string;
  let productA: string; let productB: string;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const inspect = (id: string, items: unknown[]) => request(app).post(`/api/orders/admin/refund-requests/${id}/inspection`).set(auth(admin.token)).send({ items });
  const approve = (id: string, extra: object = {}) => request(app).patch(`/api/orders/admin/refund-requests/${id}`).set(auth(admin.token)).send({ status: 'APPROVED', note: 'Reviewed', ...extra });
  const requestRow = (id: string) => db.state.refundRequests.find((r) => r.id === id)!;
  const historyOf = (id: string) => db.state.refundRequestHistory.filter((h) => h.refundRequestId === id);
  const itemRows = (id: string) => db.state.refundRequestItems.filter((i) => i.refundRequestId === id);

  const refundRequest = async (body: object = { items: [{ orderItemId: lineA, quantity: 1 }, { orderItemId: lineB, quantity: 1 }], reasonCode: 'CHANGE_OF_MIND', reason: 'Both items' }) => {
    const res = await request(app).post(`/api/orders/${orderId}/refund-requests`).set(auth(customer.token)).send(body);
    expect(res.status).toBe(201);
    return res.body.data.id as string;
  };
  const exchange = async (items: unknown[]) => {
    const res = await request(app).post(`/api/orders/${orderId}/after-sales/requests`).set(auth(customer.token))
      .send({ type: 'EXCHANGE', reasonCode: 'CHANGE_OF_MIND', reason: 'Other shade', items });
    expect(res.status).toBe(201);
    return res.body.data.id as string;
  };

  beforeEach(async () => {
    db = createInMemoryOrdersPrisma();
    customer = seedUser(db, 'CUSTOMER'); admin = seedUser(db, 'SUPER_ADMIN');
    productA = seedProduct(db, { price: '50.00', stock: 10, name: 'A' });
    productB = seedProduct(db, { price: '50.00', stock: 10, name: 'B' });
    const addressId = seedAddress(db, customer.id);
    const database = db as unknown as PrismaClient;
    app = createApp({ config: env, appInfo, prisma: database, orderIntegration: { async confirm() {}, async ensureShipment() {} }, jobs: new JobQueue(database) });
    addToCart(db, customer.id, productA, 1); addToCart(db, customer.id, productB, 1);
    const placed = await request(app).post('/api/orders').set(auth(customer.token)).send({ addressId });
    orderId = placed.body.data.id;
    // Delivered and paid (COD collected), received just now.
    Object.assign(db.state.orders[0]!, { status: 'DELIVERED', receivedAt: new Date(), completedAt: new Date(), autoCompleteDueAt: new Date(Date.now() + 86_400_000) });
    Object.assign(db.state.payments[0]!, { status: 'PAID', paidAt: new Date() });
    [lineA, lineB] = [db.state.orderItems.find((i) => i.productId === productA)!.id, db.state.orderItems.find((i) => i.productId === productB)!.id];
  });

  describe('inspection line set', () => {
    it('rejects a duplicated line [A, A] before any write (it would otherwise approve 100.00 without B)', async () => {
      const id = await refundRequest();
      expect((await approve(id)).status).toBe(200);
      const res = await inspect(id, [
        { orderItemId: lineA, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' },
        { orderItemId: lineA, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' },
      ]);
      expect(res.status).toBe(422);
      expect(requestRow(id)).toMatchObject({ inspectedAt: null, approvedAmount: '100.00' });
      expect(itemRows(id).every((i) => i.receivedQuantity === null)).toBe(true);
      expect(historyOf(id)).toHaveLength(2); // REQUESTED + APPROVED only
    });

    it.each([
      ['an omitted line', () => [{ orderItemId: lineA, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }]],
      ['an unknown line', () => [{ orderItemId: lineA, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }, { orderItemId: '01a2b3c4-0000-7000-8000-000000000000', receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }]],
      ['an extra line', () => [{ orderItemId: lineA, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }, { orderItemId: lineB, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }, { orderItemId: lineB, receivedQuantity: 0, inspectionOutcome: 'NOT_RECEIVED' }]],
      ['more units than requested', () => [{ orderItemId: lineA, receivedQuantity: 2, inspectionOutcome: 'RESELLABLE' }, { orderItemId: lineB, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }]],
      ['a received outcome with 0 units', () => [{ orderItemId: lineA, receivedQuantity: 0, inspectionOutcome: 'RESELLABLE' }, { orderItemId: lineB, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }]],
      ['NOT_RECEIVED with units', () => [{ orderItemId: lineA, receivedQuantity: 1, inspectionOutcome: 'NOT_RECEIVED' }, { orderItemId: lineB, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }]],
    ])('rejects %s with 422 and writes nothing', async (_label, items) => {
      const id = await refundRequest();
      await approve(id);
      expect((await inspect(id, items())).status).toBe(422);
      expect(requestRow(id).inspectedAt ?? null).toBeNull();
      expect(itemRows(id).every((i) => i.receivedQuantity === null)).toBe(true);
    });

    it.each([['A then B', true], ['B then A', false]])('accepts the exact set in either order (%s)', async (_label, aFirst) => {
      const id = await refundRequest();
      await approve(id);
      const a = { orderItemId: lineA, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' };
      const b = { orderItemId: lineB, receivedQuantity: 1, inspectionOutcome: 'OPENED' };
      const res = await inspect(id, aFirst ? [a, b] : [b, a]);
      expect(res.status).toBe(200);
      expect(requestRow(id)).toMatchObject({ approvedAmount: '100.00', inspectedAt: expect.any(Date) });
      expect(itemRows(id).find((i) => i.orderItemId === lineB)).toMatchObject({ receivedQuantity: 1, restockQuantity: 0 });
    });

    it('A received and B NOT_RECEIVED caps the refund at 50.00', async () => {
      const id = await refundRequest();
      await approve(id);
      const res = await inspect(id, [{ orderItemId: lineA, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }, { orderItemId: lineB, receivedQuantity: 0, inspectionOutcome: 'NOT_RECEIVED' }]);
      expect(res.status).toBe(200);
      expect(requestRow(id).approvedAmount).toBe('50.00');
    });

    it('nothing received: 0.00, flagged for manual review, and no payout can start', async () => {
      const id = await refundRequest();
      await approve(id);
      await request(app).put(`/api/orders/${orderId}/refund-requests/${id}/payout`).set(auth(customer.token)).send({ payoutMethod: 'IBAN', destination: 'SA0380000000608010167519' });
      const res = await inspect(id, [{ orderItemId: lineA, receivedQuantity: 0, inspectionOutcome: 'NOT_RECEIVED' }, { orderItemId: lineB, receivedQuantity: 0, inspectionOutcome: 'NOT_RECEIVED' }]);
      expect(res.status).toBe(200);
      expect(requestRow(id)).toMatchObject({ approvedAmount: '0.00', reviewRequired: true });
      expect(requestRow(id).reviewReasons).toContain('NO_UNITS_RECEIVED');
      expect((await request(app).post(`/api/orders/admin/refund-requests/${id}/process`).set(auth(admin.token)).send({})).status).toBe(409);
    });
  });

  describe('concurrency', () => {
    it('two simultaneous inspections: one effective change, no loser writes, one history row and one notification', async () => {
      const id = await refundRequest();
      await approve(id);
      const first = [{ orderItemId: lineA, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }, { orderItemId: lineB, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }];
      const second = [{ orderItemId: lineA, receivedQuantity: 0, inspectionOutcome: 'NOT_RECEIVED' }, { orderItemId: lineB, receivedQuantity: 0, inspectionOutcome: 'NOT_RECEIVED' }];
      // Barrier: both requests read the request before either writes (the interleaving InnoDB allows without a lock).
      const realFind = db.refundRequest.findUnique.getMockImplementation()!;
      let waiting: Array<() => void> = [];
      let reads = 0;
      db.refundRequest.findUnique.mockImplementation(async (args: { where: { id: string } }) => {
        const result = await realFind(args);
        if (args.where.id === id && reads < 2) {
          reads += 1;
          if (reads < 2) await new Promise<void>((resolve) => waiting.push(resolve));
          else { waiting.forEach((resolve) => resolve()); waiting = []; }
        }
        return result;
      });
      const results = await Promise.all([inspect(id, first), inspect(id, second)]);
      db.refundRequest.findUnique.mockImplementation(realFind);
      expect(reads).toBe(2);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      const winnerIsFirst = results[0]!.status === 200;
      expect(requestRow(id).approvedAmount).toBe(winnerIsFirst ? '100.00' : '0.00');
      // The loser wrote nothing: every line still carries the winner's quantities.
      expect(itemRows(id).every((i) => i.receivedQuantity === (winnerIsFirst ? 1 : 0))).toBe(true);
      expect(historyOf(id)).toHaveLength(3);
      expect(db.state.statusHistory.filter((h) => h.dedupeKey === `after-sales:${id}:INSPECTED`)).toHaveLength(1);
      expect(db.state.notifications.filter((n) => n.data?.event === 'RETURN_ITEMS_INSPECTED')).toHaveLength(1);
    });

    it('a history failure rolls the inspection back entirely', async () => {
      const id = await refundRequest();
      await approve(id);
      const original = db.refundRequestHistory.create.getMockImplementation()!;
      db.refundRequestHistory.create.mockImplementationOnce(async () => { throw new Error('history store down'); });
      const res = await inspect(id, [{ orderItemId: lineA, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }, { orderItemId: lineB, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }]);
      expect(res.status).toBe(500);
      db.refundRequestHistory.create.mockImplementation(original);
      expect(requestRow(id).inspectedAt ?? null).toBeNull();
      expect(itemRows(id).every((i) => i.receivedQuantity === null)).toBe(true);
    });
  });

  describe('payout gate', () => {
    const payoutDetails = (id: string) => request(app).put(`/api/orders/${orderId}/refund-requests/${id}/payout`).set(auth(customer.token))
      .send({ payoutMethod: 'IBAN', destination: 'SA0380000000608010167519' });

    it('refuses a payout of a returned-goods refund before inspection, also on retry, then allows it after', async () => {
      const id = await refundRequest();
      await approve(id);
      await payoutDetails(id);
      const early = await request(app).post(`/api/orders/admin/refund-requests/${id}/process`).set(auth(admin.token)).send({});
      expect(early.status).toBe(409);
      expect(early.body.error.details.reason).toBe('RETURN_NOT_INSPECTED');
      expect(requestRow(id).status).toBe('APPROVED');
      await inspect(id, [{ orderItemId: lineA, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }, { orderItemId: lineB, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }]);
      expect((await request(app).post(`/api/orders/admin/refund-requests/${id}/process`).set(auth(admin.token)).send({})).status).toBe(200);
    });

    it('inspection racing a payout: the payout can only start after the inspection committed', async () => {
      const id = await refundRequest();
      await approve(id);
      await payoutDetails(id);
      const [inspection, payout] = await Promise.all([
        inspect(id, [{ orderItemId: lineA, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }, { orderItemId: lineB, receivedQuantity: 0, inspectionOutcome: 'NOT_RECEIVED' }]),
        request(app).post(`/api/orders/admin/refund-requests/${id}/process`).set(auth(admin.token)).send({}),
      ]);
      expect(inspection.status).toBe(200);
      if (payout.status === 200) expect(requestRow(id)).toMatchObject({ status: 'PROCESSING', approvedAmount: '50.00' });
      else expect(requestRow(id)).toMatchObject({ status: 'APPROVED', approvedAmount: '50.00' });
    });
  });

  describe('exchange completion', () => {
    it('does not complete an exchange when nothing was received (manual review instead)', async () => {
      const id = await exchange([{ orderItemId: lineA, quantity: 1 }]);
      await approve(id);
      await inspect(id, [{ orderItemId: lineA, receivedQuantity: 0, inspectionOutcome: 'NOT_RECEIVED' }]);
      const res = await request(app).post(`/api/orders/admin/refund-requests/${id}/exchange/complete`).set(auth(admin.token)).send({});
      expect(res.status).toBe(409);
      expect(res.body.error.details.reason).toBe('NOTHING_RECEIVED');
      expect(requestRow(id).status).toBe('APPROVED');
    });

    it('checks replacement stock aggregated per replacement product across lines', async () => {
      const replacement = seedProduct(db, { price: '50.00', stock: 2, name: 'R' });
      const id = await exchange([{ orderItemId: lineA, quantity: 1, replacementProductId: replacement }, { orderItemId: lineB, quantity: 1, replacementProductId: replacement }]);
      await approve(id);
      await inspect(id, [{ orderItemId: lineA, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }, { orderItemId: lineB, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }]);
      db.state.inventories.find((inv) => inv.productId === replacement)!.erpAvailable = 1; // only one unit left for two lines
      const res = await request(app).post(`/api/orders/admin/refund-requests/${id}/exchange/complete`).set(auth(admin.token)).send({});
      expect(res.status).toBe(409);
      expect(res.body.error.details.reason).toBe('REPLACEMENT_UNAVAILABLE');
    });

    it('requires a pending price difference to be recorded as settled before completion (never settled automatically)', async () => {
      const pricier = seedProduct(db, { price: '80.00', stock: 5, name: 'P' });
      const id = await exchange([{ orderItemId: lineA, quantity: 1, replacementProductId: pricier }]);
      await approve(id);
      await inspect(id, [{ orderItemId: lineA, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }]);
      const blocked = await request(app).post(`/api/orders/admin/refund-requests/${id}/exchange/complete`).set(auth(admin.token)).send({});
      expect(blocked.status).toBe(409);
      expect(blocked.body.error.details.reason).toBe('PRICE_DIFFERENCE_NOT_SETTLED');
      await request(app).post(`/api/orders/admin/refund-requests/${id}/price-difference/settle`).set(auth(admin.token)).send({ reference: 'CASH-REF-1' });
      expect((await request(app).post(`/api/orders/admin/refund-requests/${id}/exchange/complete`).set(auth(admin.token)).send({})).status).toBe(200);
      expect(requestRow(id).status).toBe('EXCHANGED');
    });
  });

  it('a delay cancellation (no goods to return) is never gated by inspection', async () => {
    // Guard cited: a CANCELLATION request has no lines to inspect (recordInspection refuses it) and an unpaid COD order claims 0.
    Object.assign(db.state.orders[0]!, { status: 'OUT_FOR_DELIVERY', receivedAt: null });
    Object.assign(db.state.payments[0]!, { status: 'PENDING', paidAt: null });
    db.state.statusHistory.filter((h) => h.toStatus === 'PENDING').forEach((h) => { h.createdAt = new Date(Date.now() - 40 * 86_400_000); });
    db.state.statusHistory.push({ id: 'h-conf', orderId, fromStatus: 'PENDING', toStatus: 'CONFIRMED', createdAt: new Date(Date.now() - 30 * 86_400_000) });
    const res = await request(app).post(`/api/orders/${orderId}/after-sales/requests`).set(auth(customer.token)).send({ type: 'CANCELLATION', reason: 'Not delivered for a month' });
    expect(res.status).toBe(201);
    expect(res.body.data.requestedAmount).toBe(0);
    expect((await inspect(res.body.data.id, [{ orderItemId: lineA, receivedQuantity: 0, inspectionOutcome: 'NOT_RECEIVED' }])).status).toBe(409);
  });
});
