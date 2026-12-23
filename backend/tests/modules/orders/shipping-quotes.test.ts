import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '@/app.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { describeLogestechsError, LogestechsClient, TtlCache } from '@/modules/integrations/logestechs.client.js';
import { OrderIntegrationService } from '@/modules/integrations/order-integration.service.js';
import { ProviderHttp } from '@/modules/integrations/provider-http.js';
import type { InbucoOrderCreatedPayload } from '@/modules/integrations/inbuco.order-payload.js';
import { addToCart, createInMemoryOrdersPrisma, seedAddress, seedUser, seedProduct } from './orders.test-helpers.js';

const API_KEY = 'logestechs-private-key';
const BASE = 'https://shipping.invalid/api';

/** Shapes mirror live Logestechs responses (trimmed to the fields the integration reads). */
const provider = {
  '/secure/integration/address/regions': [
    { id: 610, name: 'Riyadh', arabicName: 'الرياض', prefix: 'SA' },
    { id: 443, name: 'Makkah', arabicName: 'مكة المكرمة', prefix: 'SA' },
  ],
  '/secure/integration/address/regions/610/cities': [{ id: 8455, name: 'Central Riyadh', arabicName: 'وسط الرياض', regionId: 610 }],
  '/secure/integration/address/regions/443/cities': [{ id: 7155, name: 'Makkah', arabicName: 'مكة المكرمة', regionId: 443 }],
  '/secure/integration/address/cities/8455/villages': [{ id: 418454, name: 'Al Olaya', arabicName: 'العليا', cityId: 8455, regionId: 610 }],
  '/secure/integration/address/cities/7155/villages': [{ id: 900001, name: 'Al Aziziyah', arabicName: 'العزيزية', cityId: 7155, regionId: 443 }],
  '/secure/integration/address/cities': [{ id: 8455, name: 'Central Riyadh', arabicName: 'وسط الرياض', regionId: 610 }],
  '/secure/integration/packages/service-type': [],
  '/secure/integration/vehicle-types': [{ id: 818, name: 'car', arabicName: 'مركبة' }],
  '/secure/integration/parcel-types': [
    { id: 416, type: 'box 30', arabicType: 'بوكس صغير', weight: 3, length: 30, width: 30, height: 5, isDeleted: false },
    { id: 999, type: 'retired', arabicType: 'retired', isDeleted: true },
  ],
} as Record<string, unknown>;

const SHIP_BRANCH = 'b0000000-0000-7000-8000-000000000001';
/** Test-only provider values for cases the INBUCO collection does not document (configured via env in real use). */
const VALUES = { codPaymentMethod: 'cod-test', unpaidOrderStatus: 'unpaid-test', pickupOrderType: 'pickup-test' };
const validQuote = { originBranchId: SHIP_BRANCH, shipmentReference: 'ABCD1234',
  originRegionId: 610, destinationRegionId: 610, destinationCityId: 8455, destinationVillageId: 418454 };

