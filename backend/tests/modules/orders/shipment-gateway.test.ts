/**
 * Logestechs Shipment Gateway: create / status / cancel through the real app (in-memory database, mocked transport).
 * Provider answers below are TEST FIXTURES: the collection documents no create/status/cancel response shapes.
 */
import { createHmac } from 'node:crypto';

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import type { InbucoCatalogSource } from '@/modules/erp/inbuco.client.js';
import type { InbucoOrderCreatedPayload } from '@/modules/integrations/inbuco.order-payload.js';
import {
  describeLogestechsError, extractPackageIdentifiers, extractProviderStatus, LogestechsClient, PROVIDER_STATUS_KEYS,
} from '@/modules/integrations/logestechs.client.js';
import { OrderIntegrationService } from '@/modules/integrations/order-integration.service.js';
import { ProviderHttp } from '@/modules/integrations/provider-http.js';
import { CANCELLABLE_PROVIDER_STATUS } from '@/modules/integrations/shipment.service.js';

import { addToCart, createInMemoryOrdersPrisma, seedAddress, seedProduct, seedUser } from './orders.test-helpers.js';

const API_KEY = 'logestechs-private-key';
const BASE = 'https://shipping.invalid/api';
const NOTIFY = { notifyKey: 'notify-key-123', webhookSecret: 'webhook-secret-xyz', connectionId: 'conn-42' };
const VALUES = { codPaymentMethod: 'cod-test', unpaidOrderStatus: 'unpaid-test', pickupOrderType: 'pickup-test' };
const SHIP_BRANCH = 'b0000000-0000-7000-8000-000000000001';
const quoteBody = { originBranchId: SHIP_BRANCH, shipmentReference: 'ABCD1234',
  originRegionId: 610, destinationRegionId: 610, destinationCityId: 8455, destinationVillageId: 418454, parcelTypeId: 416 };

const lookups: Record<string, unknown> = {
  '/secure/integration/address/regions': [{ id: 610, name: 'Riyadh', arabicName: 'الرياض' }],
  '/secure/integration/address/regions/610/cities': [{ id: 8455, name: 'Central Riyadh', arabicName: 'وسط الرياض', regionId: 610 }],
  '/secure/integration/address/cities/8455/villages': [{ id: 418454, name: 'Al Olaya', arabicName: 'العليا', cityId: 8455, regionId: 610 }],
  '/secure/integration/parcel-types': [{ id: 416, type: 'box 30', arabicType: 'بوكس', weight: 3, length: 30, width: 30, height: 5, isDeleted: false }],
};

type Answer = { status: number; body: unknown } | 'timeout' | 'network' | 'malformed';

