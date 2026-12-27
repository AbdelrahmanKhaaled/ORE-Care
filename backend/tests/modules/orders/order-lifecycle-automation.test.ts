/**
 * Order lifecycle automation through the real application (in-memory database, mocked INBUCO / Logestechs / FCM):
 * automatic PREPARING after INBUCO invoice approval, durable shipment creation, expected delivery, Logestechs webhook,
 * 24-hour automatic completion, receipt confirmation, notification outbox, tracking, cancellation rules, after-sales.
 * Provider answers are TEST FIXTURES (the provider contracts are partly undocumented; see docs/order-lifecycle).
 */
import { createHmac } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import type { InbucoCatalogSource } from '@/modules/erp/inbuco.client.js';
import type { InbucoOrderCreatedPayload } from '@/modules/integrations/inbuco.order-payload.js';
import { describeLogestechsError, LogestechsClient } from '@/modules/integrations/logestechs.client.js';
import { OrderIntegrationService } from '@/modules/integrations/order-integration.service.js';
import { ProviderHttp } from '@/modules/integrations/provider-http.js';
import { JobQueue } from '@/modules/jobs/job-queue.js';

import { addToCart, createInMemoryOrdersPrisma, seedAddress, seedProduct, seedUser } from './orders.test-helpers.js';

const NOTIFY = { notifyKey: 'notify-key-123', webhookSecret: 'webhook-secret-xyz', connectionId: 'conn-42' };
const VALUES = { codPaymentMethod: 'cod-test', unpaidOrderStatus: 'unpaid-test', pickupOrderType: 'pickup-test' };
const BRANCH = 'b0000000-0000-7000-8000-000000000001';
const HOUR = 3_600_000;
const WEBHOOK_TOKEN = 'lgt-webhook-token-0123456789';
type Answer = { status: number; body: unknown } | 'timeout';

