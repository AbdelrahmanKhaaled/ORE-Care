/**
 * Admin order confirmation WITHOUT a Logestechs shipping quote.
 *
 * The customer's shipping fee is priced from the admin Shipping Settings when the order is placed, stored in
 * orders.delivery_fee, and is what INBUCO receives as `order.shipping`. Confirmation needs no quote, shipment reference,
 * carrier region/city/village or origin branch; it never recalculates or overwrites the stored fee, and a carrier quote
 * (the carrier's cost to the store) never becomes the customer's shipping fee.
 */
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import type { InbucoOrderCreatedPayload } from '@/modules/integrations/inbuco.order-payload.js';
import { OrderIntegrationService } from '@/modules/integrations/order-integration.service.js';

import { addToCart, approveInErp, createInMemoryOrdersPrisma, seedAddress, seedProduct, seedUser } from './orders.test-helpers.js';

describe('Order confirmation without a shipping quote', () => {
  let db: ReturnType<typeof createInMemoryOrdersPrisma>;
  let app: ReturnType<typeof createApp>;
  let customer: ReturnType<typeof seedUser>;
  let admin: ReturnType<typeof seedUser>;
  let addressId: string;
  let branchId: string;
  const erp = { submitOrder: vi.fn(async (_payload: InbucoOrderCreatedPayload) => ({ providerStatus: 'PROCESSED' })) };
  const VALUES = { codPaymentMethod: 'cod-test', unpaidOrderStatus: 'unpaid-test', pickupOrderType: 'pickup-test' };
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const place = (body: Record<string, unknown> = { fulfillmentType: 'DELIVERY', addressId }) =>
    request(app).post('/api/orders').set(auth(customer.token)).send(body);
  const preview = (body: Record<string, unknown> = { fulfillmentType: 'DELIVERY', addressId }) =>
    request(app).post('/api/orders/preview').set(auth(customer.token)).send(body);
  const confirm = (id: string) => request(app).patch(`/api/orders/${id}/confirm`).set(auth(admin.token));
  const setStatus = (id: string, status: string) => request(app).patch(`/api/orders/${id}/status`).set(auth(admin.token)).send({ status });
  const updateSettings = (body: Record<string, unknown>) =>
    request(app).patch('/api/v1/admin/settings/shipping').set(auth(admin.token)).send(body);
  const sent = () => erp.submitOrder.mock.calls.at(-1)![0];
  const stored = (id: string) => db.state.orders.find((order) => order.id === id)!;
  /** Replaces the cart with `quantity` x a product of `price`. */
  const cartOf = (price: string, quantity = 1) => {
    db.state.cartItems.length = 0;
    addToCart(db, customer.id, seedProduct(db, { price, stock: 10 }), quantity);
  };

  beforeEach(() => {
    db = createInMemoryOrdersPrisma();
    customer = seedUser(db, 'CUSTOMER'); admin = seedUser(db, 'SUPER_ADMIN');
    addressId = seedAddress(db, customer.id);
    branchId = generateUuidV7();
    db.state.branches.push({ id: branchId, name: 'Main branch', addressLine: 'Street', isActive: true, isDefault: true, deletedAt: null, erpExternalId: 'inbuco-main' });
    erp.submitOrder.mockReset(); erp.submitOrder.mockResolvedValue({ providerStatus: 'PROCESSED' });
    const database = db as unknown as PrismaClient;
    app = createApp({ config: env, appInfo, prisma: database, orderIntegration: new OrderIntegrationService(database, erp, VALUES) });
  });

  describe('stored shipping fee from the Shipping Settings (defaults 20 SAR below a 150 SAR subtotal)', () => {
    it.each([
      ['100.00', 1, 20],
      ['149.99', 1, 20],
      ['150.00', 1, 0],
      ['100.00', 2, 0], // 200 SAR
    ])('a %s x %i delivery order stores shipping %i, and confirmation keeps it', async (price, quantity, shipping) => {
      cartOf(price, quantity);
      const subtotal = Number(price) * quantity;
      const quoted = await preview();
      expect(quoted.body.data).toMatchObject({ deliveryFee: shipping, subtotalAmount: subtotal });

      const placed = await place();
      expect(placed.status).toBe(201);
      expect(placed.body.data).toMatchObject({ deliveryFee: shipping, subtotalAmount: subtotal, totalAmount: subtotal + shipping });
      expect(quoted.body.data.totalAmount).toBe(placed.body.data.totalAmount); // preview and create agree

      const confirmed = await confirm(placed.body.data.id);
      expect(confirmed.status).toBe(200);
      expect(confirmed.body.data).toMatchObject({ status: 'CONFIRMED', deliveryFee: shipping, codFee: 5, totalAmount: subtotal + shipping + 5 });
      expect(Number(stored(placed.body.data.id).deliveryFee)).toBe(shipping);
      expect(sent().order).toMatchObject({ shipping, total: subtotal + shipping + 5, branch_id: 'inbuco-main', order_type: 'delivery' });
    });

    it('a pickup order stores shipping 0 and gets no shipping_address', async () => {
      cartOf('100.00');
      const placed = await place({ fulfillmentType: 'PICKUP' });
      expect(placed.body.data).toMatchObject({ deliveryFee: 0, totalAmount: 100 });
      await request(app).put(`/api/orders/${placed.body.data.id}/pickup`).set(auth(admin.token)).send({ branchId });
      expect((await confirm(placed.body.data.id)).status).toBe(200);
      expect(sent().order).toMatchObject({ shipping: 0, total: 100, shipping_address: null });
    });
  });

  it('confirms a delivery order with no quote, no shipment reference and no carrier destination (subtotal 100 -> 20 -> 125 with COD)', async () => {
    cartOf('100.00');
    const { body } = await place();
    expect(db.state.shipments).toHaveLength(0);
    const result = await confirm(body.data.id);
    expect(result.status).toBe(200);
    expect(result.body.data).toMatchObject({ status: 'CONFIRMED', subtotalAmount: 100, deliveryFee: 20, codFee: 5, totalAmount: 125 });
    expect(erp.submitOrder).toHaveBeenCalledTimes(1);
    expect(db.state.shipments).toHaveLength(0); // the carrier gateway was not involved
  });

  it('sends the SPL short address and destination from the stored order snapshot to INBUCO', async () => {
    cartOf('100.00');
    const { body } = await place();
    db.state.addresses[0]!.shortAddress = 'ZZZZ9999'; // a later address-book edit must not leak into the order
    expect((await confirm(body.data.id)).status).toBe(200);
    expect(sent().order.shipping_address).toEqual({
      recipient_name: 'Sarah Nour', recipient_phone: '01011112222', city: 'Cairo', district: 'New Cairo', street: '90th Street',
      building: '12', floor: '3', apartment: '302', landmark: 'Near the mall', short_address: 'ABCD1234',
    });
  });

  it('never replaces delivery_fee with a carrier quote (the carrier cost stays the store cost)', async () => {
    cartOf('100.00');
    const { body } = await place();
    // An optional, earlier Logestechs quote of 99.00 exists for the order.
    db.state.shipments.push({
      id: generateUuidV7(), orderId: body.data.id, provider: 'LOGESTECHS', quoteStatus: 'VALID', cost: '99.00', quoteCurrency: 'SAR',
      quotedAt: new Date(), reference: 'ABCD1234', configuration: { origin: { branch: { id: branchId } } },
    });
    const result = await confirm(body.data.id);
    expect(result.status).toBe(200);
    expect(result.body.data).toMatchObject({ deliveryFee: 20, totalAmount: 125 });
    expect(sent().order.shipping).toBe(20);
    expect(Number(db.state.shipments[0]!.cost)).toBe(99);
  });

  it('keeps the fee of an existing order after the shipping settings change, through confirmation', async () => {
    cartOf('100.00');
    const { body } = await place();
    expect((await updateSettings({ shippingFee: 35, freeShippingThreshold: 90 })).status).toBe(200);
    const result = await confirm(body.data.id);
    expect(result.body.data).toMatchObject({ deliveryFee: 20, totalAmount: 125 });
    expect(sent().order.shipping).toBe(20);
    // New orders use the new settings (100 >= 90 -> free); no restart needed.
    cartOf('100.00');
    expect((await place()).body.data.deliveryFee).toBe(0);
  });

  it.each([{ deliveryFee: 0 }, { shippingFee: 0 }, { shipping: 0 }, { totalAmount: 1 }, { deliveryFee: 0, shippingFee: 0, shipping: 0, totalAmount: 1 }])(
    'ignores a client-supplied price field %j: the server prices shipping from the settings', async (forged) => {
      cartOf('100.00');
      const previewed = await preview({ fulfillmentType: 'DELIVERY', addressId, ...forged });
      expect(previewed.body.data).toMatchObject({ deliveryFee: 20, totalAmount: 120 });
      const placed = await place({ fulfillmentType: 'DELIVERY', addressId, ...forged });
      expect(placed.status).toBe(201);
      expect(placed.body.data).toMatchObject({ deliveryFee: 20, totalAmount: 120 });
      expect(Number(stored(placed.body.data.id).deliveryFee)).toBe(20);
      expect((await confirm(placed.body.data.id)).body.data).toMatchObject({ deliveryFee: 20, totalAmount: 125 });
      expect(sent().order.shipping).toBe(20);
    },
  );

  it('refuses delivery confirmation only when no INBUCO delivery branch can be resolved', async () => {
    db.state.branches[0]!.isDefault = false;
    db.state.branches.push({ id: generateUuidV7(), name: 'Second', isActive: true, isDefault: false, deletedAt: null, erpExternalId: 'inbuco-2' });
    cartOf('100.00');
    const { body } = await place();
    const refused = await confirm(body.data.id);
    expect(refused.status).toBe(400);
    expect(refused.body.error.details.reason).toBe('MISSING_DELIVERY_BRANCH');
    expect(erp.submitOrder).not.toHaveBeenCalled();
    expect(stored(body.data.id)).toMatchObject({ status: 'PENDING' });
    db.state.branches.splice(1, 1); // a single active INBUCO branch is used when none is marked default
    expect((await confirm(body.data.id)).status).toBe(200);
    expect(sent().order.branch_id).toBe('inbuco-main');
  });

  it('does not use an inactive or placeholder branch as the default delivery branch', async () => {
    db.state.branches[0]!.erpExternalId = 'LEGACY-1';
    db.state.branches.push({ id: generateUuidV7(), name: 'Real', isActive: true, isDefault: false, deletedAt: null, erpExternalId: 'inbuco-real' });
    cartOf('100.00');
    const { body } = await place();
    expect((await confirm(body.data.id)).status).toBe(200);
    expect(sent().order.branch_id).toBe('inbuco-real');
  });

  it('dispatches a preparing delivery order without a Logestechs package (the gateway is optional)', async () => {
    cartOf('100.00');
    const { body } = await place();
    expect((await confirm(body.data.id)).status).toBe(200);
    approveInErp(db, body.data.id);
    expect((await setStatus(body.data.id, 'PREPARING')).status).toBe(200);
    const dispatched = await setStatus(body.data.id, 'OUT_FOR_DELIVERY');
    expect(dispatched.status).toBe(200);
    expect(dispatched.body.data).toMatchObject({ status: 'OUT_FOR_DELIVERY', deliveryFee: 20, totalAmount: 125 });
  });
});