describe('Logestechs shipment gateway', () => {
  let db: ReturnType<typeof createInMemoryOrdersPrisma>;
  let app: ReturnType<typeof createApp>;
  let customer: ReturnType<typeof seedUser>;
  let admin: ReturnType<typeof seedUser>;
  let addressId: string;
  let seq = 0;
  let create: Answer; let status: Answer; let cancel: Answer;
  const transport = vi.fn<typeof fetch>();
  const erp = {
    submitOrder: vi.fn(async (_payload: InbucoOrderCreatedPayload) => ({ providerStatus: 'PROCESSED' })),
    submitCancellation: vi.fn(async (_id: string) => ({ providerStatus: 'PROCESSED' })),
  };
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const calls = (suffix: string, method?: string) => transport.mock.calls.filter(([url, init]) =>
    new URL(String(url)).pathname.endsWith(suffix) && (!method || init?.method === method));
  const order = () => db.state.orders[0]!;
  const shipment = () => db.state.shipments[0]!;
  const createCalls = () => calls('/packages', 'POST');

  const answer = async (value: Answer) => {
    if (value === 'timeout') throw new DOMException('The operation timed out', 'TimeoutError');
    if (value === 'network') throw new TypeError('fetch failed');
    if (value === 'malformed') return new Response('<html>oops</html>', { status: 200 });
    return new Response(JSON.stringify(value.body), { status: value.status });
  };
  const notify = (event: string, data: unknown[]) => {
    const raw = JSON.stringify({ event, storeId: NOTIFY.connectionId, sentAt: new Date(Date.UTC(2026, 11, 4, 10, 0, seq++)).toISOString(), data });
    return request(app).post('/api/integrations/inbuco/notifications')
      .set({ 'content-type': 'application/json', 'x-webhook-event': event, 'x-api-key': NOTIFY.notifyKey,
        'x-signature': createHmac('sha256', NOTIFY.webhookSecret).update(raw).digest('hex') }).send(raw);
  };
  const act = (id: string, path = '', body?: object, token = admin.token) =>
    request(app).post(`/api/orders/${id}/shipment${path}`).set(auth(token)).send(body);
  const adminCancel = (id: string) => request(app).patch(`/api/admin/orders/${id}/status`).set(auth(admin.token)).send({ status: 'CANCELLED', reasonCode: 'CUSTOMER_REQUEST', note: 'Customer asked' });
  const setStatus = (id: string, next: string) => request(app).patch(`/api/orders/${id}/status`).set(auth(admin.token)).send({ status: next });

  /** Delivery order -> quote -> confirm (INBUCO PROCESSED), still waiting for INBUCO's order.confirmed. */
  const confirmedDelivery = async () => {
    const id = (await request(app).post('/api/orders').set(auth(customer.token)).send({ addressId })).body.data.id as string;
    expect((await request(app).post(`/api/orders/${id}/shipment-cost`).set(auth(admin.token)).send(quoteBody)).status).toBe(200);
    expect((await request(app).patch(`/api/orders/${id}/confirm`).set(auth(admin.token))).status).toBe(200);
    return id;
  };
  /** INBUCO's invoice approval (order.confirmed) moves a CONFIRMED order to PREPARING automatically. */
  const preparingDelivery = async () => {
    const id = await confirmedDelivery();
    await notify('order.confirmed', [{ orderId: id, orderNumber: order().orderNumber, branchId: 'inbuco-branch-1' }]);
    expect(order().status).toBe('PREPARING');
    return id;
  };
  /** Lets the detached order.preparing handler finish. */
  const settled = () => vi.waitFor(() => expect(['SUCCEEDED', 'FAILED', 'UNKNOWN']).toContain(shipment().operationStatus));

  beforeEach(() => {
    process.env.LOGESTECHS_SHIPMENT_CREATION_ENABLED = 'true';
    db = createInMemoryOrdersPrisma();
    customer = seedUser(db, 'CUSTOMER'); admin = seedUser(db, 'SUPER_ADMIN');
    addToCart(db, customer.id, seedProduct(db, { price: '50.00', stock: 10 }), 2);
    addressId = seedAddress(db, customer.id);
    db.state.branches.push({ id: SHIP_BRANCH, name: 'Main', addressLine: 'Street', isActive: true, deletedAt: null, erpExternalId: 'inbuco-branch-1' });
    create = { status: 200, body: { id: 7001, barcode: 'LGT7001', invoice: 'INV-7001' } };
    status = { status: 200, body: { id: 7001, status: CANCELLABLE_PROVIDER_STATUS } };
    cancel = { status: 200, body: { success: true } };
    erp.submitOrder.mockClear(); erp.submitCancellation.mockClear();
    transport.mockReset();
    transport.mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      const path = url.pathname.replace('/api', '');
      if (path === '/secure/integration/packages/cost') return Response.json({ cost: 25.5 });
      if (path === '/secure/integration/packages' && init?.method === 'POST') return answer(create);
      if (path === '/secure/integration/packages/status') return answer(status);
      if (path === '/secure/integration/packages/cancel') return answer(cancel);
      return path in lookups ? Response.json(lookups[path]) : new Response('{}', { status: 404 });
    });
    const database = db as unknown as PrismaClient;
    const client = new LogestechsClient(new ProviderHttp('Logestechs', BASE, { 'X-API-Key': API_KEY }, transport, { describeError: describeLogestechsError }));
    app = createApp({ config: env, appInfo, prisma: database, orderIntegration: new OrderIntegrationService(database, erp, VALUES),
      shippingClient: client, erpSource: {} as InbucoCatalogSource, notificationConfig: NOTIFY });
  });
  afterEach(() => { delete process.env.LOGESTECHS_SHIPMENT_CREATION_ENABLED; });

  describe('order.preparing handoff and creation', () => {
    it('creates exactly one package after INBUCO confirms, with the documented request mapped from the order', async () => {
      const id = await confirmedDelivery();
      expect(createCalls()).toHaveLength(0); // never before INBUCO's order.confirmed
      expect(order().status).toBe('CONFIRMED');
      await notify('order.confirmed', [{ orderId: id, orderNumber: order().orderNumber, branchId: 'inbuco-branch-1' }]);
      expect(order().status).toBe('PREPARING'); // the invoice approval moves the order and schedules the shipment job
      await settled();
      expect(createCalls()).toHaveLength(1);
      const [url, init] = createCalls()[0]!;
      expect(String(url)).toBe(`${BASE}/secure/integration/packages`);
      expect(init?.headers).toMatchObject({ 'X-API-Key': API_KEY });
      expect(JSON.parse(init!.body as string)).toEqual({
        receiverName: 'Sarah Nour', receiverPhone: '01011112222', shipmentType: 'COD',
        // 2 x 50.00 + shipping fee 20.00 (settings: 100.00 < 150.00) + fixed COD fee 5.00: the stored order total the
        // courier collects. The quoted carrier cost (25.50) is not charged to the customer.
        cod: 125,
        // District and SPL short address travel in the address text (no documented field); city by name plus the ids of the
        // optional earlier quote.
        destinationAddress: { addressLine1: '90th Street, 12, Floor 3, Apartment 302, New Cairo, Near the mall, Short address (SPL): ABCD1234',
          city: 'Cairo', cityId: 8455, villageId: 418454 },
        pkg: { parcelTypeId: 416 },
      });
      expect(shipment()).toMatchObject({ operationStatus: 'SUCCEEDED', externalId: '7001', barcode: 'LGT7001', invoice: 'INV-7001',
        createAttempts: 1, cod: 125, createResponse: { id: 7001 }, lastError: null, cost: 25.5 });
      expect(shipment().createRequest).toMatchObject({ shipmentType: 'COD' });
      expect(JSON.stringify(shipment())).not.toContain(API_KEY);
      // The order stays PREPARING (the admin dispatches it) and stock is untouched by the shipment.
      expect(order().status).toBe('PREPARING');
      expect(db.state.inventories[0]).toMatchObject({ erpAvailable: 10, reservedQuantity: 0 });
      const detail = await request(app).get(`/api/orders/${id}`).set(auth(admin.token));
      expect(detail.body.data.shipment).toMatchObject({ externalId: '7001', barcode: 'LGT7001', operationStatus: 'SUCCEEDED', createAttempts: 1 });
    });

    it('a duplicate order.confirmed or a manual retry never creates a second package', async () => {
      const id = await preparingDelivery(); await settled();
      await notify('order.confirmed', [{ orderId: id, orderNumber: order().orderNumber }]);
      const again = await act(id);
      expect(again.status).toBe(200);
      expect(createCalls()).toHaveLength(1);
      expect(shipment().createAttempts).toBe(1);
    });

    it('two concurrent manual attempts create one package', async () => {
      const id = await preparingDelivery(); await settled();
      db.state.shipments[0]!.operationStatus = 'PENDING'; db.state.shipments[0]!.externalId = null; db.state.shipments[0]!.barcode = null;
      db.state.shipments[0]!.invoice = null; db.state.shipments[0]!.createAttempts = 0; createCalls().length = 0; transport.mockClear();
      const results = await Promise.all([act(id), act(id)]);
      expect(results.every((r) => [200, 409].includes(r.status))).toBe(true);
      expect(createCalls()).toHaveLength(1);
    });

    it('does not create a package when creation is disabled', async () => {
      delete process.env.LOGESTECHS_SHIPMENT_CREATION_ENABLED;
      const id = await preparingDelivery();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(createCalls()).toHaveLength(0);
      const manual = await act(id);
      expect(manual.status).toBe(409); expect(manual.body.message).toContain('disabled');
    });

    it('never ships pickup orders', async () => {
      const branchId = SHIP_BRANCH;
      const { body } = await request(app).post('/api/orders').set(auth(customer.token)).send({ fulfillmentType: 'PICKUP' });
      await request(app).put(`/api/orders/${body.data.id}/pickup`).set(auth(admin.token)).send({ branchId });
      await request(app).patch(`/api/orders/${body.data.id}/confirm`).set(auth(admin.token));
      await notify('order.confirmed', [{ orderId: body.data.id, orderNumber: order().orderNumber }]);
      expect(order().status).toBe('PREPARING'); // automatic for pickup too, but no shipment job is scheduled
      expect(db.state.backgroundJobs.filter((j) => j.type === 'SHIPMENT_CREATE')).toHaveLength(0);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(createCalls()).toHaveLength(0);
      const manual = await act(body.data.id);
      expect(manual.status).toBe(400); expect(manual.body.message).toContain('Pickup');
    });

    it('requires INBUCO confirmation and a PREPARING order', async () => {
      const id = await confirmedDelivery(); // CONFIRMED, not PREPARING yet
      const early = await act(id);
      expect(early.status).toBe(409); expect(early.body.message).toContain('PREPARING');
      expect(createCalls()).toHaveLength(0);
      order().status = 'PREPARING'; db.state.erpSubmissions[0]!.status = 'FAILED';
      expect((await act(id)).body.message).toContain('INBUCO has not accepted');
      expect(createCalls()).toHaveLength(0);
    });

    it('is staff only', async () => {
      const id = await preparingDelivery(); await settled();
      expect((await act(id, '', undefined, customer.token)).status).toBe(403);
    });
  });

  describe('provider failures', () => {
    it.each<[string, Answer, string]>([
      ['timeout', 'timeout', 'UNKNOWN'], ['network failure', 'network', 'UNKNOWN'], ['malformed JSON', 'malformed', 'UNKNOWN'],
      ['HTTP 5xx', { status: 502, body: {} }, 'UNKNOWN'],
      ['no identifier in a 200 answer', { status: 200, body: { success: true } }, 'UNKNOWN'],
      ['HTTP 4xx rejection', { status: 403, body: { error: `Invalid payload ${API_KEY}` } }, 'FAILED'],
    ])('does not record a shipment after %s', async (_label, answerValue, outcome) => {
      create = answerValue;
      await preparingDelivery(); await settled();
      expect(shipment()).toMatchObject({ operationStatus: outcome, lastError: expect.any(String) });
      expect(shipment().externalId ?? null).toBeNull(); expect(shipment().barcode ?? null).toBeNull();
      expect(JSON.stringify(shipment())).not.toContain(API_KEY);
      expect(order().status).toBe('PREPARING');
      // The carrier package is optional: an explicit rejection leaves no package, so the order can still be dispatched;
      // an unknown outcome may have created one, so it must be reconciled first.
      const dispatch = await setStatus(order().id, 'OUT_FOR_DELIVERY');
      if (outcome === 'FAILED') {
        expect(dispatch.status).toBe(200); expect(order().status).toBe('OUT_FOR_DELIVERY');
      } else {
        expect(dispatch.status).toBe(409); expect(dispatch.body.error.details.reason).toBe('SHIPMENT_OUTCOME_UNKNOWN');
        expect(order().status).toBe('PREPARING');
      }
    });

    it('keeps the provider answer of a successful-looking response without identifiers for reconciliation', async () => {
      create = { status: 200, body: { success: true } };
      await preparingDelivery(); await settled();
      expect(shipment().createResponse).toEqual({ success: true });
    });

    it('never re-creates after an unknown outcome, but allows a retry after an explicit rejection', async () => {
      create = 'timeout';
      const id = await preparingDelivery(); await settled();
      const retry = await act(id);
      expect(retry.status).toBe(409); expect(retry.body.message).toContain('unknown outcome');
      expect(createCalls()).toHaveLength(1);

      db.state.shipments[0]!.operationStatus = 'FAILED';
      create = { status: 200, body: { id: 7002, barcode: 'LGT7002' } };
      expect((await act(id)).status).toBe(200);
      expect(createCalls()).toHaveLength(2);
      expect(shipment()).toMatchObject({ operationStatus: 'SUCCEEDED', externalId: '7002', createAttempts: 2 });
    });

    it('links an existing provider package after an unknown outcome, verified through the status endpoint', async () => {
      create = 'timeout';
      const id = await preparingDelivery(); await settled();
      expect((await act(id, '/link', { id: '1', barcode: '2' })).status).toBe(422);
      status = { status: 404, body: { error: 'not found' } };
      expect((await act(id, '/link', { barcode: 'LGT-X' })).status).toBe(503);
      expect(shipment().operationStatus).toBe('UNKNOWN');
      status = { status: 200, body: { id: 9, status: CANCELLABLE_PROVIDER_STATUS } };
      const linked = await act(id, '/link', { barcode: 'LGT-X' });
      expect(linked.status).toBe(200);
      expect(shipment()).toMatchObject({ operationStatus: 'SUCCEEDED', barcode: 'LGT-X', providerStatus: CANCELLABLE_PROVIDER_STATUS });
      expect(createCalls()).toHaveLength(1);
    });

    it('fails closed without an API key', async () => {
      const database = db as unknown as PrismaClient;
      const client = new LogestechsClient(new ProviderHttp('Logestechs', BASE, { 'X-API-Key': '' }, transport));
      const unconfigured = createApp({ config: env, appInfo, prisma: database, orderIntegration: new OrderIntegrationService(database, erp, VALUES),
        shippingClient: client, erpSource: {} as InbucoCatalogSource, notificationConfig: NOTIFY });
      const id = await preparingDelivery(); await settled();
      db.state.shipments[0]!.operationStatus = 'PENDING'; transport.mockClear();
      const res = await request(unconfigured).post(`/api/orders/${id}/shipment`).set(auth(admin.token));
      expect(res.status).toBe(503); expect(res.body.message).toContain('not configured');
      expect(transport).not.toHaveBeenCalled();
    });
  });

  describe('status', () => {
    it('stores the raw and normalized status and records the physical handover (PREPARING -> OUT_FOR_DELIVERY)', async () => {
      const id = await preparingDelivery(); await settled();
      status = { status: 200, body: { id: 7001, status: 'SCANNED_BY_DRIVER_AND_IN_CAR' } };
      const res = await act(id, '/sync-status');
      expect(res.status).toBe(200);
      expect(String(calls('/packages/status')[0]![0])).toBe(`${BASE}/secure/integration/packages/status?id=7001`);
      expect(shipment()).toMatchObject({ providerStatus: 'SCANNED_BY_DRIVER_AND_IN_CAR', normalizedStatus: 'COLLECTED_BY_CARRIER',
        handedOverAt: expect.any(Date), statusSyncedAt: expect.any(Date) });
      expect(order().status).toBe('OUT_FOR_DELIVERY');
      expect(db.state.shipmentEvents).toHaveLength(2); // CREATE + the status change
      await act(id, '/sync-status'); // the same status again: no new event, no second transition
      expect(db.state.shipmentEvents).toHaveLength(2);
      expect(db.state.statusHistory.filter((h) => h.toStatus === 'OUT_FOR_DELIVERY' && h.eventType === 'STATUS_CHANGED')).toHaveLength(1);
    });

    it('leaves the order alone for a status with no order effect', async () => {
      const id = await preparingDelivery(); await settled();
      status = { status: 200, body: { id: 7001, status: CANCELLABLE_PROVIDER_STATUS } };
      await act(id, '/sync-status');
      expect(shipment()).toMatchObject({ providerStatus: CANCELLABLE_PROVIDER_STATUS, normalizedStatus: 'AWAITING_PICKUP' });
      expect(shipment().handedOverAt ?? null).toBeNull();
      expect(order().status).toBe('PREPARING');
    });

    it('keeps the previous status and stores the raw answer when the status cannot be identified', async () => {
      const id = await preparingDelivery(); await settled();
      status = { status: 200, body: { id: 7001, status: 'SOMETHING_NEW' } };
      await act(id, '/sync-status');
      expect(shipment()).toMatchObject({ statusResponse: { status: 'SOMETHING_NEW' } });
      expect(shipment().providerStatus ?? null).toBeNull();
    });

    it('delivers the order on DELIVERED_TO_RECIPIENT (even without a handover scan) and opens the 24-hour window once', async () => {
      const id = await preparingDelivery(); await settled();
      status = { status: 200, body: { id: 7001, status: 'DELIVERED_TO_RECIPIENT' } };
      await act(id, '/sync-status');
      expect(order()).toMatchObject({ status: 'DELIVERED', receivedAt: expect.any(Date), autoCompleteDueAt: expect.any(Date) });
      expect(order().finalizedAt ?? null).toBeNull();
      expect(order().autoCompleteDueAt.getTime() - order().receivedAt.getTime()).toBe(24 * 3_600_000);
      expect(db.state.payments[0]).toMatchObject({ status: 'PAID' });
      expect(shipment()).toMatchObject({ normalizedStatus: 'DELIVERED', deliveredAt: expect.any(Date) });
      const dueAt = order().autoCompleteDueAt;
      await act(id, '/sync-status'); // duplicate answer: no second transition, deadline unchanged
      expect(db.state.statusHistory.filter((h) => h.toStatus === 'DELIVERED' && h.eventType === 'STATUS_CHANGED')).toHaveLength(1);
      expect(order().autoCompleteDueAt).toEqual(dueAt);
      expect(db.state.backgroundJobs.filter((j) => j.type === 'ORDER_AUTO_COMPLETE')).toHaveLength(1);
    });

    it('rejects syncing an order without a shipment', async () => {
      const id = await confirmedDelivery();
      const res = await act(id, '/sync-status');
      expect(res.status).toBe(409); expect(transport.mock.calls.filter(([u]) => String(u).includes('/status'))).toHaveLength(0);
    });

    it('surfaces a provider failure while syncing', async () => {
      const id = await preparingDelivery(); await settled();
      status = 'timeout';
      expect((await act(id, '/sync-status')).status).toBe(503);
    });
  });

  describe('cancellation', () => {
    it('cancels the provider package before cancelling the order', async () => {
      const id = await preparingDelivery(); await settled();
      status = { status: 200, body: { id: 7001, status: 'CANCELLED' } };
      const res = await adminCancel(id);
      expect(res.status).toBe(200);
      const [url, init] = calls('/packages/cancel')[0]!;
      expect(String(url)).toBe(`${BASE}/secure/integration/packages/cancel?id=7001`);
      expect(init?.method).toBe('PUT');
      expect(shipment()).toMatchObject({ cancelStatus: 'SUCCEEDED', cancelledAt: expect.any(Date), providerStatus: 'CANCELLED' });
      expect(order().status).toBe('CANCELLED');
      expect(erp.submitCancellation).toHaveBeenCalledTimes(1);
    });

    it('refuses a package the provider status says is past dispatcher assignment, without calling the provider', async () => {
      const id = await preparingDelivery(); await settled();
      db.state.shipments[0]!.providerStatus = 'SCANNED_BY_DRIVER_AND_IN_CAR';
      const res = await adminCancel(id);
      expect(res.status).toBe(409); expect(res.body.message).toContain('SCANNED_BY_DRIVER_AND_IN_CAR');
      expect(calls('/packages/cancel')).toHaveLength(0);
      expect(order().status).toBe('PREPARING');
      expect(erp.submitCancellation).not.toHaveBeenCalled();
    });

    it('keeps the order and exposes the provider rejection', async () => {
      const id = await preparingDelivery(); await settled();
      cancel = { status: 400, body: { error: 'Package already picked up' } };
      const res = await adminCancel(id);
      expect(res.status).toBe(503); expect(res.body.message).toContain('Package already picked up');
      expect(order().status).toBe('PREPARING');
      expect(shipment()).toMatchObject({ cancelStatus: 'FAILED', cancelLastError: expect.stringContaining('already picked up') });
      expect(erp.submitCancellation).not.toHaveBeenCalled();
    });

    it('is idempotent and the explicit endpoint never calls the provider twice', async () => {
      const id = await preparingDelivery(); await settled();
      expect((await act(id, '/cancel')).status).toBe(200);
      expect((await act(id, '/cancel')).status).toBe(200);
      expect(calls('/packages/cancel')).toHaveLength(1);
      expect((await setStatus(id, 'OUT_FOR_DELIVERY')).status).toBe(409); // a cancelled package cannot be dispatched
    });

    it('does not touch the provider when the order never had a shipment', async () => {
      const id = await confirmedDelivery();
      expect((await adminCancel(id)).status).toBe(200);
      expect(calls('/packages/cancel')).toHaveLength(0);
      expect(order().status).toBe('CANCELLED');
    });

    it('refuses to cancel while a package may exist with an unknown creation outcome', async () => {
      create = 'timeout';
      const id = await preparingDelivery(); await settled();
      const res = await adminCancel(id);
      expect(res.status).toBe(409); expect(order().status).toBe('PREPARING');
    });
  });

  describe('dispatch', () => {
    it('can dispatch once the shipment exists and stock is not deducted again', async () => {
      const id = await preparingDelivery(); await settled();
      expect((await setStatus(id, 'OUT_FOR_DELIVERY')).status).toBe(200);
      expect(order().status).toBe('OUT_FOR_DELIVERY');
      expect(db.state.movements.filter((m) => m.type === 'SALE')).toHaveLength(1);
    });
  });

  describe('contract helpers', () => {
    it('reads identifiers only from the documented names', () => {
      expect(extractPackageIdentifiers({ id: 5, barcode: 'B', invoice: 'I' })).toEqual({ id: '5', barcode: 'B', invoice: 'I' });
      expect(extractPackageIdentifiers({ package: { id: 5 } })).toBeNull();
      expect(extractPackageIdentifiers({ id: 0, barcode: '' })).toBeNull();
      expect(extractPackageIdentifiers('x')).toBeNull();
    });
    it('only recognizes statuses from the provider list', () => {
      expect(extractProviderStatus({ status: 'CANCELLED' })).toBe('CANCELLED');
      expect(extractProviderStatus('DELIVERED_TO_RECIPIENT')).toBe('DELIVERED_TO_RECIPIENT');
      expect(extractProviderStatus({ a: 'CANCELLED', b: 'COMPLETED' })).toBeNull();
      expect(extractProviderStatus({ status: 'MADE_UP' })).toBeNull();
      expect(PROVIDER_STATUS_KEYS).toHaveLength(11);
    });
  });
});
