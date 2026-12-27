import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '@/app.js';
import { AppError } from '@/common/errors/AppError.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import type { InbucoOrderCreatedPayload } from '@/modules/integrations/inbuco.order-payload.js';
import { OrderIntegrationService } from '@/modules/integrations/order-integration.service.js';
import { addToCart, approveInErp, createInMemoryOrdersPrisma, seedAddress, seedBranchStock, seedProduct, seedUser } from './orders.test-helpers.js';

describe('Fulfillment and ERP boundary', () => {
  let db: ReturnType<typeof createInMemoryOrdersPrisma>;
  let app: ReturnType<typeof createApp>;
  let customer: ReturnType<typeof seedUser>;
  let admin: ReturnType<typeof seedUser>;
  let addressId: string;
  let branchId: string;
  let skuId: string;
  const erp = { submitOrder: vi.fn(async (_payload: InbucoOrderCreatedPayload) => ({ providerStatus: 'PROCESSED' })) };
  /** Test-only provider values for cases the INBUCO collection does not document (configured via env in real use). */
  const VALUES = { codPaymentMethod: 'cod-test', unpaidOrderStatus: 'unpaid-test', pickupOrderType: 'pickup-test' };
  const sellable = () => db.state.inventories[0]!.erpAvailable - db.state.inventories[0]!.reservedQuantity;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const place = (body: Record<string, unknown>) => request(app).post('/api/orders').set(auth(customer.token)).send(body);
  const confirm = (id: string) => request(app).patch(`/api/orders/${id}/confirm`).set(auth(admin.token));
  const status = (id: string, target: string) => request(app).patch(`/api/orders/${id}/status`).set(auth(admin.token)).send({ status: target });
  const pickupBranch = (id: string, selected = branchId, token = admin.token) =>
    request(app).put(`/api/orders/${id}/pickup`).set(auth(token)).send({ branchId: selected });

  beforeEach(() => {
    db = createInMemoryOrdersPrisma();
    customer = seedUser(db, 'CUSTOMER'); admin = seedUser(db, 'SUPER_ADMIN');
    skuId = seedProduct(db, { price: '50.00', stock: 10 }); addToCart(db, customer.id, skuId, 2);
    addressId = seedAddress(db, customer.id);
    branchId = generateUuidV7(); db.state.branches.push({ id: branchId, name: 'Main branch', addressLine: 'Collection street', isActive: true, deletedAt: null, erpExternalId: 'inbuco-branch-1' });
    erp.submitOrder.mockReset(); erp.submitOrder.mockResolvedValue({ providerStatus: 'PROCESSED' });
    const database = db as unknown as PrismaClient;
    app = createApp({ config: env, appInfo, prisma: database, orderIntegration: new OrderIntegrationService(database, erp, VALUES) });
  });

  it('creates a delivery order with an immutable address snapshot', async () => {
    const result = await place({ fulfillmentType: 'DELIVERY', addressId });
    expect(result.status).toBe(201); expect(result.body.data.fulfillmentType).toBe('DELIVERY');
    const street = result.body.data.deliveryAddress.street;
    db.state.addresses[0]!.street = 'A later profile edit';
    const loaded = await request(app).get(`/api/orders/${result.body.data.id}`).set(auth(customer.token));
    expect(loaded.body.data.deliveryAddress.street).toBe(street);
  });

  it('creates pickup without an address or customer-selected branch', async () => {
    const result = await place({ fulfillmentType: 'PICKUP' });
    expect(result.status).toBe(201); expect(result.body.data.deliveryAddress).toBeNull();
    expect(result.body.data.pickup).toBeNull(); expect(db.state.deliveries).toHaveLength(0);
    expect(sellable()).toBe(8); expect(db.state.movements).toHaveLength(1);
  });

  it.each([{ fulfillmentType: 'COURIER' }, { fulfillmentType: 'DELIVERY' },
    { fulfillmentType: 'PICKUP', addressId: 'invalid' }, { fulfillmentType: 'PICKUP', branchId: 'chosen-by-customer' }])(
    'validates fulfillment input %j', async (body) => { expect((await place(body)).status).toBe(422); },
  );

  describe('checkout preview fulfilment (pickup preview regression)', () => {
    const preview = (body: Record<string, unknown>) => request(app).post('/api/orders/preview').set(auth(customer.token)).send(body);

    it('A/C. previews PICKUP as PICKUP with a delivery fee of 0, no address and no address or shipping lookup', async () => {
      const res = await preview({ fulfillmentType: 'PICKUP' });

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        fulfillmentType: 'PICKUP', deliveryFee: 0, deliveryAddress: null, paymentMethods: ['CASH_ON_DELIVERY'],
        itemCount: 2, subtotalAmount: 100, discountAmount: 0, loyaltyDiscountAmount: 0, totalAmount: 100,
      });
      expect(db.address.findUnique).not.toHaveBeenCalled();
      expect(db.state.shipments).toHaveLength(0);
      expect(db.state.orders).toHaveLength(0);
    });

    it('B/E. previews DELIVERY, sent explicitly or by default, as DELIVERY with the address (unchanged)', async () => {
      for (const body of [{ fulfillmentType: 'DELIVERY', addressId }, { addressId }]) {
        const res = await preview(body);
        expect(res.status).toBe(200);
        // 100.00 < 150.00 free-shipping threshold: the configured 20.00 shipping fee.
        expect(res.body.data).toMatchObject({
          fulfillmentType: 'DELIVERY', deliveryFee: 20, subtotalAmount: 100, totalAmount: 120,
          deliveryAddress: { recipientName: 'Sarah Nour', shortAddress: 'ABCD1234' },
        });
      }
      expect(db.address.findUnique).toHaveBeenCalledTimes(2);
      expect((await preview({ fulfillmentType: 'DELIVERY' })).status).toBe(422); // delivery still needs an address
    });

    it('places the pickup order exactly as previewed: PICKUP, delivery fee 0, same total', async () => {
      const quoted = (await preview({ fulfillmentType: 'PICKUP' })).body.data;

      const placed = await place({ fulfillmentType: 'PICKUP' });

      expect(placed.status).toBe(201);
      expect(placed.body.data).toMatchObject({ fulfillmentType: 'PICKUP', deliveryFee: 0, totalAmount: quoted.totalAmount, deliveryAddress: null });
      expect(db.state.orders[0]).toMatchObject({ fulfillmentType: 'PICKUP', deliveryFee: '0.00' });
    });

    it('D. confirms a pickup order with no shipping quote, shipping reference or shipping charge', async () => {
      const { body } = await place({ fulfillmentType: 'PICKUP' });
      await pickupBranch(body.data.id);

      const confirmed = await confirm(body.data.id);

      expect(confirmed.status).toBe(200);
      expect(confirmed.body.data).toMatchObject({ status: 'CONFIRMED', fulfillmentType: 'PICKUP', deliveryFee: 0, shipment: null });
      expect(db.state.shipments).toHaveLength(0);
      expect(erp.submitOrder).toHaveBeenCalledTimes(1);
      expect(erp.submitOrder.mock.calls[0]![0].order).toMatchObject({ order_type: 'pickup-test', shipping: 0, total: 100 });
    });

    it('E. confirms a delivery order without a shipping quote, keeping the stored shipping fee', async () => {
      const { body } = await place({ fulfillmentType: 'DELIVERY', addressId });

      expect(body.data).toMatchObject({ fulfillmentType: 'DELIVERY', deliveryFee: 20 });
      const confirmed = await confirm(body.data.id);
      expect(confirmed.status).toBe(200);
      expect(confirmed.body.data).toMatchObject({ deliveryFee: 20 });
      expect(erp.submitOrder.mock.calls[0]![0].order.shipping).toBe(20);
    });
  });

  it('requires an active branch and restricts branch selection to staff', async () => {
    const { body } = await place({ fulfillmentType: 'PICKUP' });
    expect((await confirm(body.data.id)).status).toBe(400);
    expect(erp.submitOrder).not.toHaveBeenCalled();
    expect((await pickupBranch(body.data.id, branchId, customer.token)).status).toBe(403);
    db.state.branches[0]!.isActive = false;
    expect((await pickupBranch(body.data.id)).status).toBe(400);
    db.state.branches[0]!.isActive = true;
    expect((await pickupBranch(body.data.id)).body.data.pickup.branchName).toBe('Main branch');
  });

  it('keeps the reservation and status unchanged on ERP failure, then retries the same order', async () => {
    const { body } = await place({ fulfillmentType: 'PICKUP' }); await pickupBranch(body.data.id);
    erp.submitOrder.mockRejectedValueOnce(AppError.serviceUnavailable('ERP unavailable', { outcome: 'UNKNOWN' }));
    expect((await confirm(body.data.id)).status).toBe(503);
    expect(db.state.orders[0]?.status).toBe('PENDING'); expect(sellable()).toBe(8);
    expect(db.state.erpSubmissions[0]?.status).toBe('UNKNOWN');
    expect((await request(app).delete(`/api/orders/${body.data.id}`).set(auth(customer.token))).status).toBe(409);
    expect((await confirm(body.data.id)).status).toBe(200);
    expect(erp.submitOrder.mock.calls.map((call) => call[0].order.id)).toEqual([body.data.id, body.data.id]);
    expect(db.state.erpSubmissions[0]?.status).toBe('SUCCEEDED');
    expect(sellable()).toBe(8); expect(db.state.movements).toHaveLength(1);
    expect((await confirm(body.data.id)).status).toBe(409); expect(erp.submitOrder).toHaveBeenCalledTimes(2);
  });

  it('does not resend an accepted ERP order after a local rollback', async () => {
    const { body } = await place({ fulfillmentType: 'PICKUP' }); await pickupBranch(body.data.id);
    db.orderStatusHistory.create.mockRejectedValueOnce(new Error('Local disk unavailable'));
    expect((await confirm(body.data.id)).status).toBe(503);
    expect(db.state.orders[0]?.status).toBe('PENDING'); expect(db.state.erpSubmissions[0]?.status).toBe('SUCCEEDED');
    expect(sellable()).toBe(8);
    expect((await pickupBranch(body.data.id)).status).toBe(409);
    expect((await confirm(body.data.id)).status).toBe(200); expect(erp.submitOrder).toHaveBeenCalledTimes(1);
  });

  it('completes pickup through readiness and collection, records payment and branch notification', async () => {
    const { body } = await place({ fulfillmentType: 'PICKUP' }); await pickupBranch(body.data.id);
    await confirm(body.data.id);
    expect(db.state.notifications.find((row) => row.title === 'Order confirmed')?.body).toContain('Main branch');
    expect((await status(body.data.id, 'OUT_FOR_DELIVERY')).status).toBe(409);
    approveInErp(db, body.data.id);
    expect((await status(body.data.id, 'PREPARING')).status).toBe(200);
    expect((await status(body.data.id, 'READY_FOR_PICKUP')).status).toBe(200);
    const completed = await status(body.data.id, 'PICKED_UP'); expect(completed.status).toBe(200);
    expect(completed.body.data.payment.status).toBe('PAID'); expect(completed.body.data.pickup.pickedUpAt).toBeTruthy();
    expect(db.state.movements).toHaveLength(1);
  });

  it('confirms a delivery order without a shipping quote against the INBUCO delivery branch', async () => {
    const { body } = await place({ addressId });
    expect((await confirm(body.data.id)).status).toBe(200);
    expect(erp.submitOrder.mock.calls[0]![0].order.branch_id).toBe('inbuco-branch-1');
    expect(db.state.movements).toHaveLength(1); // confirmation does not touch stock
  });

  it('refuses a pickup branch without enough ERP stock for every line', async () => {
    const { body } = await place({ fulfillmentType: 'PICKUP' });
    seedBranchStock(db, skuId, branchId, 1);
    const res = await pickupBranch(body.data.id);
    expect(res.status).toBe(409); expect(res.body.message).toContain('does not have enough stock');
    expect(db.state.pickups).toHaveLength(0);
    seedBranchStock(db, skuId, generateUuidV7(), 50);
    db.state.branchStocks[0]!.erpAvailable = 2;
    expect((await pickupBranch(body.data.id)).status).toBe(200);
  });

  it('does not check branch stock for products without ERP branch rows', async () => {
    const { body } = await place({ fulfillmentType: 'PICKUP' });
    expect((await pickupBranch(body.data.id)).status).toBe(200);
  });

  it('does not contact ERP when the pickup branch lost its stock before confirmation', async () => {
    const { body } = await place({ fulfillmentType: 'PICKUP' });
    seedBranchStock(db, skuId, branchId, 5);
    expect((await pickupBranch(body.data.id)).status).toBe(200);
    db.state.branchStocks[0]!.erpAvailable = 1;
    expect((await confirm(body.data.id)).status).toBe(409); expect(erp.submitOrder).not.toHaveBeenCalled();
    expect(db.state.orders[0]?.status).toBe('PENDING');
  });

  it('filters the same order entity by fulfillment', async () => {
    await place({ fulfillmentType: 'PICKUP' }); addToCart(db, customer.id, skuId, 1); await place({ addressId });
    const result = await request(app).get('/api/orders/admin/all?fulfillmentType=PICKUP').set(auth(admin.token));
    expect(result.status).toBe(200); expect(result.body.data.pagination.total).toBe(1);
    expect(result.body.data.items[0].fulfillmentType).toBe('PICKUP'); expect(db.state.orders).toHaveLength(2);
  });

  it('allows only the owner to confirm delivery receipt and keeps cash collector separate', async () => {
    const { body } = await place({ addressId });
    db.state.orders[0]!.status = 'OUT_FOR_DELIVERY';
    const other = seedUser(db, 'CUSTOMER');
    const received = (token: string) => request(app).post(`/api/orders/${body.data.id}/received`).set(auth(token));
    expect((await received(other.token)).status).toBe(404);
    expect((await received(customer.token)).status).toBe(200);
    expect(db.state.orders[0]!.status).toBe('DELIVERED');
    expect(db.state.payments[0]!.collectedBy).toBeNull();
    // Customer-declared receipt completes the order at once; repeating the confirmation is idempotent (200, unchanged).
    expect(db.state.orders[0]).toMatchObject({ completionSource: 'CUSTOMER_CONFIRMATION', receiptConfirmedAt: expect.any(Date), finalizedAt: expect.any(Date) });
    const again = await received(customer.token);
    expect(again.status).toBe(200);
    expect(again.body.data.completion).toMatchObject({ state: 'COMPLETED', source: 'CUSTOMER_CONFIRMATION' });
    expect(db.state.statusHistory.filter((h) => h.eventType === 'ORDER_COMPLETED')).toHaveLength(1);
    db.state.orders[0]!.status = 'PREPARING';
    expect((await received(customer.token)).status).toBe(409);
  });

  it('rejects a concurrent confirmation while the ERP attempt is in progress', async () => {
    const { body } = await place({ fulfillmentType: 'PICKUP' }); await pickupBranch(body.data.id);
    db.state.erpSubmissions.push({ orderId: body.data.id, status: 'PROCESSING', attempts: 1 });
    expect((await confirm(body.data.id)).status).toBe(409);
    expect(erp.submitOrder).not.toHaveBeenCalled(); expect(db.state.movements).toHaveLength(1);
  });

  it('checks that the assigned branch is still active at confirmation', async () => {
    const { body } = await place({ fulfillmentType: 'PICKUP' }); await pickupBranch(body.data.id);
    db.state.branches[0]!.isActive = false;
    expect((await confirm(body.data.id)).status).toBe(400); expect(erp.submitOrder).not.toHaveBeenCalled();
  });

  it('protects return management and shipping actions with staff authorization', async () => {
    const { body } = await place({ fulfillmentType: 'PICKUP' });
    expect((await request(app).get('/api/orders/admin/return-requests').set(auth(customer.token))).status).toBe(403);
    expect((await request(app).get('/api/orders/admin/shipping/regions').set(auth(customer.token))).status).toBe(403);
    expect((await request(app).post(`/api/orders/${body.data.id}/shipment-cost`).set(auth(customer.token))).status).toBe(403);
    expect((await request(app).post(`/api/orders/${body.data.id}/shipment-cost`).set(auth(admin.token))
      .send({ originBranchId: branchId, shipmentReference: 'ABCD1234', originRegionId: 1, destinationRegionId: 1, destinationCityId: 1, destinationVillageId: 1 })).status).toBe(400);
    expect((await request(app).post(`/api/orders/${body.data.id}/returns`).set(auth(admin.token)).send({ reason: 'Reason' })).status).toBe(403);
    expect((await request(app).post(`/api/orders/${body.data.id}/returns`).set(auth(customer.token)).send({ reason: 'x' })).status).toBe(422);
  });
});
