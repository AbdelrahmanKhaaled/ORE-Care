/**
 * INBUCO ERP approval gate: CONFIRMED -> PREPARING (delivery AND pickup) requires INBUCO's order.confirmed approval.
 * Receiving the approval only records it; an administrator performs the transition. Enforced in OrdersService, so every
 * status endpoint is covered.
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
import type { InbucoOrderCreatedPayload } from '@/modules/integrations/inbuco.order-payload.js';
import { OrderIntegrationService } from '@/modules/integrations/order-integration.service.js';
import { OrderEventBus, type OrderPreparingEvent } from '@/modules/orders/order-events.js';

import { addToCart, createInMemoryOrdersPrisma, seedAddress, seedBranchStock, seedProduct, seedUser } from './orders.test-helpers.js';

const CONFIG = { notifyKey: 'notify-key-123', webhookSecret: 'webhook-secret-xyz', connectionId: 'conn-42' };
const VALUES = { codPaymentMethod: 'cod-test', unpaidOrderStatus: 'unpaid-test', pickupOrderType: 'pickup-test' };
const PATH = '/api/integrations/inbuco/notifications';

type Kind = 'DELIVERY' | 'PICKUP';

describe('INBUCO ERP approval gate (CONFIRMED -> PREPARING)', () => {
  let db: ReturnType<typeof createInMemoryOrdersPrisma>;
  let app: ReturnType<typeof createApp>;
  let customer: ReturnType<typeof seedUser>;
  let admin: ReturnType<typeof seedUser>;
  let productId: string;
  let branchId: string;
  let addressId: string;
  let events: OrderPreparingEvent[];
  let seq = 0;
  const erp = {
    submitOrder: vi.fn(async (_payload: InbucoOrderCreatedPayload) => ({ providerStatus: 'PROCESSED' })),
    submitCancellation: vi.fn(async (_id: string) => ({ providerStatus: 'PROCESSED' })),
  };
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  const notify = (event: string, data: unknown[], over: { key?: string; secret?: string; raw?: string } = {}) => {
    const raw = over.raw ?? JSON.stringify({ event, storeId: CONFIG.connectionId, sentAt: new Date(Date.UTC(2026, 11, 20, 10, 0, seq++)).toISOString(), data });
    const signature = createHmac('sha256', over.secret ?? CONFIG.webhookSecret).update(raw).digest('hex');
    return request(app).post(PATH)
      .set({ 'content-type': 'application/json', 'x-webhook-event': event, 'x-api-key': over.key ?? CONFIG.notifyKey, 'x-signature': signature })
      .send(raw);
  };
  const orderOf = (id: string) => db.state.orders.find((o) => o.id === id)!;
  const submissionOf = (id: string) => db.state.erpSubmissions.find((s) => s.orderId === id)!;
  const historyOf = (id: string) => db.state.statusHistory.filter((h) => h.orderId === id);
  const payload = (id: string, over: Record<string, unknown> = {}) => ({
    orderId: id, orderNumber: orderOf(id).orderNumber, branchId: 'inbuco-branch-1',
    invoice: { id: '3e9a', number: 'INV-00001', date: '2026-12-20', total: 100, vatAmount: 13.04, qrCode: 'AQ' }, ...over,
  });
  /** Legacy endpoint and the /admin facade: two different routes into the same service method. */
  const viaOrders = (id: string, body: Record<string, unknown>, token = admin.token) => request(app).patch(`/api/orders/${id}/status`).set(auth(token)).send(body);
  const viaAdmin = (id: string, body: Record<string, unknown>, token = admin.token) => request(app).patch(`/api/admin/orders/${id}/status`).set(auth(token)).send(body);

  const confirmedOrder = async (kind: Kind): Promise<string> => {
    addToCart(db, customer.id, productId, 2);
    const placed = await request(app).post('/api/orders').set(auth(customer.token))
      .send(kind === 'PICKUP' ? { fulfillmentType: 'PICKUP' } : { fulfillmentType: 'DELIVERY', addressId });
    expect(placed.status).toBe(201);
    const id = placed.body.data.id as string;
    if (kind === 'PICKUP') await request(app).put(`/api/orders/${id}/pickup`).set(auth(admin.token)).send({ branchId });
    expect((await request(app).patch(`/api/orders/${id}/confirm`).set(auth(admin.token))).status).toBe(200);
    expect(orderOf(id).status).toBe('CONFIRMED');
    return id;
  };

  beforeEach(() => {
    db = createInMemoryOrdersPrisma();
    customer = seedUser(db, 'CUSTOMER'); admin = seedUser(db, 'SUPER_ADMIN');
    productId = seedProduct(db, { price: '50.00', stock: 20 });
    addressId = seedAddress(db, customer.id);
    branchId = generateUuidV7();
    db.state.branches.push({ id: branchId, name: 'Main', addressLine: 'Street', isActive: true, isDefault: true, deletedAt: null, erpExternalId: 'inbuco-branch-1' });
    seedBranchStock(db, productId, branchId, 20);
    erp.submitOrder.mockReset(); erp.submitOrder.mockResolvedValue({ providerStatus: 'PROCESSED' });
    events = [];
    const bus = new OrderEventBus();
    bus.onOrderPreparing((event) => { events.push(event); });
    const database = db as unknown as PrismaClient;
    app = createApp({ config: env, appInfo, prisma: database, orderIntegration: new OrderIntegrationService(database, erp, VALUES),
      erpSource: {} as InbucoCatalogSource, notificationConfig: CONFIG, orderEvents: bus });
  });

  describe.each<Kind>(['DELIVERY', 'PICKUP'])('%s orders', (kind) => {
    it('are blocked before the ERP approval with ERP_ORDER_APPROVAL_REQUIRED and nothing changes', async () => {
      const id = await confirmedOrder(kind);
      const historyBefore = historyOf(id).length;
      const notificationsBefore = db.state.notifications.length;

      const res = await viaOrders(id, { status: 'PREPARING', note: 'Starting' });

      expect(res.status).toBe(409);
      expect(res.body.error.details).toMatchObject({ reason: 'ERP_ORDER_APPROVAL_REQUIRED', code: 'ERP_ORDER_APPROVAL_REQUIRED', currentStatus: 'CONFIRMED' });
      expect(orderOf(id).status).toBe('CONFIRMED');
      expect(historyOf(id)).toHaveLength(historyBefore);
      expect(db.state.notifications).toHaveLength(notificationsBefore);
      expect(events).toHaveLength(0);
    });

    it('is the same through the admin facade endpoint (no bypass)', async () => {
      const id = await confirmedOrder(kind);
      const res = await viaAdmin(id, { status: 'PREPARING' });
      expect(res.status).toBe(409);
      expect(res.body.error.details.reason).toBe('ERP_ORDER_APPROVAL_REQUIRED');
      expect(orderOf(id).status).toBe('CONFIRMED');
    });

    it('cannot be sent forward by skipping PREPARING', async () => {
      const id = await confirmedOrder(kind);
      const target = kind === 'PICKUP' ? 'READY_FOR_PICKUP' : 'OUT_FOR_DELIVERY';
      expect((await viaOrders(id, { status: target })).status).toBe(409);
      expect((await viaAdmin(id, { status: target })).status).toBe(409);
      expect(orderOf(id).status).toBe('CONFIRMED');
    });

    it('receiving the approval records it WITHOUT changing the status, then the admin moves the order manually', async () => {
      const id = await confirmedOrder(kind);
      const detail = (await request(app).get(`/api/orders/${id}`).set(auth(admin.token))).body.data;
      expect(detail.erpApproval).toMatchObject({ status: 'PENDING', approvedAt: null });

      const hook = await notify('order.confirmed', [payload(id)]);
      expect(hook.body).toMatchObject({ status: 'PROCESSED', results: [{ id, outcome: 'RECORDED', status: 'CONFIRMED' }] });
      expect(orderOf(id).status).toBe('CONFIRMED'); // never automatic
      expect(submissionOf(id)).toMatchObject({ erpConfirmedAt: expect.any(Date), erpApprovalBranchId: 'inbuco-branch-1', erpInvoice: expect.objectContaining({ number: 'INV-00001' }) });
      const approved = (await request(app).get(`/api/orders/${id}`).set(auth(admin.token))).body.data;
      expect(approved.status).toBe('CONFIRMED');
      expect(approved.erpApproval).toMatchObject({ status: 'APPROVED', approvedAt: expect.any(String), invoiceNumber: 'INV-00001' });

      const moved = await viaAdmin(id, { status: 'PREPARING', note: 'Packing now' });
      expect(moved.status).toBe(200);
      expect(moved.body.data.status).toBe('PREPARING');
      expect(historyOf(id).at(-1)).toMatchObject({ fromStatus: 'CONFIRMED', toStatus: 'PREPARING', note: 'Packing now', changedBy: admin.id });
      expect(events).toEqual([expect.objectContaining({ type: 'order.preparing', orderId: id, fulfillmentType: kind, source: 'ADMIN_STATUS_UPDATE', erpInvoiceNumber: 'INV-00001' })]);
    });
  });

  it('shows the approval state to the order owner only as a status (no ERP error or invoice internals beyond the number)', async () => {
    const id = await confirmedOrder('PICKUP');
    await notify('order.confirmed', [payload(id)]);
    const own = (await request(app).get(`/api/orders/${id}`).set(auth(customer.token))).body.data;
    expect(own.erpApproval).toEqual({ status: 'APPROVED', approvedAt: expect.any(String), invoiceNumber: 'INV-00001' });
  });

  describe('webhook handling', () => {
    it('a duplicate delivery and a repeated approval change nothing', async () => {
      const id = await confirmedOrder('DELIVERY');
      const raw = JSON.stringify({ event: 'order.confirmed', storeId: CONFIG.connectionId, sentAt: '2026-12-20T10:00:00.000Z', data: [payload(id)] });
      await notify('order.confirmed', [], { raw });
      const firstAt = submissionOf(id).erpConfirmedAt;
      const duplicate = await notify('order.confirmed', [], { raw });
      expect(duplicate.body).toMatchObject({ received: true, status: 'PROCESSED', duplicate: true });
      const again = await notify('order.confirmed', [payload(id, { invoice: { id: 'other', number: 'INV-99999' } })]);
      expect(again.body.results[0]).toMatchObject({ outcome: 'ALREADY_APPLIED' });
      expect(submissionOf(id).erpConfirmedAt).toBe(firstAt); // the first approval time is kept
      expect(submissionOf(id).erpInvoice).toMatchObject({ number: 'INV-00001' });
      expect(orderOf(id).status).toBe('CONFIRMED');
      expect(db.state.movements.filter((m) => m.type === 'ERP_CONFIRMED')).toHaveLength(1);
    });

    it('rejects bad credentials, a bad signature and a malformed payload without recording an approval', async () => {
      const id = await confirmedOrder('DELIVERY');
      expect((await notify('order.confirmed', [payload(id)], { key: 'wrong' })).status).toBe(401);
      expect((await notify('order.confirmed', [payload(id)], { secret: 'wrong' })).status).toBe(401);
      const invalid = await notify('order.confirmed', [{ orderNumber: 'no id' }]);
      expect(invalid.body).toMatchObject({ status: 'FAILED', results: [{ outcome: 'INVALID' }] });
      expect(submissionOf(id).erpConfirmedAt ?? null).toBeNull();
      expect((await viaOrders(id, { status: 'PREPARING' })).status).toBe(409);
    });

    it('an approval for an unknown order, a wrong order number or a never-submitted order is refused and approves nothing', async () => {
      const id = await confirmedOrder('DELIVERY');
      const unknown = await notify('order.confirmed', [{ orderId: generateUuidV7(), orderNumber: 'ORE-NOPE' }]);
      expect(unknown.body.results[0]).toMatchObject({ outcome: 'FAILED', reason: 'UNKNOWN_ORDER' });
      const mismatch = await notify('order.confirmed', [payload(id, { orderNumber: 'ORE-OTHER' })]);
      expect(mismatch.body.results[0]).toMatchObject({ outcome: 'FAILED', reason: 'ORDER_MISMATCH' });
      submissionOf(id).status = 'FAILED';
      expect((await notify('order.confirmed', [payload(id)])).body.results[0]).toMatchObject({ reason: 'ORDER_NOT_SUBMITTED' });
      expect(submissionOf(id).erpConfirmedAt ?? null).toBeNull();
      submissionOf(id).status = 'SUCCEEDED';
      expect((await viaOrders(id, { status: 'PREPARING' })).status).toBe(409);
    });

    it('persists a delayed/out-of-order approval that arrives before the local confirmation, then allows the transition', async () => {
      addToCart(db, customer.id, productId, 1);
      const placed = await request(app).post('/api/orders').set(auth(customer.token)).send({ fulfillmentType: 'DELIVERY', addressId });
      const id = placed.body.data.id as string;
      // INBUCO accepted order.created and answered order.confirmed before ORE CARE committed CONFIRMED locally.
      db.state.erpSubmissions.push({ orderId: id, status: 'SUCCEEDED', attempts: 1 });
      const early = await notify('order.confirmed', [payload(id)]);
      expect(early.body.results[0]).toMatchObject({ outcome: 'RECORDED', status: 'PENDING' });
      expect(orderOf(id).status).toBe('PENDING');
      expect((await viaOrders(id, { status: 'PREPARING' })).status).toBe(409); // still not a valid transition from PENDING
      expect((await request(app).patch(`/api/orders/${id}/confirm`).set(auth(admin.token))).status).toBe(200);
      expect(db.state.movements.filter((m) => m.type === 'ERP_CONFIRMED')).toHaveLength(1); // reservation released at local confirmation
      expect((await viaOrders(id, { status: 'PREPARING' })).status).toBe(200);
    });

    it('an approval for an order cancelled meanwhile is ignored and a cancelled order cannot be moved', async () => {
      const id = await confirmedOrder('DELIVERY');
      expect((await viaAdmin(id, { status: 'CANCELLED', reasonCode: 'CUSTOMER_REQUEST', note: 'Customer asked' })).status).toBe(200);
      const late = await notify('order.confirmed', [payload(id)]);
      expect(late.body.results[0]).toMatchObject({ outcome: 'IGNORED', reason: 'ORDER_ALREADY_CANCELLED' });
      expect((await viaOrders(id, { status: 'PREPARING' })).status).toBe(409);
      expect(orderOf(id).status).toBe('CANCELLED');
    });

    it('an approval arriving after the order already moved on never moves it backwards', async () => {
      const id = await confirmedOrder('PICKUP');
      orderOf(id).status = 'READY_FOR_PICKUP';
      const late = await notify('order.confirmed', [payload(id)]);
      expect(late.body.results[0]).toMatchObject({ outcome: 'RECORDED', status: 'READY_FOR_PICKUP' });
      expect(orderOf(id).status).toBe('READY_FOR_PICKUP');
    });
  });

  describe('concurrency', () => {
    it('an admin transition racing the approval webhook is either refused or applied after the approval, never half-applied', async () => {
      const id = await confirmedOrder('DELIVERY');
      const [status, hook] = await Promise.all([viaOrders(id, { status: 'PREPARING' }), notify('order.confirmed', [payload(id)])]);
      expect(hook.status).toBe(200);
      expect(submissionOf(id).erpConfirmedAt).toEqual(expect.any(Date));
      if (status.status === 200) {
        expect(orderOf(id).status).toBe('PREPARING');
        expect(historyOf(id).filter((h) => h.toStatus === 'PREPARING')).toHaveLength(1);
      } else {
        expect(status.status).toBe(409);
        expect(orderOf(id).status).toBe('CONFIRMED');
        expect((await viaOrders(id, { status: 'PREPARING' })).status).toBe(200); // retry after the approval is recorded
      }
    });

    it('two simultaneous admin transitions create exactly one PREPARING history row and one notification', async () => {
      const id = await confirmedOrder('PICKUP');
      await notify('order.confirmed', [payload(id)]);
      const results = await Promise.all([viaOrders(id, { status: 'PREPARING' }), viaAdmin(id, { status: 'PREPARING' })]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(historyOf(id).filter((h) => h.toStatus === 'PREPARING')).toHaveLength(1);
      expect(db.state.notifications.filter((n) => n.data?.status === 'PREPARING')).toHaveLength(1);
    });
  });
});
