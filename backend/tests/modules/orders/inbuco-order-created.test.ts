/**
 * Phase 2: ORE CARE -> INBUCO order.created. Payload mapping, shipment reference, shipping quote, branch, payment,
 * provider responses, retries/idempotency, and the rule that a successful submission never changes local ERP stock.
 */
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { AppError } from '@/common/errors/AppError.js';
import { isValidShipmentReference, normalizeShipmentReference } from '@/common/utils/shipment-reference.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { InbucoClient } from '@/modules/integrations/inbuco.client.js';
import {
  buildOrderCreatedPayload,
  inbucoOrderValuesFromEnv,
  mapOrderType,
  mapPayment,
  type InbucoOrderValues,
} from '@/modules/integrations/inbuco.order-payload.js';
import { LogestechsClient } from '@/modules/integrations/logestechs.client.js';
import { OrderIntegrationService } from '@/modules/integrations/order-integration.service.js';
import { ProviderHttp } from '@/modules/integrations/provider-http.js';
import type { OrderDetail } from '@/modules/orders/orders.repository.js';

import { addToCart, createInMemoryOrdersPrisma, seedAddress, seedBranchStock, seedProduct, seedUser } from './orders.test-helpers.js';

/** Test-only provider strings for cases the INBUCO collection does not document (configured via env in real use). */
const VALUES: InbucoOrderValues = { codPaymentMethod: 'cod-test', unpaidOrderStatus: 'unpaid-test', pickupOrderType: 'pickup-test' };

