/**
 * Phase 9: visibility and admin reconciliation of stuck INBUCO / Logestechs operations (in-memory database).
 * Real races are proven on MySQL; here the compare-and-swap contract, audit uniqueness, authorization and safety are pinned.
 */
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import type { InbucoCatalogSource } from '@/modules/erp/inbuco.client.js';
import { OrderIntegrationService } from '@/modules/integrations/order-integration.service.js';

import { addToCart, createInMemoryOrdersPrisma, seedAddress, seedProduct, seedUser } from './orders.test-helpers.js';

describe('integration reconciliation', () => {
  let db: ReturnType<typeof createInMemoryOrdersPrisma>;
  let app: ReturnType<typeof createApp>;
  let admin: ReturnType<typeof seedUser>;
  let plainAdmin: ReturnType<typeof seedUser>;
  let customer: ReturnType<typeof seedUser>;
  let orderId: string;
  const erp = { submitOrder: vi.fn(async () => ({ providerStatus: 'PROCESSED' })), submitCancellation: vi.fn(async () => ({ providerStatus: 'PROCESSED' })) };
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const resolve = (body: object, token = admin.token, id = orderId) => request(app).post(`/api/orders/${id}/integration/resolve`).set(auth(token)).send(body);
  const list = (query = '', token = admin.token) => request(app).get(`/api/orders/admin/integration-operations${query}`).set(auth(token));
  const audits = () => db.auditLogs;
  const sub = () => db.state.erpSubmissions[0]!;
  const ship = () => db.state.shipments[0]!;
  const body = { operation: 'INBUCO_ORDER_CREATE', outcome: 'FAILED', note: 'Checked the INBUCO dashboard: no such order' };

  beforeEach(async () => {
    db = createInMemoryOrdersPrisma();
    customer = seedUser(db, 'CUSTOMER'); admin = seedUser(db, 'SUPER_ADMIN'); plainAdmin = seedUser(db, 'ADMIN');
    addToCart(db, customer.id, seedProduct(db, { price: '50.00', stock: 10 }), 1);
    const addressId = seedAddress(db, customer.id);
    const created = await request(createApp({ config: env, appInfo, prisma: db as unknown as PrismaClient, erpSource: {} as InbucoCatalogSource }))
      .post('/api/orders').set(auth(customer.token)).send({ addressId });
    orderId = created.body.data.id;
    erp.submitOrder.mockClear(); erp.submitCancellation.mockClear();
    const database = db as unknown as PrismaClient;
    app = createApp({ config: env, appInfo, prisma: database, orderIntegration: new OrderIntegrationService(database, erp), erpSource: {} as InbucoCatalogSource });
  });

  describe('visibility', () => {
    it('lists only PROCESSING / UNKNOWN operations without payloads or credentials', async () => {
      db.state.erpSubmissions.push({ orderId, status: 'UNKNOWN', attempts: 2, lastError: 'timeout', lastPayload: { secret: 'x' }, providerStatus: '502', createdAt: new Date() });
      db.state.shipments.push({ id: 's1', orderId, operationStatus: 'SUCCEEDED', cancelStatus: 'PROCESSING', createRequest: { phone: '1' }, createResponse: { token: 't' }, createdAt: new Date() });
      const res = await list();
      expect(res.status).toBe(200);
      const items = res.body.data.items as Array<Record<string, unknown>>;
      expect(items.map((i) => `${i.operation}:${i.status}`).sort()).toEqual(['INBUCO_ORDER_CREATE:UNKNOWN', 'SHIPMENT_CANCEL:PROCESSING']);
      const text = JSON.stringify(res.body);
      expect(text).not.toMatch(/secret|token|phone|lastPayload|createRequest|createResponse/);
      expect(items.find((i) => i.operation === 'INBUCO_ORDER_CREATE')).toMatchObject({ orderId, attempts: 2, lastError: 'timeout', allowedActions: expect.arrayContaining(['RESOLVE_FAILED']) });
      expect(audits()).toHaveLength(0); // reading is never audited
    });

    it('filters by operation and status, and by a caller-chosen age', async () => {
      db.state.erpSubmissions.push({ orderId, status: 'PROCESSING', attempts: 1, createdAt: new Date(Date.now() - 3_600_000), updatedAt: new Date(Date.now() - 3_600_000) });
      expect((await list('?operation=SHIPMENT_CREATE')).body.data.items).toHaveLength(0);
      expect((await list('?status=UNKNOWN')).body.data.items).toHaveLength(0);
      expect((await list('?olderThanMinutes=30')).body.data.items).toHaveLength(1);
      expect((await list('?olderThanMinutes=120')).body.data.items).toHaveLength(0);
      expect((await list('?bogus=1')).status).toBe(422);
    });

    it('is staff-only and permission-guarded', async () => {
      expect((await list('', customer.token)).status).toBe(403);
      expect((await list('', plainAdmin.token)).status).toBe(403); // ADMIN without ORDERS_VIEW
      expect((await request(app).get('/api/orders/admin/integration-operations')).status).toBe(401);
    });
  });

  describe('resolve', () => {
    it('UNKNOWN -> FAILED once: one audit row, no provider call; the identical repeat is a 200 no-op with no audit row', async () => {
      db.state.erpSubmissions.push({ orderId, status: 'UNKNOWN', attempts: 1, lastError: 'timeout' });
      const first = await resolve(body);
      expect(first.status).toBe(200);
      expect(first.body.data).toMatchObject({ changed: true, previousStatus: 'UNKNOWN', status: 'FAILED' });
      expect(sub()).toMatchObject({ status: 'FAILED' });
      expect(String(sub().lastError)).toContain('Resolved by administrator');
      const again = await resolve(body);
      expect(again.status).toBe(200);
      expect(again.body.data.changed).toBe(false);
      expect(audits()).toHaveLength(1);
      expect(audits()[0]).toMatchObject({ action: 'INTEGRATION_RESOLVED', entityId: orderId });
      expect(erp.submitOrder).not.toHaveBeenCalled();
    });

    it('INBUCO create UNKNOWN -> SUCCEEDED (administrator attests acceptance) records acceptedAt and never resends', async () => {
      db.state.erpSubmissions.push({ orderId, status: 'UNKNOWN', attempts: 1, lastError: 'x' });
      const res = await resolve({ ...body, outcome: 'SUCCEEDED' });
      expect(res.body.data).toMatchObject({ changed: true, status: 'SUCCEEDED' });
      expect(sub()).toMatchObject({ status: 'SUCCEEDED', lastError: null });
      expect(sub().acceptedAt).toBeInstanceOf(Date);
      expect(erp.submitOrder).not.toHaveBeenCalled();
    });

    it('PROCESSING needs the explicit in-flight attestation; without it nothing changes', async () => {
      db.state.erpSubmissions.push({ orderId, status: 'PROCESSING', attempts: 1 });
      const refused = await resolve(body);
      expect(refused.status).toBe(409);
      expect(refused.body.error?.details ?? refused.body.details).toMatchObject({ reason: 'IN_FLIGHT_CONFIRMATION_REQUIRED' });
      expect(sub().status).toBe('PROCESSING');
      expect((await resolve({ ...body, confirmNoInFlightRequest: false })).status).toBe(409);
      expect(audits()).toHaveLength(0);
      const ok = await resolve({ ...body, confirmNoInFlightRequest: true });
      expect(ok.body.data.changed).toBe(true);
      expect(sub().status).toBe('FAILED');
      expect(audits()).toHaveLength(1);
      expect((audits()[0] as { newValue: { confirmNoInFlightRequest: boolean } }).newValue.confirmNoInFlightRequest).toBe(true);
    });

    it('never reopens SUCCEEDED, and never touches FAILED/PENDING states', async () => {
      db.state.erpSubmissions.push({ orderId, status: 'SUCCEEDED', attempts: 1 });
      expect((await resolve(body)).status).toBe(409);
      expect(sub().status).toBe('SUCCEEDED');
      sub().status = 'FAILED';
      expect((await resolve({ ...body, outcome: 'SUCCEEDED' })).status).toBe(409); // FAILED cannot be promoted
      sub().status = 'PENDING';
      expect((await resolve(body)).status).toBe(409);
      expect(audits()).toHaveLength(0);
    });

    it('resolves the cancellation independently of the creation state', async () => {
      db.state.erpSubmissions.push({ orderId, status: 'SUCCEEDED', attempts: 1, cancelStatus: 'UNKNOWN' });
      const res = await resolve({ ...body, operation: 'INBUCO_ORDER_CANCEL' });
      expect(res.body.data.changed).toBe(true);
      expect(sub()).toMatchObject({ status: 'SUCCEEDED', cancelStatus: 'FAILED' });
      expect(String(sub().cancelLastError)).toContain('Resolved by administrator');
    });

    it('shipment create/cancel UNKNOWN -> FAILED; a shipment can never be resolved to SUCCEEDED here', async () => {
      db.state.shipments.push({ id: 's1', orderId, operationStatus: 'UNKNOWN', cancelStatus: 'UNKNOWN', externalId: null });
      for (const operation of ['SHIPMENT_CREATE', 'SHIPMENT_CANCEL']) {
        const bad = await resolve({ ...body, operation, outcome: 'SUCCEEDED' });
        expect(bad.status).toBe(400);
        expect((await resolve({ ...body, operation })).body.data.changed).toBe(true);
      }
      expect(ship()).toMatchObject({ operationStatus: 'FAILED', cancelStatus: 'FAILED' });
      expect(audits()).toHaveLength(2);
    });

    it('a missing record is 404; forged / unknown fields and a missing note are rejected before any change', async () => {
      expect((await resolve(body)).status).toBe(404);
      db.state.erpSubmissions.push({ orderId, status: 'UNKNOWN', attempts: 1 });
      expect((await resolve({ ...body, status: 'SUCCEEDED' })).status).toBe(422);
      expect((await resolve({ ...body, actorId: 'x' })).status).toBe(422);
      expect((await resolve({ ...body, operation: 'REFUND' })).status).toBe(422);
      expect((await resolve({ ...body, note: '' })).status).toBe(422);
      expect((await resolve({ operation: body.operation, outcome: 'FAILED' })).status).toBe(422);
      expect(sub().status).toBe('UNKNOWN');
      expect(audits()).toHaveLength(0);
    });

    it('is staff-only and permission-guarded', async () => {
      db.state.erpSubmissions.push({ orderId, status: 'UNKNOWN', attempts: 1 });
      expect((await resolve(body, customer.token)).status).toBe(403);
      expect((await resolve(body, plainAdmin.token)).status).toBe(403);
      expect((await request(app).post(`/api/orders/${orderId}/integration/resolve`).send(body)).status).toBe(401);
      expect(sub().status).toBe('UNKNOWN');
      expect(audits()).toHaveLength(0);
    });

    it('a lost compare-and-swap: another admin moved the row first -> same outcome is a no-op, a different one is a 409', async () => {
      db.state.erpSubmissions.push({ orderId, status: 'UNKNOWN', attempts: 1 });
      const store = (db as unknown as { erpOrderSubmission: { updateMany: ReturnType<typeof vi.fn> } }).erpOrderSubmission;
      const real = store.updateMany.getMockImplementation()!;
      store.updateMany.mockImplementationOnce(async () => { sub().status = 'FAILED'; return { count: 0 }; });
      const same = await resolve(body);
      expect(same.body.data.changed).toBe(false);
      sub().status = 'UNKNOWN';
      store.updateMany.mockImplementationOnce(async () => { sub().status = 'SUCCEEDED'; return { count: 0 }; });
      expect((await resolve(body)).status).toBe(409);
      store.updateMany.mockImplementation(real);
      expect(audits()).toHaveLength(0);
    });

    it('a database failure during the swap changes nothing and writes no audit row', async () => {
      db.state.erpSubmissions.push({ orderId, status: 'UNKNOWN', attempts: 1 });
      const store = (db as unknown as { erpOrderSubmission: { updateMany: ReturnType<typeof vi.fn> } }).erpOrderSubmission;
      store.updateMany.mockRejectedValueOnce(new Error('connection lost'));
      expect((await resolve(body)).status).toBe(500);
      expect(sub().status).toBe('UNKNOWN');
      expect(audits()).toHaveLength(0);
      expect((await resolve(body)).body.data.changed).toBe(true); // retry works
      expect(audits()).toHaveLength(1);
    });
  });

  describe('late completion of a normal flow does not clobber a reconciliation', () => {
    it('a failure arriving after the admin resolved PROCESSING leaves the admin outcome', async () => {
      db.state.erpSubmissions.push({ orderId, status: 'PROCESSING', attempts: 1 });
      expect((await resolve({ ...body, outcome: 'SUCCEEDED', confirmNoInFlightRequest: true })).body.data.changed).toBe(true);
      const store = (db as unknown as { erpOrderSubmission: { updateMany: (a: unknown) => Promise<{ count: number }> } }).erpOrderSubmission;
      const late = await store.updateMany({ where: { orderId, status: 'PROCESSING' }, data: { status: 'UNKNOWN' } });
      expect(late.count).toBe(0);
      expect(sub().status).toBe('SUCCEEDED');
    });
  });
});