describe('Logestechs shipping quotes', () => {
  let db: ReturnType<typeof createInMemoryOrdersPrisma>;
  let app: ReturnType<typeof createApp>;
  let customer: ReturnType<typeof seedUser>;
  let admin: ReturnType<typeof seedUser>;
  let addressId: string;
  let cost: { status: number; body: unknown } | 'timeout';
  let gate: Promise<void> = Promise.resolve();
  const transport = vi.fn<typeof fetch>();
  const erp = { submitOrder: vi.fn(async (_payload: InbucoOrderCreatedPayload) => ({ providerStatus: 'PROCESSED' })) };
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const quote = (id: string, body: object = validQuote, token = admin.token) =>
    request(app).post(`/api/orders/${id}/shipment-cost`).set(auth(token)).send(body);
  const confirm = (id: string) => request(app).patch(`/api/orders/${id}/confirm`).set(auth(admin.token));
  const lookup = (path: string, token = admin.token) => request(app).get(`/api/orders/admin/shipping${path}`).set(auth(token));
  const costCalls = () => transport.mock.calls.filter(([url]) => String(url).endsWith('/packages/cost'));
  const placeDelivery = async () => (await request(app).post('/api/orders').set(auth(customer.token)).send({ addressId })).body.data.id as string;

  const build = (apiKey: string | undefined = API_KEY) => {
    const database = db as unknown as PrismaClient;
    const client = new LogestechsClient(new ProviderHttp('Logestechs', BASE, { 'X-API-Key': apiKey }, transport,
      { describeError: describeLogestechsError }));
    app = createApp({ config: env, appInfo, prisma: database, orderIntegration: new OrderIntegrationService(database, erp, VALUES), shippingClient: client });
  };

  beforeEach(() => {
    db = createInMemoryOrdersPrisma();
    customer = seedUser(db, 'CUSTOMER'); admin = seedUser(db, 'SUPER_ADMIN');
    addToCart(db, customer.id, seedProduct(db, { price: '50.00', stock: 10 }), 2);
    addressId = seedAddress(db, customer.id);
    db.state.branches.push({ id: SHIP_BRANCH, name: 'Main', addressLine: 'Street', isActive: true, deletedAt: null, erpExternalId: 'inbuco-branch-1' });
    cost = { status: 200, body: { cost: 25.5 } };
    gate = Promise.resolve();
    erp.submitOrder.mockReset(); erp.submitOrder.mockResolvedValue({ providerStatus: 'PROCESSED' });
    transport.mockReset();
    transport.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace('/api', '');
      if (path === '/secure/integration/packages/cost') {
        await gate;
        if (cost === 'timeout') throw new DOMException('The operation timed out', 'TimeoutError');
        return new Response(JSON.stringify(cost.body), { status: cost.status });
      }
      if (path === '/secure/integration/address/villages') {
        const size = Number(url.searchParams.get('pageSize'));
        return Response.json({ data: Array.from({ length: size }, (_, i) => ({ id: 1000 + i, name: `Village ${i}`, cityId: 8455 })),
          moneyInfo: null, totalRecordsNo: 0 });
      }
      return path in provider ? Response.json(provider[path]) : new Response('{}', { status: 404 });
    });
    build();
  });

  describe('address data', () => {
    it('loads normalized regions with the backend API key and caches reference data', async () => {
      const first = await lookup('/regions');
      expect(first.status).toBe(200);
      expect(first.body.data).toEqual([
        { id: 610, name: 'Riyadh', arabicName: 'الرياض' }, { id: 443, name: 'Makkah', arabicName: 'مكة المكرمة' }]);
      expect(transport.mock.calls[0]![1]?.headers).toMatchObject({ 'X-API-Key': API_KEY });
      expect(JSON.stringify(first.body)).not.toContain(API_KEY);
      await lookup('/regions');
      expect(transport).toHaveBeenCalledTimes(1);
    });

    it('searches regions by English or Arabic name', async () => {
      expect((await lookup('/regions?search=makk')).body.data.map((r: { id: number }) => r.id)).toEqual([443]);
      expect((await lookup(`/regions?search=${encodeURIComponent('الرياض')}`)).body.data.map((r: { id: number }) => r.id)).toEqual([610]);
    });

    it('loads cities by region and villages by city', async () => {
      const cities = await lookup('/regions/610/cities');
      expect(cities.body.data).toEqual([{ id: 8455, name: 'Central Riyadh', arabicName: 'وسط الرياض', regionId: 610 }]);
      const villages = await lookup('/cities/8455/villages');
      expect(villages.body.data[0]).toMatchObject({ id: 418454, cityId: 8455, regionId: 610 });
      expect(String(transport.mock.calls[1]![0])).toBe(`${BASE}/secure/integration/address/cities/8455/villages`);
    });

    it('forwards village search and pagination and reports whether more pages exist', async () => {
      const result = await lookup('/villages?search=Olaya&page=2&pageSize=5&cityId=8455');
      expect(result.status).toBe(200);
      expect(result.body.data).toMatchObject({ page: 2, pageSize: 5, hasMore: true });
      expect(result.body.data.items).toHaveLength(5);
      const url = new URL(String(transport.mock.calls[0]![0]));
      expect(Object.fromEntries(url.searchParams)).toEqual({ page: '2', pageSize: '5', search: 'Olaya', cityId: '8455' });
    });

    it('rejects malformed IDs and paging before contacting the provider', async () => {
      expect((await lookup('/regions/abc/cities')).status).toBe(422);
      expect((await lookup('/villages?pageSize=500')).status).toBe(422);
      expect(transport).not.toHaveBeenCalled();
    });

    it('exposes reference lists and drops deleted parcel types', async () => {
      expect((await lookup('/service-types')).body.data).toEqual([]);
      expect((await lookup('/vehicle-types')).body.data).toEqual([{ id: 818, name: 'car', arabicName: 'مركبة' }]);
      expect((await lookup('/parcel-types')).body.data).toEqual([
        { id: 416, name: 'box 30', arabicName: 'بوكس صغير', weight: 3, length: 30, width: 30, height: 5 }]);
    });

    it('reports an unexpected provider response shape instead of guessing', async () => {
      transport.mockResolvedValueOnce(Response.json({ regions: [] }));
      const result = await lookup('/regions');
      expect(result.status).toBe(503); expect(result.body.message).toContain('unexpected regions response');
    });
  });

  describe('cost calculation', () => {
    it('sends only validated documented fields, persists the quote and returns it', async () => {
      const id = await placeDelivery();
      const result = await quote(id, { ...validQuote, parcelTypeId: 416, weight: 1.5 });
      expect(result.status).toBe(200);
      const [url, options] = costCalls()[0]!;
      expect(url).toBe(`${BASE}/secure/integration/packages/cost`);
      expect(JSON.parse(options!.body as string)).toEqual({
        originRegionId: 610, destinationRegionId: 610, destinationVillageId: 418454, parcelTypeId: 416, weight: 1.5 });
      const stored = db.state.shipments[0]!;
      expect(stored).toMatchObject({ orderId: id, provider: 'LOGESTECHS', quoteStatus: 'VALID', cost: 25.5,
        quoteResponse: { cost: 25.5 }, quoteCurrency: null, lastError: null });
      expect(stored.quoteFingerprint).toMatch(/^[0-9a-f]{64}$/);
      expect(result.body.data.shipment.cost).toBe(25.5);
      expect(result.body.data.shipment.quote).toMatchObject({ status: 'VALID', usable: true });
      expect(result.body.data.shipment.quote.configuration.destination.village.name).toBe('Al Olaya');
      expect(JSON.stringify(result.body)).not.toContain(API_KEY);
    });

    it.each([
      [{ ...validQuote, destinationVillageId: 900001 }, 'village does not belong'],
      [{ ...validQuote, destinationCityId: 7155, destinationVillageId: 900001 }, 'city does not belong'],
      [{ ...validQuote, originRegionId: 12345 }, 'Origin region'],
      [{ ...validQuote, parcelTypeId: 999 }, 'Parcel type'],
    ])('rejects an invalid region/city/village combination %j without quoting', async (body, message) => {
      const id = await placeDelivery();
      const result = await quote(id, body);
      expect(result.status).toBe(400); expect(result.body.message).toContain(message);
      expect(costCalls()).toHaveLength(0);
      expect(db.state.shipments[0]).toMatchObject({ quoteStatus: 'FAILED', cost: null });
    });

    it('rejects browser-supplied prices and unknown fields', async () => {
      const id = await placeDelivery();
      expect((await quote(id, { ...validQuote, cost: 0 })).status).toBe(422);
      expect((await quote(id, { originRegionId: 610 })).status).toBe(422);
      expect(transport).not.toHaveBeenCalled();
    });

    it('surfaces provider validation errors readably without echoing credentials', async () => {
      const id = await placeDelivery();
      cost = { status: 403, body: { error: `Invalid payload for ${API_KEY}` } };
      const result = await quote(id);
      expect(result.status).toBe(503);
      expect(result.body.message).toContain('Invalid payload');
      expect(JSON.stringify(result.body)).not.toContain(API_KEY);
      expect(db.state.shipments[0]).toMatchObject({ quoteStatus: 'FAILED', cost: null, quotedAt: null });
    });

    it('reports provider timeouts and malformed costs as failures', async () => {
      const id = await placeDelivery();
      cost = 'timeout';
      const timedOut = await quote(id);
      expect(timedOut.status).toBe(503); expect(timedOut.body.message).toContain('timed out');
      cost = { status: 200, body: { price: 10 } };
      expect((await quote(id)).body.message).toContain('unexpected cost response');
      cost = { status: 200, body: { cost: -1 } };
      expect((await quote(id)).status).toBe(503);
      expect(db.state.shipments[0]!.quoteStatus).toBe('FAILED');
    });

    it('fails closed when the API key is not configured', async () => {
      build('');
      const id = await placeDelivery();
      const result = await quote(id);
      expect(result.status).toBe(503); expect(result.body.message).toContain('not configured');
      expect(transport).not.toHaveBeenCalled();
    });

    it('invalidates an earlier quote when a recalculation with new inputs fails', async () => {
      const id = await placeDelivery();
      expect((await quote(id)).status).toBe(200);
      cost = { status: 403, body: { error: 'Invalid payload' } };
      expect((await quote(id, { ...validQuote, parcelTypeId: 416 })).status).toBe(503);
      expect(db.state.shipments[0]!.quoteStatus).not.toBe('VALID');
      // The quote is optional: confirmation still succeeds with the stored customer shipping fee.
      expect((await confirm(id)).body.data).toMatchObject({ status: 'CONFIRMED', deliveryFee: 20 });
    });

    it('rejects a duplicate in-flight calculation for the same order', async () => {
      const id = await placeDelivery();
      let release!: () => void;
      gate = new Promise((resolve) => { release = resolve; });
      const first = quote(id).then((r) => r);
      await vi.waitFor(() => expect(costCalls()).toHaveLength(1));
      const b = await quote(id);
      release();
      const a = await first;
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      expect(costCalls()).toHaveLength(1);
    });

    it('does not quote pickup orders', async () => {
      const { body } = await request(app).post('/api/orders').set(auth(customer.token)).send({ fulfillmentType: 'PICKUP' });
      expect((await quote(body.data.id)).status).toBe(400);
      expect(transport).not.toHaveBeenCalled();
    });

    it('restricts lookups and quotes to permitted staff', async () => {
      const id = await placeDelivery();
      const staff = seedUser(db, 'ADMIN');
      expect((await lookup('/regions', customer.token)).status).toBe(403);
      expect((await quote(id, validQuote, customer.token)).status).toBe(403);
      expect((await lookup('/regions', staff.token)).status).toBe(403);
      expect((await quote(id, validQuote, staff.token)).status).toBe(403);
      expect((await request(app).get('/api/orders/admin/shipping/regions')).status).toBe(401);
      expect(transport).not.toHaveBeenCalled();
    });
  });

  describe('order confirmation', () => {
    it('confirms a delivery order without a quote (the quote is optional)', async () => {
      const id = await placeDelivery();
      const result = await confirm(id);
      expect(result.status).toBe(200);
      expect(result.body.data).toMatchObject({ deliveryFee: 20, codFee: 5, totalAmount: 125 });
      expect(costCalls()).toHaveLength(0);
    });

    it('confirms with a valid quote, keeps the customer shipping fee charged at placement and adds the COD fee before ERP', async () => {
      const id = await placeDelivery();
      // 100.00 < 150.00 free-shipping threshold: 20.00 shipping charged and persisted when the order was placed.
      expect(Number(db.state.orders[0]!.deliveryFee)).toBe(20);
      await quote(id);
      const result = await confirm(id);
      expect(result.status).toBe(200);
      expect(result.body.data.status).toBe('CONFIRMED');
      // The Logestechs quote (25.50) is the carrier's cost to the store; it never replaces the customer's shipping fee.
      expect(Number(db.state.shipments[0]!.cost)).toBe(25.5);
      expect(Number(db.state.orders[0]!.deliveryFee)).toBe(20);
      expect(Number(db.state.orders[0]!.codFee)).toBe(5);
      expect(Number(db.state.orders[0]!.totalAmount)).toBe(125);
      expect(Number(db.state.payments[0]!.amount)).toBe(125);
      expect(erp.submitOrder.mock.calls[0]![0].order).toMatchObject({ shipping: 20, total: 125, branch_id: 'inbuco-branch-1' });
      expect(result.body.data).toMatchObject({ deliveryFee: 20, codFee: 5, totalAmount: 125 });
      expect(db.state.inventories[0]!.reservedQuantity).toBe(2);
      // Confirmation does not create a Logestechs shipment.
      expect(costCalls()).toHaveLength(1);
      expect(transport.mock.calls.some(([url]) => String(url).endsWith('/packages'))).toBe(false);
      // The quote is frozen once the order left PENDING.
      expect((await quote(id)).status).toBe(409);
    });

    it.each([
      ['an expired quote', () => { db.state.shipments[0]!.quotedAt = new Date(Date.now() - 25 * 60 * 60_000); }],
      ['a quote whose stored inputs no longer match its fingerprint', () => {
        (db.state.shipments[0]!.configuration as { request: { destinationVillageId: number } }).request.destinationVillageId = 900001;
      }],
    ])('neither blocks confirmation nor changes the fee with %s', async (_label, tamper) => {
      const id = await placeDelivery();
      await quote(id);
      tamper();
      const result = await confirm(id);
      expect(result.status).toBe(200);
      expect(result.body.data).toMatchObject({ deliveryFee: 20, totalAmount: 125 });
      expect(erp.submitOrder.mock.calls[0]![0].order.shipping).toBe(20);
    });

    it('never lets another order\'s quote affect a confirmation', async () => {
      const first = await placeDelivery();
      addToCart(db, customer.id, db.state.products[0]!.id, 1);
      const second = await placeDelivery();
      await quote(first);
      const result = await confirm(second);
      expect(result.status).toBe(200);
      expect(result.body.data.deliveryFee).toBe(Number(db.state.orders.find((o) => o.id === second)!.deliveryFee));
      expect(db.state.shipments.every((shipment) => shipment.orderId === first)).toBe(true);
    });

    it('lets pickup orders bypass shipping calculation', async () => {
      const branchId = SHIP_BRANCH;
      const { body } = await request(app).post('/api/orders').set(auth(customer.token)).send({ fulfillmentType: 'PICKUP' });
      await request(app).put(`/api/orders/${body.data.id}/pickup`).set(auth(admin.token)).send({ branchId });
      expect((await confirm(body.data.id)).status).toBe(200);
      expect(Number(db.state.orders[0]!.deliveryFee)).toBe(0);
      expect(transport).not.toHaveBeenCalled();
    });
  });
});

describe('TtlCache', () => {
  it('expires entries and does not cache failures', async () => {
    let now = 0;
    const cache = new TtlCache(1000, () => now);
    const load = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue('ok');
    await expect(cache.get('k', load)).rejects.toThrow('down');
    expect(await cache.get('k', load)).toBe('ok');
    expect(await cache.get('k', load)).toBe('ok');
    now = 1001;
    await cache.get('k', load);
    expect(load).toHaveBeenCalledTimes(3);
  });
});
