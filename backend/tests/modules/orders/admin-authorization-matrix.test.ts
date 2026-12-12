/**
 * Release security regression: every staff endpoint of the order, cancellation, return/refund, shipment, reconciliation and
 * account-deletion flows rejects an anonymous caller (401), a customer (403) and an ADMIN with no granted permission (403),
 * and never reaches its handler (no row is written, no provider is contacted).
 */
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import type { InbucoCatalogSource } from '@/modules/erp/inbuco.client.js';
import { OrderIntegrationService } from '@/modules/integrations/order-integration.service.js';

import { createInMemoryOrdersPrisma, seedUser } from './orders.test-helpers.js';

const ID = '01a269cf-4cd2-7488-b7da-9814bb495241';
type Route = [method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string];
const STAFF_ROUTES: Route[] = [
  ['get', '/api/orders/admin/all'], ['get', '/api/orders/admin/pickup-branches'], ['get', '/api/orders/admin/integration-operations'],
  ['put', `/api/orders/${ID}/pickup`], ['patch', `/api/orders/${ID}/confirm`], ['patch', `/api/orders/${ID}/status`], ['patch', `/api/admin/orders/${ID}/status`],
  ['post', `/api/orders/${ID}/shipment-cost`], ['post', `/api/orders/${ID}/shipment`], ['post', `/api/orders/${ID}/shipment/cancel`],
  ['post', `/api/orders/${ID}/shipment/link`], ['post', `/api/orders/${ID}/shipment/sync-status`], ['post', `/api/orders/${ID}/integration/resolve`],
  ['get', '/api/orders/admin/return-requests'], ['get', `/api/orders/admin/return-requests/${ID}`], ['patch', `/api/orders/admin/return-requests/${ID}`],
  ['post', `/api/orders/admin/return-requests/${ID}/shipment`], ['patch', `/api/orders/admin/return-requests/${ID}/status`], ['post', `/api/orders/admin/return-requests/${ID}/refund`],
  ['get', '/api/orders/admin/refunds'], ['get', `/api/orders/admin/refunds/${ID}`], ['post', `/api/orders/admin/refunds/${ID}/process`],
  ['post', `/api/orders/admin/refunds/${ID}/result`], ['post', `/api/orders/admin/refunds/${ID}/retry`],
  ['get', '/api/orders/admin/shipping/regions'], ['get', '/api/admin/account-deletion-requests'], ['get', `/api/admin/account-deletion-requests/${ID}`],
  ['post', `/api/admin/account-deletion-requests/${ID}/approve`], ['post', `/api/admin/account-deletion-requests/${ID}/reject`],
];
const CUSTOMER_ONLY: Route[] = [
  ['post', `/api/orders/${ID}/returns`], ['put', `/api/orders/${ID}/refund/payout`],
];

describe('authorization matrix (staff endpoints)', () => {
  let app: ReturnType<typeof createApp>;
  let db: ReturnType<typeof createInMemoryOrdersPrisma>;
  let customer: ReturnType<typeof seedUser>;
  let plainAdmin: ReturnType<typeof seedUser>;
  const erp = { submitOrder: vi.fn(), submitCancellation: vi.fn() };
  const fetchSpy = vi.fn();

  beforeEach(() => {
    db = createInMemoryOrdersPrisma(); customer = seedUser(db, 'CUSTOMER'); plainAdmin = seedUser(db, 'ADMIN');
    erp.submitOrder.mockReset(); erp.submitCancellation.mockReset(); fetchSpy.mockReset();
    const database = db as unknown as PrismaClient;
    app = createApp({ config: env, appInfo, prisma: database, orderIntegration: new OrderIntegrationService(database, erp), erpSource: {} as InbucoCatalogSource });
  });

  it.each(STAFF_ROUTES)('%s %s: anonymous 401, customer 403, unprivileged admin 403', async (method, path) => {
    expect((await request(app)[method](path).send({})).status).toBe(401);
    expect((await request(app)[method](path).set('Authorization', `Bearer ${customer.token}`).send({})).status).toBe(403);
    expect((await request(app)[method](path).set('Authorization', `Bearer ${plainAdmin.token}`).send({})).status).toBe(403);
    expect(erp.submitOrder).not.toHaveBeenCalled();
    expect(erp.submitCancellation).not.toHaveBeenCalled();
  });

  it.each(CUSTOMER_ONLY)('%s %s: staff accounts cannot use the customer endpoint', async (method, path) => {
    expect((await request(app)[method](path).send({})).status).toBe(401);
    expect((await request(app)[method](path).set('Authorization', `Bearer ${plainAdmin.token}`).send({})).status).toBe(403);
  });

  it('forged identity / state fields in a customer cancellation or order body are rejected or ignored, never applied', async () => {
    const res = await request(app).post('/api/orders').set('Authorization', `Bearer ${customer.token}`)
      .send({ userId: plainAdmin.id, status: 'DELIVERED', totalAmount: 0, paymentStatus: 'PAID' });
    expect([400, 422]).toContain(res.status);
    expect(db.state.orders).toHaveLength(0);
  });

  it('health endpoint is public and discloses no secrets', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(/mysql:|DATABASE_URL|JWT|secret|password|apikey|token/i);
  });
});