// ---------------------------------------------------------------------------------------------------------------------
// Shipment reference
// ---------------------------------------------------------------------------------------------------------------------
describe('shipment reference (4 letters + 4 digits)', () => {
  it('accepts ABCD1234 and stores it upper-case', () => {
    expect(isValidShipmentReference('ABCD1234')).toBe(true);
    expect(normalizeShipmentReference('abcd1234')).toBe('ABCD1234');
  });

  it.each([
    ['ABC1234', 'too few letters'],
    ['ABCDE1234', 'too many letters'],
    ['ABCD123', 'too few digits'],
    ['ABCD12345', 'too many digits'],
    ['1234ABCD', 'digits first'],
    ['AB-1234', 'separator'],
    ['ABCD-1234', 'separator'],
    ['ABCD 1234', 'space'],
    ['AB1D1234', 'digit in the alphabetic part'],
    ['ABCD12A4', 'letter in the numeric part'],
    ['ابجد1234', 'non-ASCII letters'],
    ['ABCD١٢٣٤', 'non-ASCII digits'],
    ['', 'empty'],
  ])('rejects %s (%s)', (value) => {
    expect(isValidShipmentReference(value)).toBe(false);
    expect(normalizeShipmentReference(value)).toBeNull();
  });

  it('rejects a missing value', () => {
    expect(isValidShipmentReference(undefined)).toBe(false);
    expect(isValidShipmentReference(null)).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Payment / order type mapping
// ---------------------------------------------------------------------------------------------------------------------
describe('payment mapping', () => {
  it('maps cash on delivery to unpaid using the configured provider values', () => {
    expect(mapPayment({ method: 'CASH_ON_DELIVERY', status: 'PENDING' }, VALUES))
      .toEqual({ status: 'unpaid-test', payment_method: 'cod-test', payment_status: 'unpaid' });
  });

  it('never sends a COD payment that is not PENDING', () => {
    for (const status of ['PAID', 'FAILED', 'CANCELLED', 'REFUNDED']) {
      expect(() => mapPayment({ method: 'CASH_ON_DELIVERY', status }, VALUES)).toThrow('must be unpaid');
    }
  });

  it('refuses COD until INBUCO confirms the undocumented values (no guessing)', () => {
    const error = (() => { try { mapPayment({ method: 'CASH_ON_DELIVERY', status: 'PENDING' }, {}); } catch (e) { return e; } })();
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).details).toMatchObject({ reason: 'INBUCO_CONTRACT_GAP', setting: 'INBUCO_COD_PAYMENT_METHOD' });
    expect(() => mapPayment({ method: 'CASH_ON_DELIVERY', status: 'PENDING' }, { codPaymentMethod: 'x' })).toThrow('INBUCO_UNPAID_ORDER_STATUS');
  });

  it('maps a successfully paid online payment to the documented paid values', () => {
    expect(mapPayment({ method: 'ONLINE', status: 'PAID' }, {}))
      .toEqual({ status: 'paid', payment_method: 'online', payment_status: 'paid' });
  });

  it('does not mark an unpaid online payment as paid', () => {
    for (const status of ['PENDING', 'FAILED', 'CANCELLED']) {
      expect(() => mapPayment({ method: 'ONLINE', status }, VALUES)).toThrow('not been confirmed as paid');
    }
  });

  it('rejects a missing payment or an unknown method', () => {
    expect(() => mapPayment(undefined, VALUES)).toThrow('no payment');
    expect(() => mapPayment({ method: 'BANK_TRANSFER', status: 'PENDING' }, VALUES)).toThrow('no INBUCO mapping');
  });

  it('maps order types: delivery is documented, pickup must be configured', () => {
    expect(mapOrderType('DELIVERY', {})).toBe('delivery');
    expect(mapOrderType('PICKUP', VALUES)).toBe('pickup-test');
    expect(() => mapOrderType('PICKUP', {})).toThrow('INBUCO_PICKUP_ORDER_TYPE');
  });

  it('reads the provider values from the environment, ignoring blanks', () => {
    expect(inbucoOrderValuesFromEnv({ INBUCO_COD_PAYMENT_METHOD: ' cod ', INBUCO_UNPAID_ORDER_STATUS: '', INBUCO_PICKUP_ORDER_TYPE: 'pickup' }))
      .toEqual({ codPaymentMethod: 'cod', unpaidOrderStatus: undefined, pickupOrderType: 'pickup' });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Payload builder (pure)
// ---------------------------------------------------------------------------------------------------------------------
const placedAt = new Date('2026-11-30T09:15:00.000Z');
const orderFixture = (over: Partial<Record<string, unknown>> = {}) => ({
  id: '0193a000-0000-7000-8000-000000000001', orderNumber: 'ORE-2026-000123', status: 'PENDING', fulfillmentType: 'DELIVERY',
  currency: 'SAR', subtotalAmount: '230.00', discountAmount: '10.00', loyaltyDiscountAmount: '2.00', deliveryFee: '23.00',
  codFee: '5.00', totalAmount: '246.00', customerName: 'Sara Ahmed', customerPhone: '+966500000001', user: { email: 'sara@example.com' },
  placedAt,
  items: [
    { productId: 'p1', product: { erpExternalId: '7d1c-erp' }, productName: 'Moisturising Cream', sku: 'P1', quantity: 2, unitPrice: '100.00' },
    { productId: 'p2', product: { erpExternalId: '8e2d-erp' }, productName: 'Toner', sku: 'P2', quantity: 1, unitPrice: '30.00' },
  ],
  payments: [{ method: 'CASH_ON_DELIVERY', status: 'PENDING' }],
  ...over,
}) as unknown as OrderDetail;

describe('order.created payload', () => {
  it('maps every documented field from the stored order', () => {
    expect(buildOrderCreatedPayload(orderFixture(), 'b7a2-erp', VALUES)).toEqual({
      event: 'order.created',
      order: {
        id: '0193a000-0000-7000-8000-000000000001',
        number: 'ORE-2026-000123',
        status: 'unpaid-test',
        currency: 'SAR',
        total: 246,
        customer: { name: 'Sara Ahmed', email: 'sara@example.com', phone: '+966500000001' },
        items: [
          { product_id: '7d1c-erp', sku: 'P1', name: 'Moisturising Cream', quantity: 2, price: 100 },
          { product_id: '8e2d-erp', sku: 'P2', name: 'Toner', quantity: 1, price: 30 },
        ],
        shipping: 23,
        shipping_address: null, // the fixture has no delivery snapshot
        discount: 12,
        order_type: 'delivery',
        branch_id: 'b7a2-erp',
        payment_method: 'cod-test',
        payment_status: 'unpaid',
        created_at: '2026-11-30T09:15:00.000Z',
      },
    });
  });

  it('sends the stored delivery snapshot, including the SPL short address, as shipping_address', () => {
    const delivery = {
      recipientName: 'Sara Ahmed', recipientPhone: '+966500000001', cityName: 'Riyadh', areaName: 'Al Olaya', street: 'King Fahd Rd',
      building: '12', floor: null, apartment: ' ', landmark: 'Near the mall', shortAddress: 'rrrd2929',
    };
    const payload = buildOrderCreatedPayload(orderFixture({ delivery }), 'b7a2-erp', VALUES);
    expect(payload.order.shipping_address).toEqual({
      recipient_name: 'Sara Ahmed', recipient_phone: '+966500000001', city: 'Riyadh', district: 'Al Olaya', street: 'King Fahd Rd',
      building: '12', floor: null, apartment: null, landmark: 'Near the mall', short_address: 'RRRD2929',
    });
    // Additive extension: every documented field keeps its name and value.
    expect(payload.order.shipping).toBe(23);
    expect(Object.keys(payload.order)).toEqual(expect.arrayContaining(['shipping', 'branch_id', 'order_type', 'total']));
  });

  it('sends a null short_address for a legacy delivery order placed before it was required (never blocks)', () => {
    const delivery = { recipientName: 'R', recipientPhone: 'P', cityName: 'C', areaName: 'A', street: 'S', building: 'B',
      floor: null, apartment: null, landmark: null, shortAddress: null };
    expect(buildOrderCreatedPayload(orderFixture({ delivery }), 'b7a2-erp', VALUES).order.shipping_address?.short_address).toBeNull();
  });

  it('sends no shipping_address for a pickup order', () => {
    const delivery = { recipientName: 'R', recipientPhone: 'P', cityName: 'C', areaName: 'A', street: 'S', building: 'B',
      floor: null, apartment: null, landmark: null, shortAddress: 'ABCD1234' };
    const pickup = orderFixture({ fulfillmentType: 'PICKUP', delivery, codFee: '0.00', deliveryFee: '0.00', totalAmount: '218.00' });
    expect(buildOrderCreatedPayload(pickup, 'b7a2-erp', VALUES).order.shipping_address).toBeNull();
  });

  it('sends the stored shipping fee unchanged: never recalculated from the settings or a carrier quote', () => {
    for (const fee of ['0.00', '20.00', '23.00']) {
      const total = (230 - 12 + Number(fee) + 5).toFixed(2);
      expect(buildOrderCreatedPayload(orderFixture({ deliveryFee: fee, totalAmount: total }), 'b7a2-erp', VALUES).order.shipping).toBe(Number(fee));
    }
  });

  it('sends a null email when the customer has none', () => {
    expect(buildOrderCreatedPayload(orderFixture({ user: { email: null } }), 'b', VALUES).order.customer.email).toBeNull();
  });

  it.each([
    [{ totalAmount: '250.00' }, 'inconsistent'],
    [{ subtotalAmount: '231.00', totalAmount: '247.00' }, 'inconsistent'],
    [{ status: 'CONFIRMED' }, 'Only PENDING'],
    [{ items: [] }, 'no items'],
    [{ items: [{ productId: null, product: null, productName: 'Gone', sku: 'X', quantity: 1, unitPrice: '230.00' }] }, 'not an INBUCO product'],
    [{ items: [{ productId: 'p', product: { erpExternalId: 'LEGACY-p' }, productName: 'Dummy', sku: 'X', quantity: 1, unitPrice: '230.00' }] }, 'not an INBUCO product'],
    [{ items: [{ productId: 'p', product: { erpExternalId: 'e' }, productName: 'Bad', sku: 'X', quantity: 0, unitPrice: '230.00' }] }, 'invalid quantity'],
  ])('refuses invalid orders %j', (over, message) => {
    expect(() => buildOrderCreatedPayload(orderFixture(over), 'b7a2-erp', VALUES)).toThrow(message);
  });

  it.each(['', 'LEGACY-123'])('refuses a missing/placeholder INBUCO branch id %j', (branch) => {
    expect(() => buildOrderCreatedPayload(orderFixture(), branch, VALUES)).toThrow('no INBUCO branch id');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// End to end through the API: admin quote -> confirm -> INBUCO
// ---------------------------------------------------------------------------------------------------------------------
const LOGESTECHS = 'https://shipping.invalid/api';
const INBUCO = 'https://erp.invalid/api/v1';
const WEBHOOK_SECRET = 'webhook-secret-value';
const SHIP_BRANCH = 'b0000000-0000-7000-8000-0000000000aa';
const QUOTE = {
  originBranchId: SHIP_BRANCH, shipmentReference: 'ABCD1234',
  originRegionId: 610, destinationRegionId: 610, destinationCityId: 8455, destinationVillageId: 418454,
};
const logestechsData: Record<string, unknown> = {
  '/secure/integration/address/regions': [{ id: 610, name: 'Riyadh', arabicName: 'الرياض' }],
  '/secure/integration/address/regions/610/cities': [{ id: 8455, name: 'Central Riyadh', arabicName: 'وسط الرياض', regionId: 610 }],
  '/secure/integration/address/cities/8455/villages': [{ id: 418454, name: 'Al Olaya', arabicName: 'العليا', cityId: 8455, regionId: 610 }],
};

type InbucoAnswer = { status: number; body: unknown } | 'timeout' | 'network' | 'not-json';

describe('order.created submission through the confirmation flow', () => {
  let db: ReturnType<typeof createInMemoryOrdersPrisma>;
  let app: ReturnType<typeof createApp>;
  let customer: ReturnType<typeof seedUser>;
  let admin: ReturnType<typeof seedUser>;
  let addressId: string;
  let productId: string;
  let answers: InbucoAnswer[];
  const transport = vi.fn<typeof fetch>();
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const webhookCalls = () => transport.mock.calls.filter(([url]) => String(url).includes('/ecommerce/webhooks/'));
  const sent = (index = 0) => JSON.parse(webhookCalls()[index]![1]!.body as string);
  const quote = (id: string, body: object = QUOTE) => request(app).post(`/api/orders/${id}/shipment-cost`).set(auth(admin.token)).send(body);
  const confirm = (id: string) => request(app).patch(`/api/orders/${id}/confirm`).set(auth(admin.token));
  const placeDelivery = async () => (await request(app).post('/api/orders').set(auth(customer.token)).send({ addressId })).body.data.id as string;
  const quoted = async () => { const id = await placeDelivery(); expect((await quote(id)).status).toBe(200); return id; };
  const submission = () => db.state.erpSubmissions[0]!;

  const build = (values: InbucoOrderValues = VALUES) => {
    const database = db as unknown as PrismaClient;
    const shipping = new LogestechsClient(new ProviderHttp('Logestechs', LOGESTECHS, { 'X-API-Key': 'logestechs-key' }, transport));
    const inbuco = new InbucoClient(new ProviderHttp('Inbuco', INBUCO, { 'x-api-key': 'store-key' }, transport), 'conn-42',
      new ProviderHttp('Inbuco', INBUCO, { 'x-webhook-token': WEBHOOK_SECRET }, transport));
    app = createApp({ config: env, appInfo, prisma: database, orderIntegration: new OrderIntegrationService(database, inbuco, values), shippingClient: shipping });
  };

  beforeEach(() => {
    db = createInMemoryOrdersPrisma();
    customer = seedUser(db, 'CUSTOMER', 'Sara Ahmed');
    db.state.users.find((u) => u.id === customer.id)!.email = 'sara@example.com';
    admin = seedUser(db, 'SUPER_ADMIN');
    productId = seedProduct(db, { price: '50.00', stock: 10, name: 'Moisturising Cream', sku: 'P1' });
    addToCart(db, customer.id, productId, 2);
    addressId = seedAddress(db, customer.id);
    db.state.branches.push({ id: SHIP_BRANCH, name: 'Main', addressLine: 'Street', isActive: true, deletedAt: null, erpExternalId: 'b7a2-erp' });
    answers = [];
    transport.mockReset();
    transport.mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.includes('/ecommerce/webhooks/')) {
        const answer = answers.shift() ?? { status: 200, body: { received: true, status: 'PROCESSED' } };
        if (answer === 'timeout') throw new DOMException('The operation timed out', 'TimeoutError');
        if (answer === 'network') throw new TypeError('fetch failed');
        if (answer === 'not-json') return new Response('<html>gateway</html>', { status: 200 });
        return new Response(JSON.stringify(answer.body), { status: answer.status });
      }
      const path = url.pathname.replace('/api', '');
      if (path === '/secure/integration/packages/cost') return Response.json({ cost: 25.5 });
      return path in logestechsData ? Response.json(logestechsData[path]) : new Response('{}', { status: 404 });
    });
    build();
  });

  it('sends the real order to the documented endpoint and confirms locally on PROCESSED', async () => {
    const id = await quoted();
    const result = await confirm(id);
    expect(result.status).toBe(200);
    expect(result.body.data.status).toBe('CONFIRMED');

    const [url, options] = webhookCalls()[0]!;
    expect(String(url)).toBe(`${INBUCO}/ecommerce/webhooks/conn-42`);
    expect(options?.method).toBe('POST');
    expect(options?.headers).toMatchObject({ 'x-webhook-token': WEBHOOK_SECRET });
    const order = db.state.orders[0]!;
    expect(sent()).toEqual({
      event: 'order.created',
      order: {
        id, number: order.orderNumber, status: 'unpaid-test', currency: 'SAR', total: 125,
        customer: { name: 'Sara Ahmed', email: 'sara@example.com', phone: order.customerPhone },
        items: [{ product_id: `erp-${productId}`, sku: 'P1', name: 'Moisturising Cream', quantity: 2, price: 50 }],
        shipping: 20, discount: 0, order_type: 'delivery', branch_id: 'b7a2-erp',
        shipping_address: {
          recipient_name: 'Sarah Nour', recipient_phone: '01011112222', city: 'Cairo', district: 'New Cairo', street: '90th Street',
          building: '12', floor: '3', apartment: '302', landmark: 'Near the mall', short_address: 'ABCD1234',
        },
        payment_method: 'cod-test', payment_status: 'unpaid', created_at: (order.placedAt as Date).toISOString(),
      },
    });
    // The shipping fee charged at placement (settings: 100.00 < 150.00 -> 20.00), the separate COD fee and the total
    // INBUCO received are what the order stores. The Logestechs quote (25.50) is the carrier's cost, not charged.
    expect(result.body.data).toMatchObject({ deliveryFee: 20, codFee: 5, totalAmount: 125 });
    expect(Number(db.state.shipments[0]!.cost)).toBe(25.5);
    expect(Number(db.state.payments[0]!.amount)).toBe(125);
    expect(submission()).toMatchObject({ status: 'SUCCEEDED', providerStatus: 'PROCESSED', attempts: 1, lastError: null });
    expect(submission().lastPayload).toEqual(sent());
    expect(JSON.stringify(submission())).not.toContain(WEBHOOK_SECRET);
  });

  it('does NOT modify local ERP stock (or reservations) when order.created succeeds', async () => {
    seedBranchStock(db, productId, SHIP_BRANCH, 7);
    const id = await quoted();
    const before = JSON.stringify({ inventories: db.state.inventories, branchStocks: db.state.branchStocks, movements: db.state.movements });
    expect((await confirm(id)).status).toBe(200);
    expect(submission().status).toBe('SUCCEEDED');
    expect(JSON.stringify({ inventories: db.state.inventories, branchStocks: db.state.branchStocks, movements: db.state.movements })).toBe(before);
    expect(db.state.inventories[0]).toMatchObject({ erpAvailable: 10, reservedQuantity: 2 });
    expect(db.state.branchStocks[0]).toMatchObject({ erpAvailable: 7 });
  });

  describe('validation before anything is sent', () => {
    it('refuses a delivery confirmation without a shipping quote only when no INBUCO delivery branch can be resolved', async () => {
      db.state.branches.push({ id: 'b0000000-0000-7000-8000-0000000000bb', name: 'Second', isActive: true, deletedAt: null, erpExternalId: 'c8b3-erp' });
      const id = await placeDelivery();
      const result = await confirm(id); // two INBUCO branches, none marked default
      expect(result.status).toBe(400);
      expect(result.body.error.details.reason).toBe('MISSING_DELIVERY_BRANCH');
      expect(webhookCalls()).toHaveLength(0);
      db.state.branches[0]!.isDefault = true;
      expect((await confirm(id)).status).toBe(200);
      expect(sent().order.branch_id).toBe('b7a2-erp');
    });

    it.each(['ABC1234', 'ABCDE1234', 'ABCD123', 'ABCD12345', '1234ABCD', 'AB-1234', 'ABCD-1234', ''])(
      'rejects the quote request with an invalid reference %j', async (shipmentReference) => {
        const id = await placeDelivery();
        expect((await quote(id, { ...QUOTE, shipmentReference })).status).toBe(422);
      },
    );

    it('requires the reference and the shipping branch on the quote request', async () => {
      const id = await placeDelivery();
      const { shipmentReference: _r, ...noReference } = QUOTE;
      const { originBranchId: _b, ...noBranch } = QUOTE;
      expect((await quote(id, noReference)).status).toBe(422);
      expect((await quote(id, noBranch)).status).toBe(422);
    });

    it('stores the reference upper-case on the optional quote, and confirmation no longer needs it', async () => {
      const id = await placeDelivery();
      expect((await quote(id, { ...QUOTE, shipmentReference: 'abcd1234' })).body.data.shipment.reference).toBe('ABCD1234');
      db.state.shipments[0]!.reference = null;
      const result = await confirm(id);
      expect(result.status).toBe(200);
      expect(sent().order).toMatchObject({ shipping: 20, total: 125, branch_id: 'b7a2-erp' });
    });

    it('refuses a shipping branch without an INBUCO branch id when quoting', async () => {
      const id = await placeDelivery();
      db.state.branches[0]!.erpExternalId = 'LEGACY-old-branch';
      const result = await quote(id);
      expect(result.status).toBe(400);
      expect(result.body.message).toContain('no INBUCO branch id');
    });

    it('refuses confirmation when the branch lost its INBUCO id, was deactivated, or no longer exists', async () => {
      const id = await quoted();
      db.state.branches[0]!.erpExternalId = '';
      expect((await confirm(id)).body.error.details.reason).toBe('MISSING_ERP_BRANCH_ID');
      db.state.branches[0]!.erpExternalId = 'b7a2-erp';
      db.state.branches[0]!.isActive = false;
      expect((await confirm(id)).body.error.details.reason).toBe('INVALID_BRANCH');
      db.state.branches.splice(0, 1);
      const gone = await confirm(id);
      expect(gone.status).toBe(400);
      expect(gone.body.message).toContain('does not exist');
      expect(webhookCalls()).toHaveLength(0);
      expect(db.state.orders[0]).toMatchObject({ status: 'PENDING', deliveryFee: expect.anything() });
      expect(Number(db.state.orders[0]!.codFee ?? 0)).toBe(0); // rolled back with the failed validation
    });

    it('refuses confirmation (and rolls back the charges) while INBUCO COD values are not configured', async () => {
      build({});
      const id = await quoted();
      const result = await confirm(id);
      expect(result.status).toBe(503);
      expect(result.body.error.details).toMatchObject({ reason: 'INBUCO_CONTRACT_GAP', setting: 'INBUCO_COD_PAYMENT_METHOD' });
      expect(webhookCalls()).toHaveLength(0);
      expect(db.state.erpSubmissions).toHaveLength(0);
      expect(Number(db.state.orders[0]!.totalAmount)).toBe(120); // as placed: 100.00 + 20.00 shipping, no COD fee
      expect(Number(db.state.orders[0]!.deliveryFee)).toBe(20);
    });

    it('refuses a COD payment that is already marked paid', async () => {
      const id = await quoted();
      db.state.payments[0]!.status = 'PAID';
      const result = await confirm(id);
      expect(result.status).toBe(409);
      expect(result.body.error.details.reason).toBe('INVALID_PAYMENT_STATE');
      expect(webhookCalls()).toHaveLength(0);
    });

    it('refuses an order item that is no longer an INBUCO product', async () => {
      const id = await quoted();
      db.state.products[0]!.erpExternalId = 'LEGACY-dummy';
      const result = await confirm(id);
      expect(result.status).toBe(409);
      expect(result.body.error.details.reason).toBe('INVALID_ORDER_ITEM');
      expect(webhookCalls()).toHaveLength(0);
    });

    it('refuses an order that is not PENDING', async () => {
      const id = await quoted();
      db.state.orders[0]!.status = 'CANCELLED';
      expect((await confirm(id)).status).toBe(409);
      expect(webhookCalls()).toHaveLength(0);
    });
  });

  describe('provider responses', () => {
    it.each<[string, InbucoAnswer, string]>([
      ['rejected (status FAILED + reason)', { status: 200, body: { received: true, status: 'FAILED', reason: 'branch is not one of this store' } }, 'FAILED'],
      ['ignored', { status: 200, body: { received: true, ignored: 'duplicate' } }, 'FAILED'],
      ['not received', { status: 200, body: { received: false } }, 'FAILED'],
      ['HTTP 4xx', { status: 401, body: { message: 'bad token' } }, 'FAILED'],
      ['HTTP 5xx', { status: 502, body: {} }, 'UNKNOWN'],
      ['timeout', 'timeout', 'UNKNOWN'],
      ['network failure', 'network', 'UNKNOWN'],
      ['malformed body', 'not-json', 'UNKNOWN'],
      ['unknown status', { status: 200, body: { received: true, status: 'QUEUED' } }, 'UNKNOWN'],
    ])('%s: the order stays PENDING and the submission is %s', async (_label, answer, outcome) => {
      const id = await quoted();
      answers.push(answer);
      const result = await confirm(id);
      expect(result.status).toBe(503);
      expect(db.state.orders[0]!.status).toBe('PENDING');
      expect(submission()).toMatchObject({ status: outcome, attempts: 1 });
      expect(submission().lastError).toBeTruthy();
      expect(JSON.stringify(result.body)).not.toContain(WEBHOOK_SECRET);
      expect(db.state.statusHistory.some((h) => h.toStatus === 'CONFIRMED')).toBe(false);
    });

    // The HTTP status code of a failed call is a number, but erp_order_submissions.provider_status is text: a real
    // database refuses the number, which used to leave the submission stuck in PROCESSING (found on real MySQL).
    it.each<[number, string]>([[401, 'FAILED'], [502, 'UNKNOWN']])('stores the HTTP %i status of a failed submission as text', async (httpStatus, outcome) => {
      const id = await quoted();
      answers.push({ status: httpStatus, body: {} });
      expect((await confirm(id)).status).toBe(503);
      expect(submission().providerStatus).toBe(String(httpStatus));
      expect(typeof submission().providerStatus).toBe('string');
      expect(submission().status).toBe(outcome);
    });

    it('shows the INBUCO rejection reason to the admin', async () => {
      const id = await quoted();
      answers.push({ status: 200, body: { received: true, status: 'FAILED', reason: 'the branch is not one of this store\'s branches' } });
      const result = await confirm(id);
      expect(result.body.message).toContain('the branch is not one of this store');
      expect(submission()).toMatchObject({ providerStatus: 'FAILED' });
      expect(result.body.error.details).toMatchObject({ outcome: 'FAILED' });
    });
  });

  describe('retries and idempotency', () => {
    it('retries after an uncertain result with the SAME order id and number, then confirms', async () => {
      const id = await quoted();
      answers.push('timeout');
      expect((await confirm(id)).status).toBe(503);
      expect(submission().status).toBe('UNKNOWN');
      // Shipping is frozen while the outcome is unknown, so the retry cannot send different amounts.
      expect((await quote(id)).status).toBe(409);
      expect((await confirm(id)).status).toBe(200);
      expect(webhookCalls()).toHaveLength(2);
      expect(sent(1)).toEqual(sent(0));
      expect(submission()).toMatchObject({ status: 'SUCCEEDED', attempts: 2 });
    });

    it('retries after an explicit rejection once the cause is fixed', async () => {
      const id = await quoted();
      answers.push({ status: 200, body: { received: true, status: 'FAILED', reason: 'unknown branch' } });
      expect((await confirm(id)).status).toBe(503);
      expect((await confirm(id)).status).toBe(200);
      expect(sent(1).order.id).toBe(id);
      expect(db.state.orders[0]!.status).toBe('CONFIRMED');
    });

    it('never resends an accepted order (confirming again does not call INBUCO)', async () => {
      const id = await quoted();
      expect((await confirm(id)).status).toBe(200);
      expect((await confirm(id)).status).toBe(409);
      expect(webhookCalls()).toHaveLength(1);
    });

    it('does not resend when INBUCO accepted but the local confirmation failed', async () => {
      const id = await quoted();
      db.orderStatusHistory.create.mockRejectedValueOnce(new Error('Local disk unavailable'));
      expect((await confirm(id)).status).toBe(503);
      expect(submission().status).toBe('SUCCEEDED');
      expect((await confirm(id)).status).toBe(200);
      expect(webhookCalls()).toHaveLength(1);
    });

    // Phase 9 regression: the retry claim used to be an unconditional upsert, so a retry that read UNKNOWN could overwrite an
    // administrator's attested SUCCEEDED with PROCESSING and send the order again.
    it('a retry that loses the claim to an administrator reconciliation never resends', async () => {
      const id = await quoted();
      db.state.erpSubmissions.push({ orderId: id, status: 'UNKNOWN', attempts: 1 });
      db.erpOrderSubmission.updateMany.mockImplementationOnce(async () => { db.state.erpSubmissions[0]!.status = 'SUCCEEDED'; return { count: 0 }; });
      const res = await confirm(id);
      expect(res.status).toBe(409);
      expect(webhookCalls()).toHaveLength(0);
      expect(submission().status).not.toBe('PROCESSING'); // the loser did not claim the attempt
    });

    it('after an attested SUCCEEDED the confirmation completes locally without contacting INBUCO', async () => {
      const id = await quoted();
      db.state.erpSubmissions.push({ orderId: id, status: 'UNKNOWN', attempts: 1 });
      const resolved = await request(app).post(`/api/orders/${id}/integration/resolve`).set(auth(admin.token))
        .send({ operation: 'INBUCO_ORDER_CREATE', outcome: 'SUCCEEDED', note: 'Order visible in the INBUCO dashboard' });
      expect(resolved.status).toBe(200);
      expect((await confirm(id)).status).toBe(200);
      expect(webhookCalls()).toHaveLength(0);
      expect(db.state.orders[0]!.status).toBe('CONFIRMED');
      expect(submission().status).toBe('SUCCEEDED');
    });

    it('rejects a concurrent attempt while one is in flight', async () => {
      const id = await quoted();
      db.state.erpSubmissions.push({ orderId: id, status: 'PROCESSING', attempts: 1 });
      expect((await confirm(id)).status).toBe(409);
      expect(webhookCalls()).toHaveLength(0);
    });
  });

  it('applies no COD fee to a pickup order and sends the configured pickup order type', async () => {
    const { body } = await request(app).post('/api/orders').set(auth(customer.token)).send({ fulfillmentType: 'PICKUP' });
    expect((await request(app).put(`/api/orders/${body.data.id}/pickup`).set(auth(admin.token)).send({ branchId: SHIP_BRANCH })).status).toBe(200);
    expect((await confirm(body.data.id)).status).toBe(200);
    expect(sent().order).toMatchObject({ order_type: 'pickup-test', branch_id: 'b7a2-erp', shipping: 0, total: 100 });
    expect(Number(db.state.orders[0]!.codFee ?? 0)).toBe(0);
  });
});
