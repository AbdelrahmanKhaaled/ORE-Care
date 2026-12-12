/**
 * Outgoing INBUCO order.cancelled (documented in "2. Orders -> INBUCO (webhook)"): an admin cancels an order INBUCO has
 * accepted; ORE CARE asks INBUCO first and cancels locally only on PROCESSED.
 */
import { createHmac } from 'node:crypto';

import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import type { InbucoCatalogSource } from '@/modules/erp/inbuco.client.js';
import { InbucoClient } from '@/modules/integrations/inbuco.client.js';
import { OrderIntegrationService } from '@/modules/integrations/order-integration.service.js';
import { ProviderHttp } from '@/modules/integrations/provider-http.js';

import { addToCart, createInMemoryOrdersPrisma, seedProduct, seedUser } from './orders.test-helpers.js';

const INBUCO = 'https://erp.invalid/api/v1';
const SECRET = 'webhook-secret-value';
const VALUES = { codPaymentMethod: 'cod-test', unpaidOrderStatus: 'unpaid-test', pickupOrderType: 'pickup-test' };
const NOTIFY = { notifyKey: 'notify-key', webhookSecret: SECRET, connectionId: 'conn-42' };
type Answer = { status: number; body: unknown } | 'timeout';

describe('outgoing order.cancelled', () => {
  let db: ReturnType<typeof createInMemoryOrdersPrisma>;
  let app: ReturnType<typeof createApp>;
  let customer: ReturnType<typeof seedUser>;
  let admin: ReturnType<typeof seedUser>;
  let branchId: string;
  let answers: Answer[];
  const transport = vi.fn<typeof fetch>();
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const calls = () => transport.mock.calls.map(([, init]) => JSON.parse(init!.body as string) as { event: string; order: { id: string } });
  const cancelCalls = () => calls().filter((c) => c.event === 'order.cancelled');
  const order = () => db.state.orders[0]!;
  const submission = () => db.state.erpSubmissions[0]!;
  const adminCancel = (id: string, note = 'Customer asked by phone') =>
    request(app).patch(`/api/admin/orders/${id}/status`).set(auth(admin.token)).send({ status: 'CANCELLED', reasonCode: 'CUSTOMER_REQUEST', note });

  const confirmedOrder = async () => {
    const { body } = await request(app).post('/api/orders').set(auth(customer.token)).send({ fulfillmentType: 'PICKUP' });
    await request(app).put(`/api/orders/${body.data.id}/pickup`).set(auth(admin.token)).send({ branchId });
    expect((await request(app).patch(`/api/orders/${body.data.id}/confirm`).set(auth(admin.token))).status).toBe(200);
    return body.data.id as string;
  };

  beforeEach(() => {
    db = createInMemoryOrdersPrisma();
    customer = seedUser(db, 'CUSTOMER'); admin = seedUser(db, 'SUPER_ADMIN');
    addToCart(db, customer.id, seedProduct(db, { price: '50.00', stock: 10 }), 2);
    branchId = generateUuidV7();
    db.state.branches.push({ id: branchId, name: 'Main', addressLine: 'Street', isActive: true, deletedAt: null, erpExternalId: 'inbuco-branch-1' });
    answers = [];
    transport.mockReset();
    transport.mockImplementation(async () => {
      const answer = answers.shift() ?? { status: 200, body: { received: true, status: 'PROCESSED' } };
      if (answer === 'timeout') throw new DOMException('The operation timed out', 'TimeoutError');
      return new Response(JSON.stringify(answer.body), { status: answer.status });
    });
    const webhook = new ProviderHttp('Inbuco', INBUCO, { 'x-webhook-token': SECRET }, transport);
    const inbuco = new InbucoClient(webhook, 'conn-42', webhook);
    const database = db as unknown as PrismaClient;
    app = createApp({ config: env, appInfo, prisma: database, orderIntegration: new OrderIntegrationService(database, inbuco, VALUES),
      erpSource: {} as InbucoCatalogSource, notificationConfig: NOTIFY });
  });

  it('sends the documented order.cancelled to the same webhook, then cancels locally with all side effects', async () => {
    const id = await confirmedOrder();
    const res = await adminCancel(id);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('CANCELLED');
    const [url, init] = transport.mock.calls.at(-1)!;
    expect(String(url)).toBe(`${INBUCO}/ecommerce/webhooks/conn-42`);
    expect(init?.headers).toMatchObject({ 'x-webhook-token': SECRET });
    expect(cancelCalls()).toEqual([{ event: 'order.cancelled', order: { id } }]);
    expect(order()).toMatchObject({ status: 'CANCELLED', cancelReason: 'Customer asked by phone' });
    expect(db.state.payments[0]).toMatchObject({ status: 'CANCELLED' });
    expect(db.state.inventories[0]).toMatchObject({ erpAvailable: 10, reservedQuantity: 0 });
    expect(submission()).toMatchObject({ cancelStatus: 'SUCCEEDED', cancelAcceptedAt: expect.any(Date), cancelLastError: null });
    expect(db.state.statusHistory.at(-1)).toMatchObject({ fromStatus: 'CONFIRMED', toStatus: 'CANCELLED', changedBy: admin.id });
  });

  it.each<[string, Answer, string]>([
    ['rejected', { status: 200, body: { received: true, status: 'FAILED', reason: 'already shipped' } }, 'FAILED'],
    ['HTTP 4xx', { status: 403, body: {} }, 'FAILED'],
    ['timeout', 'timeout', 'UNKNOWN'],
    ['unknown status', { status: 200, body: { received: true, status: 'QUEUED' } }, 'UNKNOWN'],
  ])('keeps the order when INBUCO does not confirm the cancellation (%s)', async (_label, answer, outcome) => {
    const id = await confirmedOrder();
    answers.push(answer);
    const res = await adminCancel(id);
    expect(res.status).toBe(503);
    expect(order().status).toBe('CONFIRMED');
    expect(db.state.payments[0]!.status).toBe('PENDING');
    expect(db.state.inventories[0]!.reservedQuantity).toBe(2);
    expect(submission()).toMatchObject({ cancelStatus: outcome, cancelLastError: expect.any(String) });
  });

  it('retries with the same order id after an uncertain answer', async () => {
    const id = await confirmedOrder();
    answers.push('timeout');
    expect((await adminCancel(id)).status).toBe(503);
    expect((await adminCancel(id)).status).toBe(200);
    expect(cancelCalls()).toEqual([{ event: 'order.cancelled', order: { id } }, { event: 'order.cancelled', order: { id } }]);
    expect(order().status).toBe('CANCELLED');
  });

  it('never resends an accepted cancellation when only the local step failed', async () => {
    const id = await confirmedOrder();
    db.orderStatusHistory.create.mockRejectedValueOnce(new Error('Local disk unavailable'));
    expect((await adminCancel(id)).status).toBe(500);
    expect(order().status).toBe('CONFIRMED');
    expect(submission().cancelStatus).toBe('SUCCEEDED');
    expect((await adminCancel(id)).status).toBe(200);
    expect(cancelCalls()).toHaveLength(1);
    expect(order().status).toBe('CANCELLED');
  });

  it('rejects a concurrent cancellation while one is in flight', async () => {
    const id = await confirmedOrder();
    submission().cancelStatus = 'PROCESSING';
    expect((await adminCancel(id)).status).toBe(409);
    expect(cancelCalls()).toHaveLength(0);
  });

  it.each(['READY_FOR_PICKUP', 'OUT_FOR_DELIVERY', 'DELIVERED'])('refuses to cancel a %s order and sends nothing', async (status) => {
    const id = await confirmedOrder();
    order().status = status;
    expect((await adminCancel(id)).status).toBe(409);
    expect(cancelCalls()).toHaveLength(0);
    expect(order().status).toBe(status);
  });

  it('cancels a PENDING order INBUCO never received locally, without contacting INBUCO', async () => {
    const { body } = await request(app).post('/api/orders').set(auth(customer.token)).send({ fulfillmentType: 'PICKUP' });
    expect((await adminCancel(body.data.id)).status).toBe(200);
    expect(transport).not.toHaveBeenCalled();
    expect(order().status).toBe('CANCELLED');
  });

  it('still blocks cancellation while the order.created outcome is unknown', async () => {
    const { body } = await request(app).post('/api/orders').set(auth(customer.token)).send({ fulfillmentType: 'PICKUP' });
    db.state.erpSubmissions.push({ orderId: body.data.id, status: 'UNKNOWN', attempts: 1 });
    expect((await adminCancel(body.data.id)).status).toBe(409);
    expect(transport).not.toHaveBeenCalled();
  });

  it('a customer cancelling an order INBUCO accepted goes through the same INBUCO cancellation, once', async () => {
    const id = await confirmedOrder();
    const res = await request(app).post(`/api/orders/${id}/cancel`).set(auth(customer.token)).send({});
    expect(res.status).toBe(200);
    expect(cancelCalls()).toHaveLength(1);
    expect(order()).toMatchObject({ status: 'CANCELLED', cancelReasonCode: 'CUSTOMER_REQUEST' });
  });

  it("a later inbound order.cancelled from INBUCO is a no-op (already cancelled)", async () => {
    const id = await confirmedOrder();
    await adminCancel(id);
    const raw = JSON.stringify({ event: 'order.cancelled', storeId: 'conn-42', sentAt: '2026-12-03T10:00:00.000Z', data: [{ orderId: id }] });
    const res = await request(app).post('/api/integrations/inbuco/notifications')
      .set({ 'content-type': 'application/json', 'x-webhook-event': 'order.cancelled', 'x-api-key': 'notify-key',
        'x-signature': createHmac('sha256', SECRET).update(raw).digest('hex') }).send(raw);
    expect(res.body.results[0]).toMatchObject({ outcome: 'ALREADY_APPLIED' });
    expect(db.state.statusHistory.filter((h) => h.toStatus === 'CANCELLED')).toHaveLength(1);
  });
});
