import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '@/app.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';

import { createInMemoryOrdersPrisma, type MockPrisma, seedUser } from './orders.test-helpers.js';

const K1 = '0190a1b2-0000-7000-8000-00000000000a';
const K2 = '0190a1b2-0000-7000-8000-00000000000b';
const K3 = '0190a1b2-0000-7000-8000-00000000000c';

describe('Return and refund workflow', () => {
  let app: Express;
  let db: MockPrisma;
  let customer: { id: string; token: string };
  let other: { id: string; token: string };
  let admin: { id: string; token: string };
  let orderId: string;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const body = (extra: Record<string, unknown> = {}) => ({ reasonCode: 'DEFECTIVE', reason: 'Pump does not work', ...extra });
  const seedDelivered = (userId = customer.id, paymentStatus = 'PAID'): string => {
    const id = generateUuidV7();
    const now = new Date();
    db.state.orders.push({ id, orderNumber: `ORE-${id.slice(-6)}`, userId, status: 'DELIVERED', currency: 'SAR', totalAmount: '300.00', completedAt: now, placedAt: now, createdAt: now });
    db.state.shipments.push({ id: generateUuidV7(), orderId: id, operationStatus: 'SUCCEEDED', externalId: 'pkg-1', barcode: null, invoice: null });
    db.state.payments.push({ id: generateUuidV7(), orderId: id, method: 'CASH_ON_DELIVERY', status: paymentStatus, amount: '300.00', createdAt: now });
    return id;
  };
  const ask = (id = orderId, token = customer.token, extra: Record<string, unknown> = {}, key?: string) => {
    const req = request(app).post(`/api/v1/orders/${id}/returns`).set(auth(token));
    if (key) req.set('Idempotency-Key', key);
    return req.send(body(extra));
  };
  const retId = async () => (await ask()).body.data.id as string;
  const adm = (method: 'post' | 'patch' | 'get' | 'put', path: string, payload?: Record<string, unknown>, token = admin.token) => {
    const req = request(app)[method](`/api/v1/orders/admin/${path}`).set(auth(token));
    return payload ? req.send(payload) : req;
  };
  const review = (id: string, payload: Record<string, unknown> = { status: 'APPROVED' }) => adm('patch', `return-requests/${id}`, payload);
  const progress = (id: string, payload: Record<string, unknown>) => adm('patch', `return-requests/${id}/status`, payload);
  const refundOf = () => db.state.refunds[0]!;
  /** Drives a return to RETURNED. */
  const returned = async (reasonCode = 'DEFECTIVE') => {
    const id = (await ask(orderId, customer.token, { reasonCode })).body.data.id as string;
    expect((await review(id, { status: 'APPROVED', policyConfirmed: true })).status).toBe(200);
    expect((await progress(id, { status: 'RETURN_IN_PROGRESS' })).status).toBe(200);
    expect((await progress(id, { status: 'RETURNED', restock: true })).status).toBe(200);
    return id;
  };
  const refund = (id: string, amount = 250) => adm('post', `return-requests/${id}/refund`, { amount });
  const toPending = async (id: string) => {
    await request(app).put(`/api/v1/orders/${orderId}/refund/payout`).set(auth(customer.token)).send({ payoutMethod: 'IBAN', destination: 'SA0380000000608010167519' });
    return id;
  };

  beforeEach(() => {
    db = createInMemoryOrdersPrisma();
    app = createApp({ config: env, appInfo, prisma: db as unknown as PrismaClient, orderIntegration: { async confirm() {}, async ensureShipment() {} } });
    customer = seedUser(db, 'CUSTOMER', 'Sarah Nour');
    other = seedUser(db, 'CUSTOMER', 'Ahmed Ali');
    admin = seedUser(db, 'SUPER_ADMIN');
    orderId = seedDelivered();
  });

  describe('customer request', () => {
    it('creates a PENDING return with history, bearer and policy flags; no refund yet', async () => {
      const res = await ask();
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ status: 'PENDING', reasonCode: 'DEFECTIVE', resolution: 'REFUND', shippingBearer: 'STORE', refund: null });
      expect(db.state.returnHistory).toEqual([expect.objectContaining({ fromStatus: null, toStatus: 'PENDING', changedBy: customer.id })]);
      expect(db.state.refunds).toHaveLength(0);
      expect(db.state.returns[0]!.policyFlags).toMatchObject({ returnWindow: 'UNRESOLVED_POLICY_CONFLICT' });
    });
    it('change of mind: customer pays shipping', async () => {
      expect((await ask(orderId, customer.token, { reasonCode: 'CHANGE_OF_MIND' })).body.data.shippingBearer).toBe('CUSTOMER');
    });
    it('rejects a foreign order (404), unauthenticated (401), admin (403)', async () => {
      expect((await ask(orderId, other.token)).status).toBe(404);
      expect((await request(app).post(`/api/v1/orders/${orderId}/returns`).send(body())).status).toBe(401);
      expect((await ask(orderId, admin.token)).status).toBe(403);
      expect(db.state.returns).toHaveLength(0);
    });
    it.each([
      [{ status: 'APPROVED' }], [{ refundAmount: 1 }], [{ paymentMethod: 'X' }], [{ changedBy: 'x' }], [{ userId: 'x' }], [{ reasonCode: 'NOPE' }], [{ reason: 'x' }], [{ resolution: 'CASH' }],
    ])('strict validation rejects %j with 422', async (extra) => {
      expect((await ask(orderId, customer.token, extra)).status).toBe(422);
      expect(db.state.returns).toHaveLength(0);
    });
    it('requires a delivered order', async () => {
      db.state.orders[0]!.status = 'PREPARING';
      expect((await ask()).status).toBe(409);
    });
    it('requires a successful original shipment', async () => {
      db.state.shipments[0]!.operationStatus = 'FAILED';
      expect((await ask()).status).toBe(409);
    });
    it('one return per order: second is 409 RETURN_ALREADY_REQUESTED', async () => {
      await ask();
      const res = await ask();
      expect(res.status).toBe(409);
      expect(res.body.error.details.reason).toBe('RETURN_ALREADY_REQUESTED');
      expect(db.state.returns).toHaveLength(1);
      expect(db.state.returnHistory).toHaveLength(1);
    });
    it('two simultaneous requests create exactly one return', async () => {
      const results = await Promise.all([ask(), ask(), ask()]);
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(2);
      expect(db.state.returns).toHaveLength(1);
      expect(db.state.returnHistory).toHaveLength(1);
    });
    it('Idempotency-Key replays the same return; a different payload is a conflict', async () => {
      const first = await ask(orderId, customer.token, {}, K1);
      const again = await ask(orderId, customer.token, {}, K1);
      expect(first.status).toBe(201);
      expect(again.status).toBe(200);
      expect(again.headers['idempotency-replayed']).toBe('true');
      expect(again.body.data.id).toBe(first.body.data.id);
      expect(db.state.returns).toHaveLength(1);
      expect((await ask(orderId, customer.token, { reason: 'Something else' }, K1)).status).toBe(409);
    });
    it('concurrent same-key requests: one return', async () => {
      const results = await Promise.all([1, 2, 3].map(() => ask(orderId, customer.token, {}, K2)));
      expect(results.every((r) => [200, 201].includes(r.status))).toBe(true);
      expect(new Set(results.map((r) => r.body.data.id)).size).toBe(1);
      expect(db.state.returns).toHaveLength(1);
    });
    it('GET own return: owner only, no admin ids or policy internals', async () => {
      const id = await retId();
      const res = await request(app).get(`/api/v1/orders/${orderId}/returns`).set(auth(customer.token));
      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(id);
      expect(JSON.stringify(res.body)).not.toMatch(/policyFlags|reviewedBy|changedBy|shipmentId/);
      expect((await request(app).get(`/api/v1/orders/${orderId}/returns`).set(auth(other.token))).status).toBe(404);
    });
    it('rolls back everything when the history insert fails', async () => {
      const original = db.returnStatusHistory.create.getMockImplementation()!;
      db.returnStatusHistory.create.mockImplementationOnce(async () => { throw new Error('boom'); });
      const res = await ask(orderId, customer.token, {}, K3);
      expect(res.status).toBe(500);
      expect(db.state.returns).toHaveLength(0);
      expect(db.state.idempotencyRecords).toHaveLength(0);
      db.returnStatusHistory.create.mockImplementation(original);
      expect((await ask(orderId, customer.token, {}, K3)).status).toBe(201);
    });
  });

  describe('admin review and state machine', () => {
    it('non-admin cannot list or review; admin lists with pagination and filter', async () => {
      const id = await retId();
      expect((await request(app).get('/api/v1/orders/admin/return-requests').set(auth(customer.token))).status).toBe(403);
      expect((await review(id, { status: 'APPROVED' })).status).toBe(200);
      const list = await adm('get', 'return-requests?status=APPROVED&limit=5');
      expect(list.body.data.items).toHaveLength(1);
      expect(list.body.data.pagination).toMatchObject({ page: 1, limit: 5, total: 1 });
      expect((await adm('get', 'return-requests?status=PENDING')).body.data.items).toHaveLength(0);
      expect((await adm('get', 'return-requests?status=BOGUS')).status).toBe(422);
    });
    it('approves with exactly one history row and one notification; repeating is safe', async () => {
      const id = await retId();
      expect((await review(id)).status).toBe(200);
      expect((await review(id)).status).toBe(200);
      expect(db.state.returnHistory.filter((h) => h.toStatus === 'APPROVED')).toHaveLength(1);
      expect(db.state.returns[0]).toMatchObject({ reviewedBy: admin.id, status: 'APPROVED' });
      expect(db.state.notifications.filter((n) => n.data?.event === 'RETURN_APPROVED')).toHaveLength(1);
    });
    it('reject requires a reason; approve after reject is 409', async () => {
      const id = await retId();
      expect((await review(id, { status: 'REJECTED' })).status).toBe(422);
      expect((await review(id, { status: 'REJECTED', note: 'Opened product' })).status).toBe(200);
      const res = await review(id, { status: 'APPROVED' });
      expect(res.status).toBe(409);
      expect(res.body.error.details.reason).toBe('RETURN_INVALID_TRANSITION');
      expect(db.state.returnHistory).toHaveLength(2);
    });
    it('change-of-mind approval needs policyConfirmed (policy 1.2 personal-care exclusion is not decided by the code)', async () => {
      const id = (await ask(orderId, customer.token, { reasonCode: 'CHANGE_OF_MIND' })).body.data.id;
      const res = await review(id);
      expect(res.status).toBe(409);
      expect(res.body.error.details.reason).toBe('RETURN_POLICY_CONFIRMATION_REQUIRED');
      expect((await review(id, { status: 'APPROVED', policyConfirmed: true })).status).toBe(200);
    });
    it('approval vs rejection race: one winner, one history row', async () => {
      const id = await retId();
      const results = await Promise.all([review(id), review(id, { status: 'REJECTED', note: 'No' })]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(db.state.returnHistory.filter((h) => h.fromStatus === 'PENDING')).toHaveLength(1);
    });
    it('two concurrent approvals: both succeed, one history row, one notification', async () => {
      const id = await retId();
      const results = await Promise.all([review(id), review(id)]);
      expect(results.every((r) => r.status === 200)).toBe(true);
      expect(db.state.returnHistory.filter((h) => h.toStatus === 'APPROVED')).toHaveLength(1);
      expect(db.state.notifications.filter((n) => n.data?.event === 'RETURN_APPROVED')).toHaveLength(1);
    });
    describe('review audit: exactly one audit row per effective decision', () => {
      const audits = (action: string) => db.auditLogs.filter((l) => l.action === action);
      const REJECT = { status: 'REJECTED', note: 'Opened product' };
      const events = (event: string) => db.state.notifications.filter((n) => n.data?.event === event);

      it.each([
        ['APPROVED', { status: 'APPROVED' }, 'RETURN_APPROVED'],
        ['REJECTED', REJECT, 'RETURN_REJECTED'],
      ])('first %s: one transition, one history row, one notification, one audit row', async (status, payload, event) => {
        const id = await retId();
        expect((await review(id, payload)).status).toBe(200);
        expect(db.state.returnHistory.filter((h) => h.toStatus === status)).toHaveLength(1);
        expect(events(event)).toHaveLength(1);
        expect(audits(`RETURN_${status}`)).toHaveLength(1);
        expect(audits(`RETURN_${status}`)[0]).toMatchObject({ entityId: id, admin: { connect: { id: admin.id } } });
      });

      it.each([
        ['APPROVED', { status: 'APPROVED' }, 'RETURN_APPROVED'],
        ['REJECTED', REJECT, 'RETURN_REJECTED'],
      ])('sequential repeated %s: 200 no-op, no new history, notification or audit', async (status, payload, event) => {
        const id = await retId();
        const first = await review(id, payload);
        const second = await review(id, payload);
        expect([first.status, second.status]).toEqual([200, 200]);
        expect(second.body.data.status).toBe(status);
        expect(second.body).not.toHaveProperty('changed');
        expect(second.body.data).not.toHaveProperty('changed');
        expect(db.state.returns[0]!.status).toBe(status);
        expect(db.state.returnHistory.filter((h) => h.toStatus === status)).toHaveLength(1);
        expect(events(event)).toHaveLength(1);
        expect(audits(`RETURN_${status}`)).toHaveLength(1);
      });

      it.each([
        ['APPROVED', { status: 'APPROVED' }, 'RETURN_APPROVED'],
        ['REJECTED', REJECT, 'RETURN_REJECTED'],
      ])('5 concurrent identical %s: one transition, one notification, one audit row', async (status, payload, event) => {
        const id = await retId();
        const results = await Promise.all(Array.from({ length: 5 }, () => review(id, payload)));
        expect(results.every((r) => r.status === 200)).toBe(true);
        expect(db.state.returnHistory.filter((h) => h.toStatus === status)).toHaveLength(1);
        expect(events(event)).toHaveLength(1);
        expect(audits(`RETURN_${status}`)).toHaveLength(1);
      });

      it('opposite decision after the first is 409 and writes no audit, history or notification', async () => {
        const id = await retId();
        await review(id);
        const res = await review(id, REJECT);
        expect(res.status).toBe(409);
        expect(res.body.error.details.reason).toBe('RETURN_INVALID_TRANSITION');
        expect(audits('RETURN_REJECTED')).toHaveLength(0);
        expect(audits('RETURN_APPROVED')).toHaveLength(1);
        expect(db.state.returnHistory).toHaveLength(2);
        expect(events('RETURN_REJECTED')).toHaveLength(0);
      });

      it('mixed concurrent APPROVE/REJECT: one winner, loser audits nothing, invariant holds', async () => {
        const id = await retId();
        const results = await Promise.all(Array.from({ length: 6 }, (_, i) => (i % 2 ? review(id, REJECT) : review(id))));
        const winner = db.state.returns[0]!.status as 'APPROVED' | 'REJECTED';
        const loser = winner === 'APPROVED' ? 'REJECTED' : 'APPROVED';
        expect(results.every((r) => [200, 409].includes(r.status))).toBe(true);
        expect(results.filter((r) => r.status === 409).every((r) => r.body.error.details.reason === 'RETURN_INVALID_TRANSITION')).toBe(true);
        expect(db.state.returnHistory.filter((h) => h.fromStatus === 'PENDING')).toHaveLength(1);
        expect(audits(`RETURN_${winner}`)).toHaveLength(1);
        expect(audits(`RETURN_${loser}`)).toHaveLength(0);
        expect(db.state.notifications).toHaveLength(1);
        // invariant: at most one RETURN_APPROVED / RETURN_REJECTED audit row per return
        for (const action of ['RETURN_APPROVED', 'RETURN_REJECTED']) expect(audits(action).filter((l) => l.entityId === id).length).toBeLessThanOrEqual(1);
      });
    });
    it('invalid jumps are 409 and change nothing', async () => {
      const id = await retId();
      for (const status of ['RETURN_IN_PROGRESS', 'RETURNED', 'COMPLETED']) {
        expect((await progress(id, { status })).status).toBe(409);
      }
      expect(db.state.returnHistory).toHaveLength(1);
      expect((await progress(id, { status: 'REFUNDED' })).status).toBe(422);
    });
    it('RETURNED records restock intent only; inventory, loyalty and coupons are untouched', async () => {
      const id = await returned();
      expect(db.state.returns[0]).toMatchObject({ status: 'RETURNED', restockRequested: true, restockRecordedAt: null });
      expect(db.state.returns[0]!.returnedAt).toBeInstanceOf(Date);
      expect(db.state.movements).toHaveLength(0);
      expect(db.state.loyaltyTransactions).toHaveLength(0);
      expect(db.state.notifications.filter((n) => n.data?.event === 'RETURN_RECEIVED')).toHaveLength(1);
      expect(id).toBeTruthy();
    });
    it('shipment initiation is 503 while the provider contract is missing and leaves APPROVED intact', async () => {
      const id = await retId(); await review(id);
      expect((await adm('post', `return-requests/${id}/shipment`)).status).toBe(503);
      expect(db.state.returns[0]!.status).toBe('APPROVED');
    });
    it('writes one audit entry per admin action', async () => {
      const id = await retId(); await review(id);
      expect(db.auditLogs.map((l) => l.action)).toContain('RETURN_APPROVED');
    });
  });

  describe('refund', () => {
    it('is never created by the request or approval', async () => {
      const id = await retId(); await review(id);
      expect(db.state.refunds).toHaveLength(0);
      expect(id).toBeTruthy();
    });
    it('is refused before RETURNED, for REPLACEMENT, and for unpaid orders', async () => {
      const id = await retId(); await review(id);
      expect((await refund(id)).status).toBe(409);
      expect(db.state.refunds).toHaveLength(0);
    });
    it('rejects replacement resolution refunds', async () => {
      const id = (await ask(orderId, customer.token, { resolution: 'REPLACEMENT' })).body.data.id;
      await review(id); await progress(id, { status: 'RETURN_IN_PROGRESS' }); await progress(id, { status: 'RETURNED' });
      const res = await refund(id);
      expect(res.status).toBe(409);
      expect(res.body.error.details.reason).toBe('REFUND_NOT_ALLOWED');
      expect((await progress(id, { status: 'COMPLETED' })).status).toBe(200);
    });
    it('rejects amounts above the paid amount, zero, negative, and too many decimals', async () => {
      const id = await returned();
      expect((await refund(id, 300.01)).status).toBe(409);
      expect((await refund(id, 0)).status).toBe(422);
      expect((await refund(id, -5)).status).toBe(422);
      expect((await refund(id, 1.234)).status).toBe(422);
      expect(db.state.refunds).toHaveLength(0);
    });
    it('rejects when nothing was paid', async () => {
      db.state.payments[0]!.status = 'PENDING';
      const id = await returned();
      expect((await refund(id)).status).toBe(409);
    });
    it('COD refund starts AWAITING_PAYOUT_DETAILS, moves the return to REFUND_PENDING with one history row and notifies', async () => {
      const id = await returned();
      const res = await refund(id, 250);
      expect(res.status).toBe(201);
      expect(refundOf()).toMatchObject({ status: 'AWAITING_PAYOUT_DETAILS', source: 'RETURN', returnRequestId: id, orderId, method: 'CASH_ON_DELIVERY', amount: '250.00', requestedBy: admin.id });
      expect(db.state.returns[0]!.status).toBe('REFUND_PENDING');
      expect(db.state.returnHistory.filter((h) => h.toStatus === 'REFUND_PENDING')).toHaveLength(1);
      expect(db.state.notifications.filter((n) => n.data?.event === 'REFUND_PAYOUT_DETAILS_NEEDED')).toHaveLength(1);
      expect(db.state.payments[0]!.status).toBe('PAID');
    });
    it('two simultaneous refund creations: one refund', async () => {
      const id = await returned();
      const results = await Promise.all([refund(id), refund(id)]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(db.state.refunds).toHaveLength(1);
    });
    it('completion vs refund creation: no completion before the refund is paid', async () => {
      const id = await returned();
      const results = await Promise.all([refund(id), progress(id, { status: 'COMPLETED' })]);
      expect(results[1].status).toBe(409);
      expect(db.state.returns[0]!.status).toBe('REFUND_PENDING');
    });
    it('customer payout details: own refund only, destination never exposed', async () => {
      const id = await returned(); await refund(id);
      const dest = 'SA0380000000608010167519';
      expect((await request(app).put(`/api/v1/orders/${orderId}/refund/payout`).set(auth(other.token)).send({ payoutMethod: 'IBAN', destination: dest })).status).toBe(404);
      const res = await request(app).put(`/api/v1/orders/${orderId}/refund/payout`).set(auth(customer.token)).send({ payoutMethod: 'IBAN', destination: dest });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ status: 'PENDING', payoutMask: '•••• 7519' });
      expect(JSON.stringify(res.body)).not.toContain(dest);
      const detail = await adm('get', `refunds/${refundOf().id}`);
      expect(JSON.stringify(detail.body)).not.toContain(dest);
      expect(JSON.stringify((await adm('get', 'refunds')).body)).not.toContain(dest);
      expect(JSON.stringify((await request(app).get(`/api/v1/orders/${orderId}/returns`).set(auth(customer.token))).body)).not.toContain(dest);
      expect(JSON.stringify(db.auditLogs)).not.toContain(dest);
      expect((await request(app).put(`/api/v1/orders/${orderId}/refund/payout`).set(auth(customer.token)).send({ payoutMethod: 'IBAN', destination: dest, status: 'SUCCEEDED' })).status).toBe(422);
    });
    it('cannot be processed without payout details', async () => {
      const id = await returned(); await refund(id);
      const res = await adm('post', `refunds/${refundOf().id}/process`);
      expect(res.status).toBe(409);
      expect(refundOf().attempts).toBe(0);
    });
    it('full lifecycle: process once, record success -> REFUNDED, payment REFUNDED, destination cleared, completion', async () => {
      const id = await toPending(await (async () => { const r = await returned(); await refund(r); return r; })());
      const rid = refundOf().id as string;
      const results = await Promise.all([adm('post', `refunds/${rid}/process`), adm('post', `refunds/${rid}/process`)]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(refundOf()).toMatchObject({ status: 'PROCESSING', attempts: 1 });
      expect((await adm('post', `refunds/${rid}/result`, { outcome: 'SUCCEEDED' })).status).toBe(422);
      const ok = await adm('post', `refunds/${rid}/result`, { outcome: 'SUCCEEDED', payoutReference: 'BANK-123' });
      expect(ok.status).toBe(200);
      expect(refundOf()).toMatchObject({ status: 'SUCCEEDED', payoutDestination: null, payoutReference: 'BANK-123', processedBy: admin.id });
      expect(db.state.returns[0]!.status).toBe('REFUNDED');
      expect(db.state.payments[0]!.status).toBe('REFUNDED');
      expect(db.state.notifications.filter((n) => n.data?.event === 'REFUND_SUCCEEDED')).toHaveLength(1);
      expect((await adm('post', `refunds/${rid}/result`, { outcome: 'SUCCEEDED', payoutReference: 'BANK-123' })).status).toBe(409);
      expect((await progress(id, { status: 'COMPLETED' })).status).toBe(200);
      expect(db.state.returnHistory.map((h) => h.toStatus)).toEqual(['PENDING', 'APPROVED', 'RETURN_IN_PROGRESS', 'RETURNED', 'REFUND_PENDING', 'REFUNDED', 'COMPLETED']);
      expect(db.state.movements).toHaveLength(0);
    });
    it('FAILED can be retried; UNKNOWN is never retried, only reconciled', async () => {
      await toPending(await (async () => { const r = await returned(); await refund(r); return r; })());
      const rid = refundOf().id as string;
      await adm('post', `refunds/${rid}/process`);
      expect((await adm('post', `refunds/${rid}/result`, { outcome: 'FAILED', error: 'Bank rejected' })).status).toBe(200);
      expect((await adm('post', `refunds/${rid}/retry`)).status).toBe(200);
      await adm('post', `refunds/${rid}/process`);
      expect(refundOf().attempts).toBe(2);
      expect((await adm('post', `refunds/${rid}/result`, { outcome: 'UNKNOWN', error: 'Timeout' })).status).toBe(200);
      expect((await adm('post', `refunds/${rid}/retry`)).status).toBe(409);
      expect((await adm('post', `refunds/${rid}/process`)).status).toBe(409);
      expect(refundOf().attempts).toBe(2);
      expect((await adm('post', `refunds/${rid}/result`, { outcome: 'SUCCEEDED', payoutReference: 'BANK-9' })).status).toBe(200);
      expect(db.state.returns[0]!.status).toBe('REFUNDED');
    });
    it('refund endpoints are admin-only with permission', async () => {
      expect((await request(app).get('/api/v1/orders/admin/refunds').set(auth(customer.token))).status).toBe(403);
      expect((await request(app).get('/api/v1/orders/admin/refunds')).status).toBe(401);
    });
    it('rolls back the refund when the history insert fails', async () => {
      const id = await returned();
      db.returnStatusHistory.create.mockImplementationOnce(async () => { throw new Error('boom'); });
      expect((await refund(id)).status).toBe(500);
      expect(db.state.refunds).toHaveLength(0);
      expect(db.state.returns[0]!.status).toBe('RETURNED');
    });
  });

  it('order detail exposes the return summary', async () => {
    await ask();
    const res = await request(app).get(`/api/v1/orders/${orderId}`).set(auth(customer.token));
    expect(res.body.data.returnRequest).toMatchObject({ status: 'PENDING', reasonCode: 'DEFECTIVE', resolution: 'REFUND' });
    expect(res.body.data.canRequestReturn).toBe(false);
  });
});