describe('Order lifecycle automation', () => {
  let db: ReturnType<typeof createInMemoryOrdersPrisma>;
  let app: ReturnType<typeof createApp>;
  let jobs: JobQueue;
  let customer: ReturnType<typeof seedUser>;
  let admin: ReturnType<typeof seedUser>;
  let addressId: string;
  let productId: string;
  let seq = 0;
  let create: Answer; let status: Answer;
  const transport = vi.fn<typeof fetch>();
  const fcm = { sendEachForMulticast: vi.fn() };
  const erp = {
    submitOrder: vi.fn(async (_payload: InbucoOrderCreatedPayload) => ({ providerStatus: 'PROCESSED' })),
    submitCancellation: vi.fn(async (_id: string) => ({ providerStatus: 'PROCESSED' })),
  };
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const order = () => db.state.orders[0]!;
  const shipment = () => db.state.shipments[0]!;
  const createCalls = () => transport.mock.calls.filter(([url, init]) => new URL(String(url)).pathname.endsWith('/packages') && init?.method === 'POST');
  const notificationsOf = (event: string) => db.state.notifications.filter((n) => n.data?.event === event);
  const answer = async (value: Answer) => {
    if (value === 'timeout') throw new DOMException('timed out', 'TimeoutError');
    return new Response(JSON.stringify(value.body), { status: value.status });
  };
  const notify = (event: string, data: unknown[]) => {
    const raw = JSON.stringify({ event, storeId: NOTIFY.connectionId, sentAt: new Date(Date.UTC(2026, 11, 26, 10, 0, seq++)).toISOString(), data });
    return request(app).post('/api/integrations/inbuco/notifications')
      .set({ 'content-type': 'application/json', 'x-webhook-event': event, 'x-api-key': NOTIFY.notifyKey,
        'x-signature': createHmac('sha256', NOTIFY.webhookSecret).update(raw).digest('hex') }).send(raw);
  };
  const webhook = (body: unknown, token = WEBHOOK_TOKEN) =>
    request(app).post('/api/v1/integrations/logestechs/webhook').set({ 'content-type': 'application/json', 'x-webhook-token': token }).send(JSON.stringify(body));

  const placeDelivery = async (quantity = 2) => {
    addToCart(db, customer.id, productId, quantity);
    const placed = await request(app).post('/api/orders').set(auth(customer.token)).send({ addressId });
    expect(placed.status).toBe(201);
    return placed.body.data.id as string;
  };
  const confirmed = async (quantity = 2) => {
    const id = await placeDelivery(quantity);
    expect((await request(app).patch(`/api/orders/${id}/confirm`).set(auth(admin.token))).status).toBe(200);
    return id;
  };
  /** CONFIRMED -> INBUCO invoice approval -> PREPARING -> shipment job processed. */
  const preparing = async () => {
    const id = await confirmed();
    await notify('order.confirmed', [{ orderId: id, orderNumber: order().orderNumber, invoice: { id: 'inv', number: 'INV-1' } }]);
    await jobs.whenIdle();
    return id;
  };
  const sync = (id: string) => request(app).post(`/api/orders/${id}/shipment/sync-status`).set(auth(admin.token)).send({});
  const delivered = async () => {
    const id = await preparing();
    status = { status: 200, body: { id: 7001, status: 'DELIVERED_TO_RECIPIENT' } };
    expect((await sync(id)).status).toBe(200);
    expect(order().status).toBe('DELIVERED');
    return id;
  };

  beforeEach(() => {
    process.env.LOGESTECHS_SHIPMENT_CREATION_ENABLED = 'true';
    Object.assign(process.env, { LOGESTECHS_WEBHOOK_ENABLED: 'true', LOGESTECHS_WEBHOOK_TOKEN: WEBHOOK_TOKEN, LOGESTECHS_WEBHOOK_TOKEN_HEADER: 'x-webhook-token' });
    process.env.PRIVATE_UPLOADS_DIR = mkdtempSync(path.join(tmpdir(), 'ore-evidence-'));
    db = createInMemoryOrdersPrisma();
    customer = seedUser(db, 'CUSTOMER'); admin = seedUser(db, 'SUPER_ADMIN');
    productId = seedProduct(db, { price: '50.00', stock: 20 });
    addressId = seedAddress(db, customer.id);
    db.state.branches.push({ id: BRANCH, name: 'Main', addressLine: 'Street', isActive: true, isDefault: true, deletedAt: null, erpExternalId: 'inbuco-branch-1' });
    create = { status: 200, body: { id: 7001, barcode: 'LGT7001', invoice: 'INV-7001', expectedDeliveryDate: '2026-12-29' } };
    status = { status: 200, body: { id: 7001, status: 'APPROVED_BY_CUSTOMER_CARE_AND_WAITING_FOR_DISPATCHER' } };
    erp.submitOrder.mockClear(); erp.submitCancellation.mockClear();
    fcm.sendEachForMulticast.mockReset();
    fcm.sendEachForMulticast.mockImplementation(async ({ tokens }: { tokens: string[] }) => ({
      successCount: tokens.length, failureCount: 0, responses: tokens.map(() => ({ success: true })) }));
    transport.mockReset();
    transport.mockImplementation(async (input, init) => {
      const p = new URL(String(input)).pathname.replace('/api', '');
      if (p === '/secure/integration/packages' && init?.method === 'POST') return answer(create);
      if (p === '/secure/integration/packages/status') return answer(status);
      if (p === '/secure/integration/packages/cancel') return Response.json({ success: true });
      return new Response('{}', { status: 404 });
    });
    const database = db as unknown as PrismaClient;
    jobs = new JobQueue(database, { workerId: 'test' });
    const client = new LogestechsClient(new ProviderHttp('Logestechs', 'https://shipping.invalid/api', { 'X-API-Key': 'k' }, transport, { describeError: describeLogestechsError }));
    app = createApp({ config: env, appInfo, prisma: database, orderIntegration: new OrderIntegrationService(database, erp, VALUES),
      shippingClient: client, erpSource: {} as InbucoCatalogSource, notificationConfig: NOTIFY, jobs });
  });
  afterEach(() => {
    for (const key of ['LOGESTECHS_SHIPMENT_CREATION_ENABLED', 'LOGESTECHS_WEBHOOK_ENABLED', 'LOGESTECHS_WEBHOOK_TOKEN', 'LOGESTECHS_WEBHOOK_TOKEN_HEADER',
      'LOGESTECHS_WEBHOOK_TOKEN_FIELD', 'PRIVATE_UPLOADS_DIR']) delete process.env[key];
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('delivery order: shipping fees, confirmation, approval, shipment, expected delivery', () => {
    it.each([[1, 20], [3, 0], [4, 0]])('stores the settings fee at checkout (%i x 50 SAR -> %i SAR) and never overwrites it', async (quantity, fee) => {
      const id = await confirmed(quantity);
      expect(Number(order().deliveryFee)).toBe(fee);
      await notify('order.confirmed', [{ orderId: id, orderNumber: order().orderNumber }]);
      await jobs.whenIdle();
      expect(Number(order().deliveryFee)).toBe(fee); // carrier pricing never touches the customer fee
    });

    it('confirms without a quote, sends the SPL short address to INBUCO, then auto-prepares and creates the package', async () => {
      const id = await confirmed();
      const payload = erp.submitOrder.mock.calls[0]![0] as unknown as { order: { shipping_address?: Record<string, unknown> } };
      expect(JSON.stringify(payload)).toContain('ABCD1234');
      expect(createCalls()).toHaveLength(0);
      await notify('order.confirmed', [{ orderId: id, orderNumber: order().orderNumber, invoice: { id: 'inv', number: 'INV-1' } }]);
      expect(order().status).toBe('PREPARING');
      await jobs.whenIdle();
      expect(createCalls()).toHaveLength(1);
      const body = JSON.parse(createCalls()[0]![1]!.body as string);
      expect(body).toMatchObject({ shipmentType: 'COD', cod: 125, destinationAddress: { city: 'Cairo' } });
      expect(body.destinationAddress.addressLine1).toContain('Short address (SPL): ABCD1234');
      expect(body.destinationAddress.cityId).toBeUndefined(); // no invented provider ids
      expect(shipment()).toMatchObject({ operationStatus: 'SUCCEEDED', barcode: 'LGT7001', expectedDeliveryRaw: '2026-12-29', expectedDeliveryKind: 'DATE' });
      expect(db.state.backgroundJobs.find((j) => j.type === 'SHIPMENT_CREATE')).toMatchObject({ status: 'SUCCEEDED' });
    });

    it('announces the carrier expected delivery date once (timeline + localized notification), never an invented one', async () => {
      const id = await preparing();
      expect(notificationsOf('ORDER_PREPARING')).toHaveLength(1);
      expect(notificationsOf('ORDER_EXPECTED_DELIVERY')).toHaveLength(1);
      expect(notificationsOf('ORDER_EXPECTED_DELIVERY')[0]).toMatchObject({ data: expect.objectContaining({ expectedDeliveryDate: '2026-12-29' }) });
      expect(notificationsOf('ORDER_EXPECTED_DELIVERY')[0]!.body).toContain('Expected delivery: Tuesday, 29 December 2026.');
      status = { status: 200, body: { id: 7001, status: 'APPROVED_BY_CUSTOMER_CARE_AND_WAITING_FOR_DISPATCHER', expectedDeliveryDate: '2026-12-29' } };
      await sync(id); // the same date again: no second announcement
      expect(notificationsOf('ORDER_EXPECTED_DELIVERY')).toHaveLength(1);
      const tracking = (await request(app).get(`/api/orders/${id}/tracking`).set(auth(customer.token))).body.data;
      expect(tracking).toMatchObject({ expectedDeliveryDate: '2026-12-29', tracking: { trackingNumber: 'LGT7001', rawStatus: null, exception: null } });
      expect(tracking.timeline.map((e: { type: string }) => e.type)).toContain('EXPECTED_DELIVERY_UPDATED');
    });

    it('does not invent an estimate when the provider returns none or a duration', async () => {
      create = { status: 200, body: { id: 7001, barcode: 'LGT7001', expectedDeliveryDate: 3 } };
      const id = await preparing();
      expect(shipment()).toMatchObject({ expectedDeliveryRaw: '3', expectedDeliveryKind: null, expectedDeliveryAt: null });
      expect(notificationsOf('ORDER_EXPECTED_DELIVERY')).toHaveLength(0);
      expect((await request(app).get(`/api/orders/${id}`).set(auth(customer.token))).body.data.expectedDeliveryDate).toBeNull();
    });

    it('a timed-out creation is UNKNOWN: the job is dead-lettered, never blindly repeated, and visible to administrators', async () => {
      create = 'timeout';
      const id = await preparing();
      expect(shipment()).toMatchObject({ operationStatus: 'UNKNOWN', exceptionReason: 'CREATION_OUTCOME_UNKNOWN' });
      expect(db.state.backgroundJobs.find((j) => j.type === 'SHIPMENT_CREATE')).toMatchObject({ status: 'DEAD' });
      const job = db.state.backgroundJobs.find((j) => j.type === 'SHIPMENT_CREATE')!;
      await request(app).post(`/api/orders/admin/jobs/${job.id}/retry`).set(auth(admin.token)).send({});
      await jobs.whenIdle();
      expect(createCalls()).toHaveLength(1); // retry re-checks state: an unknown outcome is reconciled, never re-created
      const timeline = (await request(app).get(`/api/orders/${id}/timeline`).set(auth(admin.token))).body.data.entries;
      expect(timeline.some((e: { type: string }) => e.type === 'SHIPMENT_CREATION_FAILED')).toBe(true);
      expect(timeline.some((e: { kind: string; status: string }) => e.kind === 'JOB' && e.status === 'DEAD')).toBe(true);
    });

    it('an unconfigured provider is never called: the attempt is released and retried later', async () => {
      const database = db as unknown as PrismaClient;
      const unconfigured = new LogestechsClient(new ProviderHttp('Logestechs', 'https://shipping.invalid/api', { 'X-API-Key': '' }, transport));
      jobs = new JobQueue(database, { workerId: 'test' });
      app = createApp({ config: env, appInfo, prisma: database, orderIntegration: new OrderIntegrationService(database, erp, VALUES),
        shippingClient: unconfigured, erpSource: {} as InbucoCatalogSource, notificationConfig: NOTIFY, jobs });
      await preparing();
      expect(transport).not.toHaveBeenCalled();
      expect(shipment()).toMatchObject({ operationStatus: 'PENDING' });
      expect(db.state.backgroundJobs.find((j) => j.type === 'SHIPMENT_CREATE')).toMatchObject({ status: 'PENDING', attempts: 1 });
    });

    it('a duplicate or concurrent approval schedules one shipment and one PREPARING notification', async () => {
      const id = await confirmed();
      const payload = [{ orderId: id, orderNumber: order().orderNumber }];
      await Promise.all([notify('order.confirmed', payload), notify('order.confirmed', payload)]);
      await jobs.whenIdle();
      expect(db.state.statusHistory.filter((h) => h.toStatus === 'PREPARING' && h.eventType === 'STATUS_CHANGED')).toHaveLength(1);
      expect(db.state.backgroundJobs.filter((j) => j.type === 'SHIPMENT_CREATE')).toHaveLength(1);
      expect(createCalls()).toHaveLength(1);
      expect(notificationsOf('ORDER_PREPARING')).toHaveLength(1);
    });

    it('accepts only the documented event name order.confirmed (order.confirmation is not guessed as an alias)', async () => {
      const id = await confirmed();
      const alias = await notify('order.confirmation', [{ orderId: id, orderNumber: order().orderNumber }]);
      expect(alias.status).toBe(200);
      expect(alias.body).toMatchObject({ status: 'IGNORED' });
      expect(order().status).toBe('CONFIRMED');
      expect(db.state.erpSubmissions[0]!.erpConfirmedAt ?? null).toBeNull();
      expect(db.state.backgroundJobs.filter((j) => j.type === 'SHIPMENT_CREATE')).toHaveLength(0);
    });

    it('the deferred auto-prepare job finishes an approval that arrived while the order was PENDING', async () => {
      const id = await placeDelivery();
      db.state.erpSubmissions.push({ orderId: id, status: 'SUCCEEDED', attempts: 1 });
      await notify('order.confirmed', [{ orderId: id, orderNumber: order().orderNumber }]);
      const deferred = db.state.backgroundJobs.find((j) => j.type === 'ORDER_AUTO_PREPARE')!;
      expect(order().status).toBe('PENDING');
      await jobs.runDue(25, new Date(deferred.runAt.getTime() + 1));
      expect(db.state.backgroundJobs.find((j) => j.type === 'ORDER_AUTO_PREPARE')).toMatchObject({ status: 'PENDING', attempts: 1 }); // waiting, retried
      order().status = 'CONFIRMED'; // the local confirmation committed (its own continuation crashed)
      const job = db.state.backgroundJobs.find((j) => j.type === 'ORDER_AUTO_PREPARE')!;
      await jobs.runDue(25, new Date(job.runAt.getTime() + 1));
      expect(order().status).toBe('PREPARING');
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('pickup order', () => {
    it('keeps the branch, never creates a carrier shipment or a completion timer, and completes on verified collection', async () => {
      addToCart(db, customer.id, productId, 1);
      const id = (await request(app).post('/api/orders').set(auth(customer.token)).send({ fulfillmentType: 'PICKUP' })).body.data.id as string;
      expect(Number(order().deliveryFee)).toBe(0);
      await request(app).put(`/api/orders/${id}/pickup`).set(auth(admin.token)).send({ branchId: BRANCH });
      await request(app).patch(`/api/orders/${id}/confirm`).set(auth(admin.token));
      await notify('order.confirmed', [{ orderId: id, orderNumber: order().orderNumber }]);
      await jobs.whenIdle();
      expect(order().status).toBe('PREPARING');
      expect((await request(app).patch(`/api/orders/${id}/status`).set(auth(admin.token)).send({ status: 'READY_FOR_PICKUP' })).status).toBe(200);
      expect((await request(app).patch(`/api/orders/${id}/status`).set(auth(admin.token)).send({ status: 'PICKED_UP' })).status).toBe(200);
      expect(createCalls()).toHaveLength(0);
      expect(db.state.backgroundJobs.filter((j) => ['SHIPMENT_CREATE', 'ORDER_AUTO_COMPLETE'].includes(j.type))).toHaveLength(0);
      expect(db.state.pickups[0]).toMatchObject({ branchId: BRANCH, pickedUpAt: expect.any(Date) });
      expect(order()).toMatchObject({ completionSource: 'PICKUP_COLLECTION', finalizedAt: expect.any(Date), receivedAt: db.state.pickups[0]!.pickedUpAt });
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('Logestechs webhook', () => {
    it('is disabled (503) until the inbound token transport is configured, and rejects a wrong token (401)', async () => {
      delete process.env.LOGESTECHS_WEBHOOK_TOKEN_HEADER;
      expect((await webhook({ barcode: 'LGT7001' })).status).toBe(503);
      process.env.LOGESTECHS_WEBHOOK_TOKEN_HEADER = 'x-webhook-token';
      expect((await webhook({ barcode: 'LGT7001' }, 'wrong-token')).status).toBe(401);
      expect(db.state.logestechsWebhookEvents).toHaveLength(0);
    });

    it('persists before acknowledging, reads the authoritative status, and applies handover then delivery', async () => {
      const id = await preparing();
      status = { status: 200, body: { id: 7001, status: 'SCANNED_BY_DRIVER_AND_IN_CAR' } };
      const res = await webhook({ barcode: 'LGT7001', status: 'SCANNED_BY_DRIVER_AND_IN_CAR' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ received: true, id: expect.any(String) });
      await jobs.whenIdle();
      expect(db.state.logestechsWebhookEvents[0]).toMatchObject({ status: 'PROCESSED', orderId: id, rawStatus: 'SCANNED_BY_DRIVER_AND_IN_CAR' });
      expect(order().status).toBe('OUT_FOR_DELIVERY');
      expect(shipment().handedOverAt).toEqual(expect.any(Date));
      // Direct cancellation is no longer possible after the physical handover (5.2).
      expect((await request(app).post(`/api/orders/${id}/cancel`).set(auth(customer.token)).send({})).status).toBe(409);
      status = { status: 200, body: { id: 7001, status: 'DELIVERED_TO_RECIPIENT' } };
      await webhook({ barcode: 'LGT7001', status: 'DELIVERED_TO_RECIPIENT' });
      await jobs.whenIdle();
      expect(order()).toMatchObject({ status: 'DELIVERED', deliveryEventRef: expect.stringMatching(/^logestechs:/) });
    });

    it('treats an identical re-delivery as a duplicate and an out-of-order delivery converges on the current status', async () => {
      await preparing();
      status = { status: 200, body: { id: 7001, status: 'DELIVERED_TO_RECIPIENT' } };
      await webhook({ barcode: 'LGT7001', status: 'DELIVERED_TO_RECIPIENT' });
      await jobs.whenIdle();
      const duplicate = await webhook({ barcode: 'LGT7001', status: 'DELIVERED_TO_RECIPIENT' });
      expect(duplicate.body).toMatchObject({ duplicate: true });
      // An older event delivered late: the provider still says DELIVERED, so nothing regresses.
      await webhook({ barcode: 'LGT7001', status: 'SCANNED_BY_DRIVER_AND_IN_CAR' });
      await jobs.whenIdle();
      expect(order().status).toBe('DELIVERED');
      expect(db.state.statusHistory.filter((h) => h.toStatus === 'DELIVERED' && h.eventType === 'STATUS_CHANGED')).toHaveLength(1);
      expect(db.state.backgroundJobs.filter((j) => j.type === 'ORDER_AUTO_COMPLETE')).toHaveLength(1);
    });

    it('leaves an unknown shipment UNRESOLVED for administrators and ignores a body without documented identifiers', async () => {
      await webhook({ barcode: 'NOT-OURS' });
      await jobs.whenIdle();
      expect(db.state.logestechsWebhookEvents[0]).toMatchObject({ status: 'UNRESOLVED' });
      expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'PENDING', lastError: expect.stringContaining('No shipment') });
      await webhook({ packageRef: 'x' });
      await jobs.whenIdle();
      expect(db.state.logestechsWebhookEvents[1]).toMatchObject({ status: 'IGNORED' });
      const list = await request(app).get('/api/orders/admin/logestechs/webhook-events?status=UNRESOLVED').set(auth(admin.token));
      expect(list.body.data.items).toHaveLength(1);
    });

    it('supports a token sent as a top-level body member (configurable) and stores the body without the secret', async () => {
      delete process.env.LOGESTECHS_WEBHOOK_TOKEN_HEADER;
      process.env.LOGESTECHS_WEBHOOK_TOKEN_FIELD = 'webhookPassword';
      const res = await request(app).post('/api/v1/integrations/logestechs/webhook').set('content-type', 'application/json')
        .send(JSON.stringify({ barcode: 'X', webhookPassword: WEBHOOK_TOKEN }));
      expect(res.status).toBe(200);
      expect(JSON.stringify(db.state.logestechsWebhookEvents[0]!.payload)).not.toContain(WEBHOOK_TOKEN);
    });

    it('a custom body credential field never reaches storage, the admin API, jobs or audit (synthetic marker)', async () => {
      const MARKER = 'SYNTH-SECRET-MARKER-7f3a9c';
      delete process.env.LOGESTECHS_WEBHOOK_TOKEN_HEADER;
      process.env.LOGESTECHS_WEBHOOK_TOKEN = MARKER;
      process.env.LOGESTECHS_WEBHOOK_TOKEN_FIELD = 'customProof';
      const bad = await request(app).post('/api/v1/integrations/logestechs/webhook').set('content-type', 'application/json')
        .send(JSON.stringify({ barcode: 'X', customProof: 'wrong' }));
      expect(bad.status).toBe(401);
      const ok = await request(app).post('/api/v1/integrations/logestechs/webhook').set('content-type', 'application/json')
        .send(JSON.stringify({ barcode: 'X', customProof: MARKER, nested: { authToken: MARKER } }));
      expect(ok.status).toBe(200);
      await jobs.whenIdle();
      const list = await request(app).get('/api/orders/admin/logestechs/webhook-events').set(auth(admin.token));
      for (const value of [db.state.logestechsWebhookEvents, db.state.backgroundJobs, db.auditLogs, list.body, ok.body]) {
        expect(JSON.stringify(value)).not.toContain(MARKER);
      }
      expect(list.body.data.items[0]).not.toHaveProperty('payload');
      expect(list.body.data.items[0]).toMatchObject({ identifiers: { barcode: 'X' } });
    });

    it('a duplicate delivery re-creates a missing processing job (crash gap) instead of leaving the event stuck', async () => {
      await preparing();
      status = { status: 200, body: { id: 7001, status: 'SCANNED_BY_DRIVER_AND_IN_CAR' } };
      const body = { barcode: 'LGT7001', status: 'SCANNED_BY_DRIVER_AND_IN_CAR' };
      const first = await webhook(body);
      await jobs.whenIdle();
      // Simulate the job row lost after the event was persisted (e.g. restored from an older backup).
      const event = db.state.logestechsWebhookEvents.find((e) => e.id === first.body.id)!;
      Object.assign(event, { status: 'RECEIVED', processedAt: null });
      db.state.backgroundJobs.splice(db.state.backgroundJobs.findIndex((j) => j.dedupeKey === `logestechs-webhook:${event.id}`), 1);
      const again = await webhook(body);
      expect(again.body).toMatchObject({ duplicate: true });
      await jobs.whenIdle();
      expect(db.state.backgroundJobs.filter((j) => j.dedupeKey === `logestechs-webhook:${event.id}`)).toHaveLength(1);
      expect(event.status).toBe('PROCESSED');
    });

    it.each([
      ['RETURNED_BY_RECIPIENT', 'REFUSED'], ['DELIVERED_TO_SENDER', 'RETURNED_TO_SENDER'], ['CANCELLED', 'CANCELLED'],
    ])('%s is an exception (never a delivery, never an automatic cancellation)', async (raw, normalized) => {
      const id = await preparing();
      status = { status: 200, body: { id: 7001, status: raw } };
      await sync(id);
      expect(order().status).toBe('PREPARING');
      expect(shipment()).toMatchObject({ normalizedStatus: normalized, exceptionReason: `CARRIER_${raw}` });
      expect(db.state.statusHistory.some((h) => h.eventType === 'SHIPMENT_EXCEPTION' && h.customerVisible === false)).toBe(true);
    });

    it('recovers a handover whose order effect was interrupted after the carrier status was saved', async () => {
      const id = await preparing();
      // Crash simulation: the status change was persisted, the order transition never ran.
      Object.assign(shipment(), { providerStatus: 'SCANNED_BY_DRIVER_AND_IN_CAR', normalizedStatus: 'COLLECTED_BY_CARRIER', handedOverAt: new Date() });
      status = { status: 200, body: { id: 7001, status: 'SCANNED_BY_DRIVER_AND_IN_CAR' } };
      await sync(id);
      expect(order().status).toBe('OUT_FOR_DELIVERY');
      await sync(id);
      expect(db.state.statusHistory.filter((h) => h.toStatus === 'OUT_FOR_DELIVERY' && h.eventType === 'STATUS_CHANGED')).toHaveLength(1);
    });

    it('recovers an interrupted postponement exactly once (one timeline entry, one notification)', async () => {
      const id = await preparing();
      Object.assign(shipment(), { providerStatus: 'POSTPONED_DELIVERY', normalizedStatus: 'FAILED_ATTEMPT' });
      status = { status: 200, body: { id: 7001, status: 'POSTPONED_DELIVERY' } };
      await sync(id); await sync(id);
      expect(notificationsOf('ORDER_DELIVERY_POSTPONED')).toHaveLength(1);
      expect(db.state.statusHistory.filter((h) => h.eventType === 'SHIPMENT_UPDATE')).toHaveLength(1);
      expect(db.state.shipmentEvents.filter((e) => e.rawStatus === 'POSTPONED_DELIVERY')).toHaveLength(1);
    });

    it('a postponed delivery is shown and notified once; polling is the fallback for missed webhooks', async () => {
      const id = await preparing();
      status = { status: 200, body: { id: 7001, status: 'POSTPONED_DELIVERY' } };
      const polled = await (app.locals.shipments as { syncActive(): Promise<{ checked: number }> }).syncActive();
      expect(polled.checked).toBe(1);
      await sync(id);
      expect(notificationsOf('ORDER_DELIVERY_POSTPONED')).toHaveLength(1);
      expect(shipment()).toMatchObject({ normalizedStatus: 'FAILED_ATTEMPT' });
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('automatic 24-hour completion', () => {
    const dueJob = () => db.state.backgroundJobs.find((j) => j.type === 'ORDER_AUTO_COMPLETE')!;

    it('completes exactly when due, never early, once, with one notification', async () => {
      await delivered();
      const due = order().autoCompleteDueAt as Date;
      expect(due.getTime() - (order().receivedAt as Date).getTime()).toBe(24 * HOUR);
      await jobs.runDue(25, new Date(due.getTime() - 1000));
      expect(order().finalizedAt ?? null).toBeNull();
      await jobs.runDue(25, due);
      expect(order()).toMatchObject({ finalizedAt: due, completionSource: 'AUTO_TIMEOUT' });
      await jobs.runDue(25, new Date(due.getTime() + 48 * HOUR));
      expect(notificationsOf('ORDER_COMPLETED')).toHaveLength(1);
      expect(db.state.statusHistory.filter((h) => h.eventType === 'ORDER_COMPLETED')).toHaveLength(1);
    });

    it('survives a restart and two workers never complete twice', async () => {
      await delivered();
      const due = order().autoCompleteDueAt as Date;
      const database = db as unknown as PrismaClient;
      const a = new JobQueue(database, { workerId: 'a' }); const b = new JobQueue(database, { workerId: 'b' });
      // Fresh queues (a "restarted" process) get the same handlers through a new app instance.
      for (const queue of [a, b]) createApp({ config: env, appInfo, prisma: database, orderIntegration: new OrderIntegrationService(database, erp, VALUES), erpSource: {} as InbucoCatalogSource, notificationConfig: NOTIFY, jobs: queue });
      await Promise.all([a.runDue(25, due), b.runDue(25, due)]);
      expect(db.state.statusHistory.filter((h) => h.eventType === 'ORDER_COMPLETED')).toHaveLength(1);
      expect(notificationsOf('ORDER_COMPLETED')).toHaveLength(1);
    });

    it('customer confirmation completes immediately, cancels the timer, and is idempotent; it fabricates no carrier event', async () => {
      const id = await delivered();
      const events = db.state.shipmentEvents.length;
      const first = await request(app).post(`/api/orders/${id}/received`).set(auth(customer.token));
      expect(first.status).toBe(200);
      expect(first.body.data.completion).toMatchObject({ state: 'COMPLETED', source: 'CUSTOMER_CONFIRMATION' });
      expect(dueJob()).toMatchObject({ status: 'CANCELLED' });
      expect((await request(app).post(`/api/orders/${id}/received`).set(auth(customer.token))).status).toBe(200);
      expect(db.state.statusHistory.filter((h) => h.eventType === 'ORDER_COMPLETED')).toHaveLength(1);
      expect(db.state.shipmentEvents).toHaveLength(events);
      const other = seedUser(db, 'CUSTOMER');
      expect((await request(app).post(`/api/orders/${id}/received`).set(auth(other.token))).status).toBe(404);
    });

    it('an open after-sales request suspends the automatic completion (checked again later)', async () => {
      const id = await delivered();
      const res = await request(app).post(`/api/orders/${id}/refund-requests`).set(auth(customer.token))
        .send({ items: [{ orderItemId: db.state.orderItems[0]!.id, quantity: 1 }], reasonCode: 'DAMAGED', reason: 'Broken cap' });
      expect(res.status).toBe(201);
      const due = order().autoCompleteDueAt as Date;
      await jobs.runDue(25, due);
      expect(order().finalizedAt ?? null).toBeNull();
      expect(dueJob()).toMatchObject({ status: 'PENDING', runAt: new Date(due.getTime() + 24 * HOUR) });
      expect(db.state.statusHistory.some((h) => h.eventType === 'COMPLETION_BLOCKED' && h.customerVisible === false)).toBe(true);
    });

    it('a dispute committed between the timeout check and the completion still blocks it (decision taken under the lock)', async () => {
      await delivered();
      const due = order().autoCompleteDueAt as Date;
      const realCount = db.refundRequest.count.getMockImplementation()!;
      let injected = false;
      db.refundRequest.count.mockImplementation(async (args?: Record<string, unknown>) => {
        const result = await realCount(args);
        if (!injected) { // a competing customer request commits right after the first (unlocked) read
          injected = true;
          db.state.refundRequests.push({ id: 'race-req', orderId: order().id, userId: customer.id, status: 'REQUESTED', requestType: 'REFUND', requestedAmount: '10.00', approvedAmount: null, createdAt: new Date() });
        }
        return result;
      });
      await jobs.runDue(25, due);
      db.refundRequest.count.mockImplementation(realCount);
      expect(order().finalizedAt ?? null).toBeNull();
      expect(dueJob()).toMatchObject({ status: 'PENDING' });
    });

    it('a carrier exception committed during the timeout decision blocks the completion', async () => {
      await delivered();
      const due = order().autoCompleteDueAt as Date;
      const realCount = db.refundRequest.count.getMockImplementation()!;
      let injected = false;
      db.refundRequest.count.mockImplementation(async (args?: Record<string, unknown>) => {
        if (!injected) { injected = true; Object.assign(shipment(), { exceptionReason: 'CARRIER_RETURNED_BY_RECIPIENT' }); return 0; }
        return realCount(args);
      });
      await jobs.runDue(25, due);
      db.refundRequest.count.mockImplementation(realCount);
      expect(order().finalizedAt ?? null).toBeNull();
    });

    it('receipt confirmation racing the timeout completes once with one notification', async () => {
      const id = await delivered();
      const due = order().autoCompleteDueAt as Date;
      await Promise.all([request(app).post(`/api/orders/${id}/received`).set(auth(customer.token)), jobs.runDue(25, due)]);
      expect(db.state.statusHistory.filter((h) => h.eventType === 'ORDER_COMPLETED')).toHaveLength(1);
      expect(notificationsOf('ORDER_COMPLETED')).toHaveLength(1);
      expect(order().finalizedAt).toEqual(expect.any(Date));
    });

    it('never completes before due, nor an order whose delivery was not confirmed (no window opened by an ETA)', async () => {
      const id = await preparing();
      expect(order().autoCompleteDueAt ?? null).toBeNull(); // the expected delivery date never opens the window
      await jobs.runDue(25, new Date(Date.now() + 30 * 24 * HOUR));
      expect(order().finalizedAt ?? null).toBeNull();
      expect(id).toBeTruthy();
    });

    it('does not mark COD settlement beyond the existing delivered = paid invariant (no settlement record is fabricated)', async () => {
      await delivered();
      expect(db.state.payments[0]).toMatchObject({ status: 'PAID', collectedBy: null });
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('notifications, notes and tracking', () => {
    it('stores the admin note with the history row, sends it, and never exposes internal notes or integration errors', async () => {
      const id = await placeDelivery();
      await request(app).patch(`/api/orders/${id}/confirm`).set(auth(admin.token)).send({ note: 'Packed with care' });
      create = { status: 403, body: { error: 'Invalid payload' } };
      await notify('order.confirmed', [{ orderId: id, orderNumber: order().orderNumber, invoice: { id: 'x', number: 'INV-SECRET-REF' } }]);
      await jobs.whenIdle();
      expect(db.state.notifications.find((n) => n.data?.status === 'CONFIRMED')!.body).toContain('Packed with care');
      const own = (await request(app).get(`/api/orders/${id}`).set(auth(customer.token))).body.data;
      const raw = JSON.stringify(own);
      expect(raw).not.toContain('INV-SECRET-REF moved'); // internal note text
      expect(own.shipment).toMatchObject({ lastError: null, cost: null, exceptionReason: null });
      expect(own.operationalTimeline).toBeUndefined();
      expect(own.timeline.find((e: { status: string }) => e.status === 'CONFIRMED')).toMatchObject({ note: 'Packed with care', label: { en: 'Order confirmed', ar: 'تم تأكيد الطلب' } });
      const adminView = (await request(app).get(`/api/orders/${id}`).set(auth(admin.token))).body.data;
      expect(adminView.shipment.lastError).toContain('Invalid payload');
      expect(adminView.operationalTimeline.some((e: { internalNote: string | null }) => e.internalNote?.includes('INV-SECRET-REF'))).toBe(true);
    });

    it('the outbox job recreates a notification lost between the commit and the send (no duplicate when it exists)', async () => {
      const id = await preparing();
      const before = notificationsOf('ORDER_PREPARING').length;
      db.state.notifications.splice(db.state.notifications.findIndex((n) => n.data?.event === 'ORDER_PREPARING'), 1); // simulate the lost fast path
      await jobs.runDue(50, new Date(Date.now() + 1000));
      expect(notificationsOf('ORDER_PREPARING')).toHaveLength(before);
      await jobs.runDue(50, new Date(Date.now() + 2000)); // already done: nothing new
      expect(notificationsOf('ORDER_PREPARING')).toHaveLength(before);
      expect(id).toBeTruthy();
    });

    it('tracking is owner-only and the push payload routes to the order', async () => {
      const id = await preparing();
      const other = seedUser(db, 'CUSTOMER');
      expect((await request(app).get(`/api/orders/${id}/tracking`).set(auth(other.token))).status).toBe(404);
      expect((await request(app).get(`/api/orders/${id}/timeline`).set(auth(customer.token))).status).toBe(403);
      const preparingNotification = notificationsOf('ORDER_PREPARING')[0]!;
      expect(preparingNotification.data).toMatchObject({ orderId: id, status: 'PREPARING', event: 'ORDER_PREPARING', deepLink: `/orders/${id}` });
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('admin cancellation reason codes', () => {
    const cancel = (id: string, body: object) => request(app).patch(`/api/v1/admin/orders/${id}/status`).set(auth(admin.token)).send(body);

    it('lists the supported reason codes with localized labels', async () => {
      const res = await request(app).get('/api/v1/admin/orders/cancellation-reasons').set(auth(admin.token));
      expect(res.status).toBe(200);
      expect(res.body.data.map((r: { code: string }) => r.code)).toEqual(['CUSTOMER_REQUEST', 'LATE_DELIVERY', 'PRODUCT_UNAVAILABLE', 'PRICE_OR_DATA_ERROR', 'SUSPECTED_FRAUD', 'CUSTOMER_UNREACHABLE']);
      expect(res.body.data[0]).toMatchObject({ label: { en: 'Customer request', ar: expect.any(String) }, policy: '5.1' });
    });

    it('refuses a missing or invalid reason code (422) and accepts a valid one with a customer note', async () => {
      const id = await placeDelivery();
      const missing = await cancel(id, { status: 'CANCELLED', note: 'x' });
      expect(missing.status).toBe(422);
      expect(missing.body.error.details[0]).toMatchObject({ path: 'reasonCode', message: 'Reason code is required to cancel an order' });
      expect((await cancel(id, { status: 'CANCELLED', reasonCode: 'MADE_UP' })).status).toBe(422);
      const ok = await cancel(id, { status: 'CANCELLED', reasonCode: 'PRODUCT_UNAVAILABLE', note: 'Sorry, out of stock' });
      expect(ok.status).toBe(200);
      expect(order()).toMatchObject({ status: 'CANCELLED', cancelReasonCode: 'PRODUCT_UNAVAILABLE' });
      expect(db.state.statusHistory.at(-1)).toMatchObject({ toStatus: 'CANCELLED', note: 'Sorry, out of stock', reasonCode: 'PRODUCT_UNAVAILABLE', source: 'ADMIN' });
      expect(db.state.payments[0]).toMatchObject({ status: 'CANCELLED' }); // unpaid COD: nothing to refund
      expect(db.state.inventories[0]).toMatchObject({ reservedQuantity: 0 });
    });

    it('cancels a preparing order whose shipment is created but not handed over (carrier cancelled first)', async () => {
      const id = await preparing();
      expect((await cancel(id, { status: 'CANCELLED', reasonCode: 'CUSTOMER_REQUEST' })).status).toBe(200);
      expect(shipment()).toMatchObject({ cancelStatus: 'SUCCEEDED' });
    });

    it('refuses an administrator cancellation after the physical handover', async () => {
      const id = await preparing();
      shipment().handedOverAt = new Date();
      const res = await cancel(id, { status: 'CANCELLED', reasonCode: 'CUSTOMER_REQUEST' });
      expect(res.status).toBe(409);
      expect(res.body.error.details.reason).toBe('ORDER_HANDED_TO_CARRIER');
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('policy-based after-sales API', () => {
    const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
    const submit = (id: string, body: object, key?: string) => {
      const req = request(app).post(`/api/orders/${id}/after-sales/requests`).set(auth(customer.token));
      if (key) req.set('Idempotency-Key', key);
      return req.send(body);
    };
    const line = () => db.state.orderItems[0]!.id;

    it('exposes item-level eligibility with localized messages and the policy version', async () => {
      const id = await delivered();
      const res = await request(app).get(`/api/orders/${id}/after-sales/eligibility`).set(auth(customer.token));
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ policyVersion: 'KSA-v1.1-draft', items: [{ orderItemId: line(), maxReturnableQuantity: 2, estimatedRefundPerUnit: 50 }],
        actions: { returnForRefund: { status: 'REQUIRES_MANUAL_REVIEW' }, defectReport: { status: 'ELIGIBLE', requiresEvidence: true }, cancel: { status: 'INELIGIBLE' } } });
      expect(res.body.data.actions.cancel.message.ar).toBeTruthy();
      const other = seedUser(db, 'CUSTOMER');
      expect((await request(app).get(`/api/orders/${id}/after-sales/eligibility`).set(auth(other.token))).status).toBe(404);
    });

    it('requires photo evidence for a defect claim (422), accepts private evidence, and serves it only to the owner', async () => {
      const id = await delivered();
      const missing = await submit(id, { type: 'REFUND', reasonCode: 'DEFECTIVE', reason: 'Pump broken', items: [{ orderItemId: line(), quantity: 1 }] });
      expect(missing.status).toBe(422);
      const upload = await request(app).post(`/api/orders/${id}/after-sales/evidence`).set(auth(customer.token)).attach('file', PNG, 'photo.png');
      expect(upload.status).toBe(201);
      const svg = await request(app).post(`/api/orders/${id}/after-sales/evidence`).set(auth(customer.token)).attach('file', Buffer.from('<svg></svg>'), 'x.svg');
      expect(svg.status).toBe(422);
      const ok = await submit(id, { type: 'REFUND', reasonCode: 'DEFECTIVE', reason: 'Pump broken', items: [{ orderItemId: line(), quantity: 1 }], evidenceIds: [upload.body.data.id] });
      expect(ok.status).toBe(201);
      expect(ok.body.data).toMatchObject({ requestType: 'REFUND', underReview: false, requestedAmount: 50, evidence: [{ id: upload.body.data.id }] });
      const own = await request(app).get(`/api/orders/${id}/after-sales/evidence/${upload.body.data.id}`).set(auth(customer.token));
      expect(own.status).toBe(200); expect(own.headers['cache-control']).toBe('private, no-store');
      const other = seedUser(db, 'CUSTOMER');
      expect((await request(app).get(`/api/orders/${id}/after-sales/evidence/${upload.body.data.id}`).set(auth(other.token))).status).toBe(404);
      // Evidence cannot be reused for another request.
      const reuse = await submit(id, { type: 'REFUND', reasonCode: 'DEFECTIVE', reason: 'Again', items: [{ orderItemId: line(), quantity: 1 }], evidenceIds: [upload.body.data.id] });
      expect(reuse.status).toBe(422);
    });

    it('a change-of-mind return under the draft policy enters the manual-review queue (never rejected for the 2 vs 3 day conflict)', async () => {
      const id = await delivered();
      const res = await submit(id, { type: 'REFUND', reasonCode: 'CHANGE_OF_MIND', reason: 'Not for me', items: [{ orderItemId: line(), quantity: 2 }] });
      expect(res.status).toBe(201);
      expect(db.state.refundRequests[0]).toMatchObject({ reviewRequired: true, policyVersion: 'KSA-v1.1-draft' });
      const queue = await request(app).get('/api/orders/admin/refund-requests?reviewRequired=true').set(auth(admin.token));
      expect(queue.body.data.items).toHaveLength(1);
    });

    it('rejects an expired window only under an enforced, resolved policy, with the localized message', async () => {
      const id = await delivered();
      db.state.appSettings.push({ key: 'after_sales.policy', value: { changeOfMind: { windowDays: 3, enforcement: 'ENFORCE', personalCareExclusion: 'OFF' } } });
      order().receivedAt = new Date(Date.now() - 4 * 24 * HOUR);
      const res = await submit(id, { type: 'REFUND', reasonCode: 'CHANGE_OF_MIND', reason: 'Late', items: [{ orderItemId: line(), quantity: 1 }] });
      expect(res.status).toBe(409);
      expect(res.body.error.details).toMatchObject({ reason: 'POLICY_INELIGIBLE', messages: { ar: expect.stringContaining('انتهت المدة') } });
      expect(db.state.refundRequests).toHaveLength(0);
    });

    it('prevents over-claiming across concurrent partial requests and keeps refunds within the paid product value', async () => {
      const id = await delivered();
      const bodies = [1, 1, 1].map(() => ({ type: 'EXCHANGE', reasonCode: 'CHANGE_OF_MIND', reason: 'Other shade', items: [{ orderItemId: line(), quantity: 1 }] }));
      const results = await Promise.all(bodies.map((body) => submit(id, body)));
      expect(results.filter((r) => r.status === 201)).toHaveLength(2);
      expect(results.filter((r) => r.status === 409)).toHaveLength(1);
    });

    it.each([['50.00', 0, 'NONE'], ['80.00', 30, 'PENDING_MANUAL_SETTLEMENT'], ['30.00', -20, 'PENDING_MANUAL_SETTLEMENT']])(
      'exchange against a replacement at %s SAR records a price difference of %i (never charged automatically)', async (price, difference, state) => {
        const id = await delivered();
        const replacement = seedProduct(db, { price, stock: 5 });
        const res = await submit(id, { type: 'EXCHANGE', reasonCode: 'CHANGE_OF_MIND', reason: 'Prefer the other one',
          items: [{ orderItemId: line(), quantity: 1, replacementProductId: replacement }] });
        expect(res.status).toBe(201);
        expect(res.body.data.priceDifference).toMatchObject({ amount: difference, status: state });
        expect(res.body.data.requestedAmount).toBe(0);
      });

    it('refuses an exchange whose replacement is out of stock', async () => {
      const id = await delivered();
      const replacement = seedProduct(db, { price: '50.00', stock: 0 });
      const res = await submit(id, { type: 'EXCHANGE', reasonCode: 'DAMAGED', reason: 'x', evidenceIds: [], items: [{ orderItemId: line(), quantity: 1, replacementProductId: replacement }] });
      expect([409, 422]).toContain(res.status);
    });

    it('inspection records received units, restocks only resellable goods, caps the refund, and completes an exchange', async () => {
      const id = await delivered();
      const refund = await request(app).post(`/api/orders/${id}/refund-requests`).set(auth(customer.token))
        .send({ items: [{ orderItemId: line(), quantity: 2 }], reasonCode: 'CHANGE_OF_MIND', reason: 'Two units' });
      const requestId = refund.body.data.id as string;
      expect((await request(app).patch(`/api/orders/admin/refund-requests/${requestId}`).set(auth(admin.token)).send({ status: 'APPROVED', note: 'Accepted after review' })).status).toBe(200);
      const inspected = await request(app).post(`/api/orders/admin/refund-requests/${requestId}/inspection`).set(auth(admin.token))
        .send({ items: [{ orderItemId: line(), receivedQuantity: 1, inspectionOutcome: 'OPENED' }] });
      expect(inspected.status).toBe(200);
      expect(inspected.body.data).toMatchObject({ approvedAmount: 50, refundDueAt: expect.any(String) });
      expect(inspected.body.data.items[0]).toMatchObject({ receivedQuantity: 1, inspectionOutcome: 'OPENED', restockQuantity: 0 });
      expect((await request(app).post(`/api/orders/admin/refund-requests/${requestId}/inspection`).set(auth(admin.token))
        .send({ items: [{ orderItemId: line(), receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }] })).status).toBe(409);
      expect(db.state.inventories[0]!.erpAvailable).toBe(20); // no local stock movement: the ERP owns stock (restock recorded)
    });

    it('a delay cancellation for an unpaid COD order is reviewed and never claims money that was not collected', async () => {
      const id = await preparing();
      shipment().handedOverAt = new Date();
      order().status = 'OUT_FOR_DELIVERY';
      db.state.statusHistory.filter((h) => h.toStatus === 'CONFIRMED').forEach((h) => { h.createdAt = new Date(Date.now() - 30 * 24 * HOUR); });
      const res = await submit(id, { type: 'CANCELLATION', reason: 'Still not delivered after a month' });
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ requestType: 'CANCELLATION', underReview: true, requestedAmount: 0 });
      const requestId = res.body.data.id as string;
      await request(app).patch(`/api/orders/admin/refund-requests/${requestId}`).set(auth(admin.token)).send({ status: 'APPROVED', note: 'No force majeure' });
      const payout = await request(app).post(`/api/orders/admin/refund-requests/${requestId}/process`).set(auth(admin.token)).send({});
      expect(payout.status).toBe(409);
    });
  });
});
