/**
 * Phase 3: INBUCO order.confirmed / order.cancelled notifications through the real app (in-memory database).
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

import { addToCart, createInMemoryOrdersPrisma, seedBranchStock, seedProduct, seedUser } from './orders.test-helpers.js';

const CONFIG = { notifyKey: 'notify-key-123', webhookSecret: 'webhook-secret-xyz', connectionId: 'conn-42' };
const VALUES = { codPaymentMethod: 'cod-test', unpaidOrderStatus: 'unpaid-test', pickupOrderType: 'pickup-test' };
const PATH = '/api/integrations/inbuco/notifications';

describe('INBUCO order notifications', () => {
  let db: ReturnType<typeof createInMemoryOrdersPrisma>;
  let app: ReturnType<typeof createApp>;
  let customer: ReturnType<typeof seedUser>;
  let admin: ReturnType<typeof seedUser>;
  let productId: string;
  let branchId: string;
  let events: OrderPreparingEvent[];
  let seq = 0;
  const erp = { submitOrder: vi.fn(async (_payload: InbucoOrderCreatedPayload) => ({ providerStatus: 'PROCESSED' })) };
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  const notify = (event: string, data: unknown[], over: { key?: string; secret?: string; raw?: string } = {}) => {
    const raw = over.raw ?? JSON.stringify({ event, storeId: CONFIG.connectionId, sentAt: new Date(Date.UTC(2026, 10, 8, 10, 30, seq++)).toISOString(), data });
    const signature = createHmac('sha256', over.secret ?? CONFIG.webhookSecret).update(raw).digest('hex');
    return request(app).post(PATH)
      .set({ 'content-type': 'application/json', 'x-webhook-event': event, 'x-api-key': over.key ?? CONFIG.notifyKey, 'x-signature': signature })
      .send(raw);
  };
  const order = () => db.state.orders[0]!;
  const inventory = () => db.state.inventories[0]!;
  const submission = () => db.state.erpSubmissions[0]!;

  /** Places a pickup order and confirms it locally (Phase 2 order.created accepted): status CONFIRMED, 2 units reserved. */
  const confirmedOrder = async () => {
    const { body } = await request(app).post('/api/orders').set(auth(customer.token)).send({ fulfillmentType: 'PICKUP' });
    await request(app).put(`/api/orders/${body.data.id}/pickup`).set(auth(admin.token)).send({ branchId });
    expect((await request(app).patch(`/api/orders/${body.data.id}/confirm`).set(auth(admin.token))).status).toBe(200);
    expect(order().status).toBe('CONFIRMED');
    return body.data.id as string;
  };
  const confirmedPayload = (id: string, over: Record<string, unknown> = {}) => ({
    orderId: id, orderNumber: order().orderNumber, branchId: 'inbuco-branch-1',
    invoice: { id: '3e9a', number: 'INV-00001', date: '2026-11-08', total: 100, vatAmount: 13.04, qrCode: 'AQ...' }, ...over,
  });

  beforeEach(() => {
    db = createInMemoryOrdersPrisma();
    customer = seedUser(db, 'CUSTOMER'); admin = seedUser(db, 'SUPER_ADMIN');
    productId = seedProduct(db, { price: '50.00', stock: 10 });
    addToCart(db, customer.id, productId, 2);
    branchId = generateUuidV7();
    db.state.branches.push({ id: branchId, name: 'Main', addressLine: 'Street', isActive: true, deletedAt: null, erpExternalId: 'inbuco-branch-1' });
    seedBranchStock(db, productId, branchId, 6);
    erp.submitOrder.mockReset(); erp.submitOrder.mockResolvedValue({ providerStatus: 'PROCESSED' });
    events = [];
    const bus = new OrderEventBus();
    bus.onOrderPreparing((event) => { events.push(event); });
    const database = db as unknown as PrismaClient;
    app = createApp({ config: env, appInfo, prisma: database, orderIntegration: new OrderIntegrationService(database, erp, VALUES),
      erpSource: {} as InbucoCatalogSource, notificationConfig: CONFIG, orderEvents: bus });
  });

  describe('order.confirmed', () => {
    it('records the ERP approval, moves the order to PREPARING automatically, releases the reservation and keeps ERP stock', async () => {
      const id = await confirmedOrder();
      expect(inventory()).toMatchObject({ erpAvailable: 10, reservedQuantity: 2 });
      const res = await notify('order.confirmed', [confirmedPayload(id)]);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ received: true, status: 'PROCESSED', results: [{ id, outcome: 'APPLIED', status: 'PREPARING', released: 2 }] });
      expect(order().status).toBe('PREPARING'); // the invoice approval moves the order (order lifecycle automation)
      // Reservation released; INBUCO stock untouched (it arrives with product.updated).
      expect(inventory()).toMatchObject({ erpAvailable: 10, reservedQuantity: 0 });
      expect(db.state.branchStocks[0]).toMatchObject({ erpAvailable: 6 });
      expect(db.state.movements.map((m) => [m.type, m.quantityDelta])).toEqual([['SALE', -2], ['ERP_CONFIRMED', 2]]);
      expect(submission()).toMatchObject({ erpInvoice: expect.objectContaining({ number: 'INV-00001' }), erpConfirmedAt: expect.any(Date), erpApprovalBranchId: 'inbuco-branch-1' });
      expect(db.state.statusHistory.filter((h) => h.toStatus === 'PREPARING')).toHaveLength(1);
      expect(db.state.notifications.filter((n) => n.data?.status === 'PREPARING')).toHaveLength(1);
      expect(events).toEqual([expect.objectContaining({ type: 'order.preparing', orderId: id, source: 'SYSTEM' })]);
      expect(db.state.webhookEvents[0]).toMatchObject({ eventType: 'order.confirmed', status: 'PROCESSED', entityIds: [id] });
      // Order snapshots are untouched.
      expect(db.state.orderItems[0]).toMatchObject({ quantity: 2, unitPrice: expect.anything() });
      // No shipment is created and nothing is sent to INBUCO again.
      expect(db.state.shipments).toHaveLength(0);
      expect(erp.submitOrder).toHaveBeenCalledTimes(1);
    });

    it('does not process the same confirmation twice (identical re-delivery or a new delivery of the same order)', async () => {
      const id = await confirmedOrder();
      const raw = JSON.stringify({ event: 'order.confirmed', storeId: 'conn-42', sentAt: '2026-11-08T10:30:00.000Z', data: [confirmedPayload(id)] });
      await notify('order.confirmed', [], { raw });
      const duplicate = await notify('order.confirmed', [], { raw });
      expect(duplicate.body).toMatchObject({ received: true, status: 'PROCESSED', duplicate: true });
      const again = await notify('order.confirmed', [confirmedPayload(id)]);
      expect(again.body.results[0]).toMatchObject({ outcome: 'ALREADY_APPLIED', released: 0 });
      expect(db.state.movements.filter((m) => m.type === 'ERP_CONFIRMED')).toHaveLength(1);
      expect(db.state.statusHistory.filter((h) => h.toStatus === 'PREPARING')).toHaveLength(1);
      expect(order().status).toBe('PREPARING');
      expect(events).toHaveLength(1);
      expect(db.state.notifications.filter((n) => n.data?.status === 'PREPARING')).toHaveLength(1);
      expect(inventory().reservedQuantity).toBe(0);
    });

    it('reports an unknown order, a number mismatch and a never-submitted order as FAILED without changing anything', async () => {
      const id = await confirmedOrder();
      const unknown = await notify('order.confirmed', [confirmedPayload(generateUuidV7())]);
      expect(unknown.status).toBe(200);
      expect(unknown.body).toMatchObject({ status: 'FAILED', results: [{ outcome: 'FAILED', reason: 'UNKNOWN_ORDER' }] });
      const mismatch = await notify('order.confirmed', [confirmedPayload(id, { orderNumber: 'ORE-OTHER' })]);
      expect(mismatch.body.results[0]).toMatchObject({ outcome: 'FAILED', reason: 'ORDER_MISMATCH' });
      submission().status = 'FAILED';
      expect((await notify('order.confirmed', [confirmedPayload(id)])).body.results[0]).toMatchObject({ reason: 'ORDER_NOT_SUBMITTED' });
      expect(order().status).toBe('CONFIRMED');
      expect(inventory().reservedQuantity).toBe(2);
      expect(db.state.webhookEvents.every((e) => e.status === 'FAILED')).toBe(true);
    });

    it('persists an approval that arrives before the local confirmation committed (out of order) and keeps the order PENDING', async () => {
      const { body } = await request(app).post('/api/orders').set(auth(customer.token)).send({ fulfillmentType: 'PICKUP' });
      db.state.erpSubmissions.push({ orderId: body.data.id, status: 'SUCCEEDED', attempts: 1 });
      const res = await notify('order.confirmed', [{ orderId: body.data.id, orderNumber: order().orderNumber }]);
      expect(res.body.results[0]).toMatchObject({ outcome: 'RECORDED', status: 'PENDING', released: 0 });
      expect(order().status).toBe('PENDING');
      expect(submission().erpConfirmedAt).toEqual(expect.any(Date));
      expect(inventory().reservedQuantity).toBe(2); // nothing is released before the local confirmation
    });

    it('rejects an invalid payload or invalid authentication', async () => {
      const id = await confirmedOrder();
      const invalid = await notify('order.confirmed', [{ orderNumber: 'x' }]);
      expect(invalid.body).toMatchObject({ status: 'FAILED', results: [{ outcome: 'INVALID' }] });
      expect((await notify('order.confirmed', [confirmedPayload(id)], { key: 'wrong' })).status).toBe(401);
      expect((await notify('order.confirmed', [confirmedPayload(id)], { secret: 'wrong' })).status).toBe(401);
      expect(order().status).toBe('CONFIRMED');
    });

    it('rolls back on a processing failure (500) and applies the re-delivered notification', async () => {
      const id = await confirmedOrder();
      const raw = JSON.stringify({ event: 'order.confirmed', storeId: 'conn-42', sentAt: '2026-11-08T10:31:00.000Z', data: [confirmedPayload(id)] });
      db.erpOrderSubmission.upsert.mockRejectedValueOnce(new Error('Local disk unavailable'));
      const failed = await notify('order.confirmed', [], { raw });
      expect(failed.status).toBe(500);
      expect(order().status).toBe('CONFIRMED');
      expect(inventory().reservedQuantity).toBe(2);
      expect(submission().erpConfirmedAt ?? null).toBeNull();
      expect(db.state.webhookEvents[0]).toMatchObject({ status: 'FAILED', error: 'Local disk unavailable' });
      expect(events).toHaveLength(0);
      const retried = await notify('order.confirmed', [], { raw });
      expect(retried.body).toMatchObject({ status: 'PROCESSED' });
      expect(order().status).toBe('PREPARING');
      expect(submission().erpConfirmedAt).toEqual(expect.any(Date));
      expect(inventory().reservedQuantity).toBe(0);
      expect(db.state.webhookEvents[0]).toMatchObject({ status: 'PROCESSED', attempts: 2 });
    });

    it('never moves an order backwards and ignores a confirmation for a cancelled order', async () => {
      const id = await confirmedOrder();
      order().status = 'READY_FOR_PICKUP';
      const late = await notify('order.confirmed', [confirmedPayload(id)]);
      expect(late.body.results[0]).toMatchObject({ outcome: 'RECORDED', status: 'READY_FOR_PICKUP', released: 2 });
      expect(order().status).toBe('READY_FOR_PICKUP');
      order().status = 'CANCELLED';
      expect((await notify('order.confirmed', [confirmedPayload(id)])).body.results[0]).toMatchObject({ outcome: 'IGNORED', reason: 'ORDER_ALREADY_CANCELLED' });
    });
  });

  describe('order.cancelled', () => {
    it('cancels a confirmed order, cancels the payment and releases the reservation', async () => {
      const id = await confirmedOrder();
      const res = await notify('order.cancelled', [{ orderId: id, orderNumber: order().orderNumber, reason: 'out of stock' }]);
      expect(res.body).toMatchObject({ status: 'PROCESSED', results: [{ outcome: 'APPLIED', status: 'CANCELLED', released: 2 }] });
      expect(order()).toMatchObject({ status: 'CANCELLED', cancelReason: 'Cancelled by INBUCO: out of stock' });
      expect(db.state.payments[0]).toMatchObject({ status: 'CANCELLED' });
      expect(inventory()).toMatchObject({ erpAvailable: 10, reservedQuantity: 0 });
      expect(submission()).toMatchObject({ erpCancelReason: 'out of stock', erpCancelledAt: expect.any(Date) });
      expect(db.state.statusHistory.at(-1)).toMatchObject({ fromStatus: 'CONFIRMED', toStatus: 'CANCELLED' });
    });

    it('is idempotent: a duplicate cancellation changes nothing', async () => {
      const id = await confirmedOrder();
      await notify('order.cancelled', [{ orderId: id, reason: 'out of stock' }]);
      const again = await notify('order.cancelled', [{ orderId: id, reason: 'out of stock' }]);
      expect(again.body.results[0]).toMatchObject({ outcome: 'ALREADY_APPLIED', status: 'CANCELLED' });
      expect(db.state.movements.filter((m) => m.type === 'ORDER_CANCELLED')).toHaveLength(1);
      expect(db.state.statusHistory.filter((h) => h.toStatus === 'CANCELLED')).toHaveLength(1);
    });

    it('cancels a PREPARING order without releasing the already-released reservation again', async () => {
      const id = await confirmedOrder();
      await notify('order.confirmed', [confirmedPayload(id)]);
      const res = await notify('order.cancelled', [{ orderId: id }]);
      expect(res.body.results[0]).toMatchObject({ outcome: 'APPLIED', released: 0 });
      expect(inventory().reservedQuantity).toBe(0);
      expect(order().status).toBe('CANCELLED');
    });

    it.each(['DELIVERED', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'READY_FOR_PICKUP'])('never changes an order that is %s', async (status) => {
      const id = await confirmedOrder();
      order().status = status;
      const res = await notify('order.cancelled', [{ orderId: id }]);
      expect(res.body.results[0]).toMatchObject({ outcome: 'IGNORED', reason: 'ORDER_NOT_CANCELLABLE', status });
      expect(order().status).toBe(status);
      expect(db.state.payments[0]!.status).toBe('PENDING');
    });

    it('reports an unknown order, an invalid payload and rejects invalid authentication', async () => {
      const id = await confirmedOrder();
      expect((await notify('order.cancelled', [{ orderId: generateUuidV7() }])).body.results[0]).toMatchObject({ reason: 'UNKNOWN_ORDER' });
      expect((await notify('order.cancelled', [{ reason: 'no id' }])).body.results[0]).toMatchObject({ outcome: 'INVALID' });
      expect((await notify('order.cancelled', [{ orderId: id }], { key: 'wrong' })).status).toBe(401);
      expect(order().status).toBe('CONFIRMED');
    });
  });
});
