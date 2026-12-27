import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { logger } from '@/common/utils/logger.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { OrderStatus } from '@/generated/prisma/enums.js';
import { notificationIdFromEventKey } from '@/modules/notifications/notification-events.js';
import { createNotificationsModule } from '@/modules/notifications/notifications.module.js';
import type { CreateNotificationInput } from '@/modules/notifications/notifications.types.js';
import { createOrdersModule } from '@/modules/orders/orders.module.js';
import { buildOrderStatusNotification } from '@/modules/orders/orders.notifications.js';

import {
  addToCart,
  createInMemoryOrdersPrisma,
  type MockPrisma,
  type Row,
  approveInErp,
  seedAddress,
  seedUser,
  seedProduct,
} from './orders.test-helpers.js';

describe('Orders Module Integration Tests', () => {
  let app: Express;
  let db: MockPrisma;
  let customer: { id: string; token: string };
  let otherCustomer: { id: string; token: string };
  let admin: { id: string; token: string };
  let superAdmin: { id: string; token: string };
  let productA: string;
  let productB: string;
  let addressId: string;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  /** Sellable stock: ERP stock minus local reservations. */
  const stockOf = (productId: string) => {
    const inv = db.state.inventories.find((i) => i.productId === productId);
    return inv ? inv.erpAvailable - inv.reservedQuantity : undefined;
  };

  const placeOrder = async (token = customer.token, body: Record<string, unknown> = { addressId }) =>
    request(app).post('/api/orders').set(auth(token)).send(body);

  const placeDefaultOrder = async () => {
    addToCart(db, customer.id, productA, 2);
    addToCart(db, customer.id, productB, 3);
    const res = await placeOrder();
    expect(res.status).toBe(201);
    return res.body.data;
  };

  beforeEach(() => {
    db = createInMemoryOrdersPrisma();
    app = createApp({ config: env, appInfo, prisma: db as unknown as PrismaClient, orderIntegration: { async confirm() {}, async ensureShipment() {} } });
    customer = seedUser(db, 'CUSTOMER', 'Sarah Nour');
    otherCustomer = seedUser(db, 'CUSTOMER', 'Ahmed Ali');
    admin = seedUser(db, 'ADMIN');
    db.grants.push({ userId: admin.id, code: 'ORDERS_VIEW' }, { userId: admin.id, code: 'ORDERS_UPDATE_STATUS' });
    superAdmin = seedUser(db, 'SUPER_ADMIN');
    productA = seedProduct(db, { price: '250.50', stock: 10, name: 'Hydrating Serum' });
    productB = seedProduct(db, { price: '99.99', stock: 5, name: 'Gentle Cleanser' });
    addressId = seedAddress(db, customer.id);
  });

  // ===========================================================================
  // 1. CUSTOMER FLOW
  // ===========================================================================
  describe('Customer flow', () => {
    it('creates a PENDING COD order from the cart with snapshots and totals', async () => {
      const order = await placeDefaultOrder();

      expect(order).toMatchObject({
        status: 'PENDING',
        fulfillmentType: 'DELIVERY',
        currency: 'SAR',
        subtotalAmount: 800.97,
        discountAmount: 0,
        deliveryFee: 0,
        totalAmount: 800.97,
        customer: { name: 'Sarah Nour', phone: expect.stringMatching(/^\+2010/), email: null },
        payment: { method: 'CASH_ON_DELIVERY', status: 'PENDING', amount: 800.97, paidAt: null },
        deliveryAddress: {
          recipientName: 'Sarah Nour',
          cityName: 'Cairo',
          areaName: 'New Cairo',
          street: '90th Street',
          building: '12',
        },
      });
      expect(order.orderNumber).toMatch(/^ORE-\d{8}-[0-9A-F]{8}$/);
      expect(order.statusHistory).toEqual([
        expect.objectContaining({ fromStatus: null, toStatus: 'PENDING' }),
      ]);
    });

    it('creates order items with price and product snapshots', async () => {
      const order = await placeDefaultOrder();

      expect(order.items).toHaveLength(2);
      const itemA = order.items.find((i: Row) => i.productId === productA);
      expect(itemA).toMatchObject({
        productName: 'Hydrating Serum',
        brandName: 'ORÈ Labs',
        sizeLabel: '30 ML',
        unitPrice: 250.5,
        quantity: 2,
        lineTotal: 501,
      });
      expect(db.state.orderItems).toHaveLength(2);
      expect(db.state.orderItems.find((i) => i.productId === productA)).toMatchObject({
        keyIngredient: 'Hyaluronic Acid',
        unitPrice: '250.50',
        lineTotal: '501.00',
      });
    });

    it('keeps historical snapshot data after the product changes', async () => {
      const order = await placeDefaultOrder();
      const product = db.state.products.find((p) => p.id === productA) as Row;
      product.regularPrice = '999.00';
      product.name = 'Renamed Product';

      const res = await request(app).get(`/api/orders/${order.id}`).set(auth(customer.token));
      const itemA = res.body.data.items.find((i: Row) => i.productId === productA);

      expect(itemA.productName).toBe('Hydrating Serum');
      expect(itemA.unitPrice).toBe(250.5);
      expect(res.body.data.totalAmount).toBe(800.97);
    });

    it('creates a COD payment record with PENDING status', async () => {
      const order = await placeDefaultOrder();

      expect(db.state.payments).toHaveLength(1);
      expect(db.state.payments[0]).toMatchObject({
        orderId: order.id,
        method: 'CASH_ON_DELIVERY',
        status: 'PENDING',
        amount: '800.97',
        currency: 'SAR',
      });
    });

    it('clears the cart after successful order creation', async () => {
      await placeDefaultOrder();

      expect(db.state.cartItems).toHaveLength(0);
      expect(db.state.carts).toHaveLength(1);
    });

    it('rejects an empty cart with 400', async () => {
      const noCart = await placeOrder();
      db.state.carts.push({ id: generateUuidV7(), userId: customer.id });
      const emptyCart = await placeOrder();

      for (const res of [noCart, emptyCart]) {
        expect(res.status).toBe(400);
        expect(res.body.message).toBe('Cart is empty');
      }
      expect(db.state.orders).toHaveLength(0);
    });

    it('rejects cart items that became unavailable with 409', async () => {
      const draftProduct = seedProduct(db, { productStatus: 'DRAFT' });
      const inactiveProduct = seedProduct(db, { productStatus: 'ARCHIVED' });
      addToCart(db, customer.id, productA, 1);
      addToCart(db, customer.id, draftProduct, 1);
      addToCart(db, customer.id, inactiveProduct, 1);

      const res = await placeOrder();

      expect(res.status).toBe(409);
      expect(res.body.message).toBe('Some items in your cart are unavailable');
      expect(res.body.error.details.items).toHaveLength(2);
      expect(res.body.error.details.items.every((i: Row) => i.reason === 'UNAVAILABLE')).toBe(true);
      expect(db.state.orders).toHaveLength(0);
      expect(db.state.cartItems).toHaveLength(3);
    });

    it('rejects cart quantities above current stock with 409', async () => {
      addToCart(db, customer.id, productB, 6);

      const res = await placeOrder();

      expect(res.status).toBe(409);
      expect(res.body.error.details.items[0]).toMatchObject({
        reason: 'INSUFFICIENT_STOCK',
        available: 5,
        requested: 6,
      });
    });

    it("rejects another user's address with 404", async () => {
      const foreignAddress = seedAddress(db, otherCustomer.id);
      addToCart(db, customer.id, productA, 1);

      const res = await placeOrder(customer.token, { addressId: foreignAddress });

      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Address not found');
      expect(db.state.orders).toHaveLength(0);
    });

    it('previews the order totals and payment methods without creating anything', async () => {
      addToCart(db, customer.id, productA, 2);
      addToCart(db, customer.id, productB, 3);

      const res = await request(app).post('/api/orders/preview').set(auth(customer.token)).send({ addressId });

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        currency: 'SAR',
        fulfillmentType: 'DELIVERY',
        paymentMethods: ['CASH_ON_DELIVERY'],
        itemCount: 5,
        subtotalAmount: 800.97,
        discountAmount: 0,
        deliveryFee: 0,
        totalAmount: 800.97,
        deliveryAddress: { recipientName: 'Sarah Nour', cityName: 'Cairo', areaName: 'New Cairo', landmark: 'Near the mall' },
      });
      expect(res.body.data.items).toEqual([
        expect.objectContaining({ productId: productA, productName: 'Hydrating Serum', sizeLabel: '30 ML', unitPrice: 250.5, quantity: 2, lineTotal: 501 }),
        expect.objectContaining({ productId: productB, unitPrice: 99.99, quantity: 3, lineTotal: 299.97 }),
      ]);
      expect(db.state.orders).toHaveLength(0);
      expect(db.state.payments).toHaveLength(0);
      expect(db.state.cartItems).toHaveLength(2);
    });

    it('applies the same cart and address checks to the preview', async () => {
      const preview = (body: Record<string, unknown>) =>
        request(app).post('/api/orders/preview').set(auth(customer.token)).send(body);

      expect((await preview({ addressId })).status).toBe(400);

      addToCart(db, customer.id, productB, 6);
      const stock = await preview({ addressId });
      expect(stock.status).toBe(409);
      expect(stock.body.error.details.items[0]).toMatchObject({ reason: 'INSUFFICIENT_STOCK', available: 5 });

      db.state.cartItems.splice(0);
      addToCart(db, customer.id, productA, 1);
      expect((await preview({ addressId: seedAddress(db, otherCustomer.id) })).status).toBe(404);
      expect((await preview({ addressId: seedAddress(db, customer.id, { isDeliverable: false }) })).status).toBe(400);
      expect((await preview({ addressId: 'nope' })).status).toBe(422);
    });

    it('creates only one order when the same cart is submitted twice at once', async () => {
      addToCart(db, customer.id, productA, 1);

      const responses = await Promise.all([placeOrder(), placeOrder()]);
      const statuses = responses.map((res) => res.status).sort();

      expect(statuses[0]).toBe(201);
      expect([400, 409]).toContain(statuses[1]);
      expect(db.state.orders).toHaveLength(1);
      expect(db.state.payments).toHaveLength(1);
    });

    it('rolls back when the cart lines were already claimed by another submission', async () => {
      addToCart(db, customer.id, productA, 1);
      db.cartItem.deleteMany.mockResolvedValueOnce({ count: 0 });

      const res = await placeOrder();

      expect(res.status).toBe(409);
      expect(res.body.error.details).toEqual({ reason: 'CART_CHANGED' });
      expect(db.state.orders).toHaveLength(0);
      expect(db.state.payments).toHaveLength(0);
    });

    it('rejects an address in an undeliverable area with 400', async () => {
      const blockedAddress = seedAddress(db, customer.id, { isDeliverable: false });
      addToCart(db, customer.id, productA, 1);

      const res = await placeOrder(customer.token, { addressId: blockedAddress });

      expect(res.status).toBe(400);
    });

    it('rejects a legacy address that has no short address (SPL)', async () => {
      const legacy = seedAddress(db, customer.id);
      (db.state.addresses.find((row) => row.id === legacy) as Record<string, unknown>).shortAddress = null;
      addToCart(db, customer.id, productA, 1);

      const res = await placeOrder(customer.token, { addressId: legacy });

      expect(res.status).toBe(400);
      expect(res.body.error.details).toMatchObject({ reason: 'SHORT_ADDRESS_REQUIRED' });
    });

    it.each<[Record<string, unknown>]>([[{}], [{ addressId: 'not-a-uuid' }], [{ addressId: generateUuidV7(), notes: 'x'.repeat(501) }]])(
      'rejects invalid payload %j with 422',
      async (body) => {
        const res = await placeOrder(customer.token, body);
        expect(res.status).toBe(422);
      },
    );

    it('lists only the current user orders', async () => {
      await placeDefaultOrder();
      addToCart(db, otherCustomer.id, productA, 1);
      const otherAddress = seedAddress(db, otherCustomer.id);
      await placeOrder(otherCustomer.token, { addressId: otherAddress });

      const res = await request(app).get('/api/orders').set(auth(customer.token));

      expect(res.status).toBe(200);
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0]).toEqual({
        id: expect.any(String),
        orderNumber: expect.any(String),
        status: 'PENDING',
        fulfillmentType: 'DELIVERY',
        totalAmount: 800.97,
        currency: 'SAR',
        itemCount: 2,
        customerName: expect.any(String),
        customerPhone: expect.any(String),
        paymentMethod: 'CASH_ON_DELIVERY',
        paymentStatus: 'PENDING',
        placedAt: expect.any(String),
        itemPreviews: [
          { productName: expect.any(String), imageUrl: expect.any(String) },
          { productName: expect.any(String), imageUrl: expect.any(String) },
        ],
      });
      expect(res.body.data.pagination).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
    });

    it('returns order details for the owner without internal fields', async () => {
      const order = await placeDefaultOrder();

      const res = await request(app).get(`/api/orders/${order.id}`).set(auth(customer.token));

      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(order.id);
      expect(res.body.data.items).toHaveLength(2);
      expect(res.body.data.userId).toBeUndefined();
      expect(res.body.data.payment.collectedBy).toBeUndefined();
    });

    it('cancels a PENDING order and releases its stock reservation', async () => {
      const order = await placeDefaultOrder();

      const res = await request(app).delete(`/api/orders/${order.id}`).set(auth(customer.token));

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('CANCELLED');
      expect(res.body.data.cancelledAt).not.toBeNull();
      expect(res.body.data.payment.status).toBe('CANCELLED');
      expect(res.body.data.statusHistory.at(-1)).toMatchObject({ fromStatus: 'PENDING', toStatus: 'CANCELLED' });
      expect(db.state.movements.filter((m) => m.type === 'SALE')).toHaveLength(2);
      expect(db.state.movements.filter((m) => m.type === 'ORDER_CANCELLED')).toHaveLength(2);
      expect(stockOf(productA)).toBe(10);
      expect(stockOf(productB)).toBe(5);
    });

    it('cancels a CONFIRMED order before it leaves the store (policy 5.1)', async () => {
      const order = await placeDefaultOrder();
      await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(admin.token));

      const res = await request(app).delete(`/api/orders/${order.id}`).set(auth(customer.token));

      expect(res.status).toBe(200);
      expect(db.state.orders[0]?.status).toBe('CANCELLED');
    });

    it('cannot cancel an order that has left the store (READY_FOR_PICKUP / OUT_FOR_DELIVERY)', async () => {
      const order = await placeDefaultOrder();
      for (const status of ['READY_FOR_PICKUP', 'OUT_FOR_DELIVERY']) {
        (db.state.orders[0] as Row).status = status;
        const res = await request(app).delete(`/api/orders/${order.id}`).set(auth(customer.token));
        expect(res.status).toBe(409);
        expect(db.state.orders[0]?.status).toBe(status);
      }
    });

    it('admin cancels any PENDING order with a reason and releases the reservation', async () => {
      const order = await placeDefaultOrder();
      const { service } = createOrdersModule({ integration: { async confirm() {}, async ensureShipment() {} }, database: db as unknown as PrismaClient });

      const detail = await service.cancelOrderAsAdmin(admin.id, order.id, 'Customer unreachable');

      expect(detail.status).toBe('CANCELLED');
      expect(detail.cancelReason).toBe('Customer unreachable');
      expect(detail.payment?.status).toBe('CANCELLED');
      expect(detail.statusHistory.at(-1)).toMatchObject({
        fromStatus: 'PENDING',
        toStatus: 'CANCELLED',
        note: 'Customer unreachable',
      });
      expect(db.state.statusHistory.at(-1)?.changedBy).toBe(admin.id);
      expect(db.state.movements.filter((m) => m.type === 'ORDER_CANCELLED')).toHaveLength(2);
      expect(stockOf(productA)).toBe(10);
    });

    it('admin cannot cancel an order that is OUT_FOR_DELIVERY (409)', async () => {
      const order = await placeDefaultOrder();
      (db.state.orders[0] as Row).status = 'OUT_FOR_DELIVERY';
      const { service } = createOrdersModule({ integration: { async confirm() {}, async ensureShipment() {} }, database: db as unknown as PrismaClient });

      await expect(service.cancelOrderAsAdmin(admin.id, order.id)).rejects.toMatchObject({ statusCode: 409 });
      expect(db.state.orders[0]?.status).toBe('OUT_FOR_DELIVERY');
    });
  });

  // ===========================================================================
  // 2. SECURITY
  // ===========================================================================
  describe('Order history, cancellation flags and rating', () => {
    const setStatus = (orderId: string, status: OrderStatus) => {
      (db.state.orders.find((o) => o.id === orderId) as Row).status = status;
    };
    const listOrders = (query = '', token = customer.token) =>
      request(app).get(`/api/orders${query}`).set(auth(token));
    const rate = (orderId: string, body: Record<string, unknown>, token = customer.token) =>
      request(app).post(`/api/orders/${orderId}/review`).set(auth(token)).send(body);

    it('lists item previews and splits current from past orders by status', async () => {
      db.state.inventories.forEach((i) => { i.erpAvailable = 100; });
      const first = await placeDefaultOrder();
      const second = await placeDefaultOrder();
      const third = await placeDefaultOrder();
      setStatus(first.id, OrderStatus.DELIVERED);
      setStatus(second.id, OrderStatus.CANCELLED);

      const all = await listOrders();
      expect(all.status).toBe(200);
      expect(all.body.data.pagination.total).toBe(3);
      expect(all.body.data.items[0].itemPreviews).toEqual([
        { productName: expect.any(String), imageUrl: expect.stringMatching(/^https:\/\//) },
        { productName: expect.any(String), imageUrl: expect.stringMatching(/^https:\/\//) },
      ]);

      const current = await listOrders('?scope=current');
      expect(current.body.data.items.map((o: Row) => o.id)).toEqual([third.id]);
      expect(current.body.data.pagination.total).toBe(1);

      const past = await listOrders('?scope=past');
      expect(past.body.data.items.map((o: Row) => o.id).sort()).toEqual([first.id, second.id].sort());

      const invalid = await listOrders('?scope=everything');
      expect(invalid.status).toBe(422);
    });

    it('never lists another customer\'s orders in any scope', async () => {
      await placeDefaultOrder();
      for (const query of ['', '?scope=current', '?scope=past']) {
        const res = await listOrders(query, otherCustomer.token);
        expect(res.body.data.items).toEqual([]);
        expect(res.body.data.pagination.total).toBe(0);
      }
    });

    it('reports canCancel only until the order leaves the store', async () => {
      const order = await placeDefaultOrder();
      expect(order).toMatchObject({ canCancel: true, canReview: false, review: null });

      setStatus(order.id, OrderStatus.PREPARING);
      expect((await request(app).get(`/api/orders/${order.id}`).set(auth(customer.token))).body.data.canCancel).toBe(true);
      setStatus(order.id, OrderStatus.OUT_FOR_DELIVERY);
      const away = await request(app).get(`/api/orders/${order.id}`).set(auth(customer.token));
      expect(away.body.data.canCancel).toBe(false);
      const cancel = await request(app).delete(`/api/orders/${order.id}`).set(auth(customer.token));
      expect(cancel.status).toBe(409);
    });

    it('rates a delivered order once and returns the review on the order', async () => {
      const order = await placeDefaultOrder();
      setStatus(order.id, OrderStatus.DELIVERED);
      const before = await request(app).get(`/api/orders/${order.id}`).set(auth(customer.token));
      expect(before.body.data).toMatchObject({ canReview: true, canCancel: false, review: null });

      const res = await rate(order.id, { rating: 5, comment: '  Lovely packaging  ' });
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({
        id: order.id,
        canReview: false,
        review: { rating: 5, comment: 'Lovely packaging' },
      });
      expect(db.state.orderReviews).toEqual([
        expect.objectContaining({ orderId: order.id, userId: customer.id, rating: 5, comment: 'Lovely packaging' }),
      ]);

      const again = await rate(order.id, { rating: 4 });
      expect(again.status).toBe(409);
      expect(again.body.message).toBe('You have already rated this order');
      expect(db.state.orderReviews).toHaveLength(1);
    });

    const deliveredOrder = async () => {
      const order = await placeDefaultOrder();
      setStatus(order.id, OrderStatus.DELIVERED);
      const [serum, cleanser] = order.items as Row[];
      return { order, serum: serum as Row, cleanser: cleanser as Row };
    };

    it('rates each product on its own as a verified review shown on the order item', async () => {
      const { order, serum, cleanser } = await deliveredOrder();

      const res = await rate(order.id, {
        items: [
          { productId: serum.productId, rating: 5, comment: 'Glowing skin in a week' },
          { productId: cleanser.productId, rating: 4 },
        ],
      });

      expect(res.status).toBe(201);
      const items = res.body.data.items as Row[];
      expect(items.find((item) => item.id === serum.id)?.review).toMatchObject({ rating: 5, comment: 'Glowing skin in a week' });
      expect(items.find((item) => item.id === cleanser.id)?.review).toMatchObject({ rating: 4, comment: null });
      expect(res.body.data).toMatchObject({ canReview: false, review: { rating: 5, comment: null } });

      expect(db.state.productReviews).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ userId: customer.id, productId: serum.productId, orderItemId: serum.id, rating: 5, status: 'PUBLISHED' }),
          expect.objectContaining({ userId: customer.id, productId: cleanser.productId, orderItemId: cleanser.id, rating: 4 }),
        ]),
      );
      expect(db.state.products.find((p) => p.id === serum.productId)).toMatchObject({ ratingAvg: 5, ratingCount: 1 });
      expect(db.state.products.find((p) => p.id === cleanser.productId)).toMatchObject({ ratingAvg: 4, ratingCount: 1 });
    });

    it('replaces the earlier review when the same product is rated again from a later order', async () => {
      const first = await deliveredOrder();
      await rate(first.order.id, {
        items: [
          { productId: first.serum.productId, rating: 2, comment: 'Too sticky for me' },
          { productId: first.cleanser.productId, rating: 4 },
        ],
      });
      // The store had hidden the old review; the new one is published again.
      (db.state.productReviews.find((r) => r.productId === first.serum.productId) as Row).status = 'HIDDEN';

      addToCart(db, customer.id, productA, 1);
      const second = (await placeOrder()).body.data;
      setStatus(second.id, OrderStatus.DELIVERED);
      const secondItem = second.items[0] as Row;

      const res = await rate(second.id, { items: [{ productId: first.serum.productId, rating: 5, comment: 'Loving it now' }] });
      expect(res.status).toBe(201);

      expect(db.state.productReviews.filter((r) => r.productId === first.serum.productId)).toEqual([
        expect.objectContaining({ orderItemId: secondItem.id, rating: 5, comment: 'Loving it now', status: 'PUBLISHED' }),
      ]);
      expect(db.state.products.find((p) => p.id === first.serum.productId)).toMatchObject({ ratingAvg: 5, ratingCount: 1 });

      const older = await request(app).get(`/api/orders/${first.order.id}`).set(auth(customer.token));
      const olderItems = older.body.data.items as Row[];
      expect(olderItems.find((item) => item.id === first.serum.id)?.review).toBeNull();
      expect(olderItems.find((item) => item.id === first.cleanser.id)?.review).toMatchObject({ rating: 4 });
    });

    it('still accepts one order-wide rating and applies it to every product', async () => {
      const { order, serum, cleanser } = await deliveredOrder();
      db.state.productReviews.push({
        id: generateUuidV7(),
        userId: customer.id,
        productId: serum.productId,
        orderItemId: null,
        rating: 1,
        comment: 'My earlier review',
        status: 'PUBLISHED',
      });

      const res = await rate(order.id, { rating: 4, comment: 'Lovely packaging' });

      expect(res.status).toBe(201);
      expect(db.state.productReviews).toHaveLength(2);
      for (const item of [serum, cleanser]) {
        expect(db.state.productReviews).toContainEqual(
          expect.objectContaining({ productId: item.productId, orderItemId: item.id, rating: 4, comment: 'Lovely packaging' }),
        );
      }
      expect(res.body.data.review).toMatchObject({ rating: 4, comment: 'Lovely packaging' });
    });

    it('saves nothing when a product review cannot be written', async () => {
      const errorLog = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
      db.productReview.create.mockRejectedValueOnce(new Error('reviews store down'));
      const { order, serum, cleanser } = await deliveredOrder();

      const res = await rate(order.id, {
        items: [
          { productId: serum.productId, rating: 5 },
          { productId: cleanser.productId, rating: 3 },
        ],
      });

      expect(res.status).toBe(500);
      expect(db.state.orderReviews).toHaveLength(0);
      expect(db.state.productReviews).toHaveLength(0);
      errorLog.mockRestore();
    });

    it('requires a rating for every product of the order and nothing else', async () => {
      const { order, serum, cleanser } = await deliveredOrder();
      const issue = async (body: Record<string, unknown>) => {
        const res = await rate(order.id, body);
        expect(res.status).toBe(422);
        return res.body.errors as Row[];
      };

      expect(await issue({ items: [{ productId: serum.productId, rating: 5 }] })).toContainEqual(
        expect.objectContaining({ path: 'items', message: 'Rate every product in this order' }),
      );
      expect(
        await issue({
          items: [
            { productId: serum.productId, rating: 5 },
            { productId: cleanser.productId, rating: 5 },
            { productId: generateUuidV7(), rating: 5 },
          ],
        }),
      ).toContainEqual(expect.objectContaining({ path: 'items.2.productId', message: 'This product is not part of the order' }));
      await issue({ items: [{ productId: serum.productId, rating: 5 }, { productId: serum.productId, rating: 4 }] });
      await issue({ items: [{ productId: serum.productId, rating: 5 }, { productId: cleanser.productId, rating: 5 }], rating: 5 });
      await issue({ items: [] });
      await issue({ items: [{ productId: serum.productId, rating: 9 }, { productId: cleanser.productId, rating: 5 }] });
      await issue({ items: [{ productId: serum.productId, rating: 5, comment: 'ok' }, { productId: cleanser.productId, rating: 5 }] });
      expect(db.state.orderReviews).toHaveLength(0);
      expect(db.state.productReviews).toHaveLength(0);
    });

    it('accepts a rating without a comment', async () => {
      const order = await placeDefaultOrder();
      setStatus(order.id, OrderStatus.DELIVERED);
      const res = await rate(order.id, { rating: 3 });
      expect(res.status).toBe(201);
      expect(res.body.data.review).toMatchObject({ rating: 3, comment: null });
    });

    it('refuses to rate orders that were not delivered', async () => {
      const order = await placeDefaultOrder();
      const pending = await rate(order.id, { rating: 5 });
      expect(pending.status).toBe(409);
      setStatus(order.id, OrderStatus.CANCELLED);
      const cancelled = await rate(order.id, { rating: 5 });
      expect(cancelled.status).toBe(409);
      expect(db.state.orderReviews).toHaveLength(0);
    });

    it('hides another customer\'s order from rating', async () => {
      const order = await placeDefaultOrder();
      setStatus(order.id, OrderStatus.DELIVERED);
      const res = await rate(order.id, { rating: 5 }, otherCustomer.token);
      expect(res.status).toBe(404);
      expect(db.state.orderReviews).toHaveLength(0);
    });

    it('validates the rating body', async () => {
      const order = await placeDefaultOrder();
      setStatus(order.id, OrderStatus.DELIVERED);
      for (const body of [{}, { rating: 0 }, { rating: 6 }, { rating: 4.5 }, { rating: 4, comment: 'ok' }]) {
        const res = await rate(order.id, body);
        expect(res.status).toBe(422);
      }
      const unknown = await rate(generateUuidV7(), { rating: 5 });
      expect(unknown.status).toBe(404);
      const badId = await rate('not-a-uuid', { rating: 5 });
      expect(badId.status).toBe(422);
    });

    it('requires authentication to rate', async () => {
      const order = await placeDefaultOrder();
      const res = await request(app).post(`/api/orders/${order.id}/review`).send({ rating: 5 });
      expect(res.status).toBe(401);
    });
  });

  describe('Reorder', () => {
    const reorder = (orderId: string, token = customer.token) =>
      request(app).post(`/api/orders/${orderId}/reorder`).set(auth(token));
    const productOf = (productId: string) => db.state.products.find((p) => p.id === productId) as Row;
    /** The ERP has absorbed the sold units (Phase 2 releases the reservation), so only ERP stock limits a reorder. */
    const releaseReservations = () => db.state.inventories.forEach((i) => { i.reservedQuantity = 0; });

    it('puts the same products back in the cart, charged at today\'s prices', async () => {
      const order = await placeDefaultOrder();
      (db.state.orders[0] as Row).status = OrderStatus.DELIVERED;
      releaseReservations();
      productOf(productA).regularPrice = '300.00';

      const res = await reorder(order.id);

      expect(res.status).toBe(200);
      expect(res.body.data.priceChangedCount).toBe(1);
      expect(res.body.data.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ productName: 'Hydrating Serum', status: 'ADDED', requestedQuantity: 2, addedQuantity: 2, previousUnitPrice: 250.5, currentUnitPrice: 300 }),
          expect.objectContaining({ productName: 'Gentle Cleanser', status: 'ADDED', requestedQuantity: 3, addedQuantity: 3, previousUnitPrice: 99.99, currentUnitPrice: 99.99 }),
        ]),
      );
      expect(res.body.data.cart.summary).toMatchObject({ totalItems: 5, totalPrice: 899.97 });

      const checkout = await request(app).post('/api/orders/preview').set(auth(customer.token)).send({ addressId });
      expect(checkout.body.data.subtotalAmount).toBe(899.97);
    });

    it('adds what it can: unavailable products are skipped and quantities follow stock', async () => {
      const order = await placeDefaultOrder();
      releaseReservations();
      addToCart(db, customer.id, productB, 1);
      (db.state.inventories.find((i) => i.productId === productB) as Row).erpAvailable = 2;
      productOf(productA).status = 'ARCHIVED';

      const res = await reorder(order.id);

      expect(res.status).toBe(200);
      expect(res.body.data.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ productName: 'Hydrating Serum', status: 'UNAVAILABLE', addedQuantity: 0, currentUnitPrice: null }),
          expect.objectContaining({ productName: 'Gentle Cleanser', status: 'PARTIAL', requestedQuantity: 3, addedQuantity: 1 }),
        ]),
      );
      expect(db.state.cartItems.filter((i) => i.productId === productB)).toEqual([expect.objectContaining({ quantity: 2 })]);
      expect(db.state.cartItems.some((i) => i.productId === productA)).toBe(false);
      expect(res.body.data.priceChangedCount).toBe(0);
    });

    it('fails without touching the cart when nothing can be added', async () => {
      const order = await placeDefaultOrder();
      productOf(productA).status = 'ARCHIVED';
      productOf(productB).status = 'ARCHIVED';

      const res = await reorder(order.id);

      expect(res.status).toBe(409);
      expect(res.body.message).toBe('None of the products from this order can be added to your cart right now');
      expect(db.state.cartItems).toHaveLength(0);
    });

    it('only reorders the customer\'s own orders', async () => {
      const order = await placeDefaultOrder();
      expect((await reorder(order.id, otherCustomer.token)).status).toBe(404);
      expect((await reorder(generateUuidV7())).status).toBe(404);
      expect((await reorder('not-a-uuid')).status).toBe(422);
      expect((await request(app).post(`/api/orders/${order.id}/reorder`)).status).toBe(401);
      expect(db.state.cartItems).toHaveLength(0);
    });
  });

  describe('Security', () => {
    it('rejects every route without authentication with 401', async () => {
      const id = generateUuidV7();
      const responses = await Promise.all([
        request(app).post('/api/orders').send({ addressId }),
        request(app).get('/api/orders'),
        request(app).get(`/api/orders/${id}`),
        request(app).delete(`/api/orders/${id}`),
        request(app).get('/api/orders/admin/all'),
        request(app).patch(`/api/orders/${id}/confirm`),
        request(app).patch(`/api/orders/${id}/status`).send({ status: 'PREPARING' }),
      ]);

      for (const res of responses) {
        expect(res.status).toBe(401);
      }
    });

    it("customer cannot view or cancel another user's order", async () => {
      const order = await placeDefaultOrder();

      const view = await request(app).get(`/api/orders/${order.id}`).set(auth(otherCustomer.token));
      const cancel = await request(app).delete(`/api/orders/${order.id}`).set(auth(otherCustomer.token));

      expect(view.status).toBe(404);
      expect(cancel.status).toBe(404);
      expect(db.state.orders[0]?.status).toBe('PENDING');
    });

    it('customer cannot confirm orders, update statuses, or list all orders', async () => {
      const order = await placeDefaultOrder();

      const confirm = await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(customer.token));
      const status = await request(app)
        .patch(`/api/orders/${order.id}/status`)
        .set(auth(customer.token))
        .send({ status: 'PREPARING' });
      const list = await request(app).get('/api/orders/admin/all').set(auth(customer.token));

      for (const res of [confirm, status, list]) {
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('FORBIDDEN');
      }
      expect(db.state.orders[0]?.status).toBe('PENDING');
      expect(db.state.movements).toHaveLength(2);
    });

    it('ADMIN without order permissions cannot list, confirm, or advance orders', async () => {
      const order = await placeDefaultOrder();
      const restricted = seedUser(db, 'ADMIN');

      const list = await request(app).get('/api/orders/admin/all').set(auth(restricted.token));
      const confirm = await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(restricted.token));
      const status = await request(app)
        .patch(`/api/orders/${order.id}/status`)
        .set(auth(restricted.token))
        .send({ status: 'PREPARING' });

      for (const res of [list, confirm, status]) {
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('FORBIDDEN');
      }
      expect(db.state.orders[0]?.status).toBe('PENDING');
      expect(db.state.movements).toHaveLength(2);
    });

    it('ORDERS_VIEW alone lists orders but cannot confirm them', async () => {
      const order = await placeDefaultOrder();
      const viewer = seedUser(db, 'ADMIN');
      db.grants.push({ userId: viewer.id, code: 'ORDERS_VIEW' });

      const list = await request(app).get('/api/orders/admin/all').set(auth(viewer.token));
      const confirm = await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(viewer.token));

      expect(list.status).toBe(200);
      expect(confirm.status).toBe(403);
      expect(db.state.orders[0]?.status).toBe('PENDING');
    });

    it('ADMIN needs ORDERS_VIEW to read a customer order by ID, while customers still read their own', async () => {
      const order = await placeDefaultOrder();
      const restricted = seedUser(db, 'ADMIN');

      const blocked = await request(app).get(`/api/orders/${order.id}`).set(auth(restricted.token));
      db.grants.push({ userId: restricted.id, code: 'ORDERS_VIEW' });
      const allowed = await request(app).get(`/api/orders/${order.id}`).set(auth(restricted.token));
      const owner = await request(app).get(`/api/orders/${order.id}`).set(auth(customer.token));
      const stranger = await request(app).get(`/api/orders/${order.id}`).set(auth(otherCustomer.token));

      expect(blocked.status).toBe(403);
      expect(blocked.body.data).toBeUndefined();
      expect(allowed.status).toBe(200);
      expect(owner.status).toBe(200);
      expect(stranger.status).toBe(404);
    });
  });

  // ===========================================================================
  // 3. ADMIN FLOW
  // ===========================================================================
  describe('Admin flow', () => {
    it('admin can list all orders with pagination and status filter', async () => {
      const first = await placeDefaultOrder();
      addToCart(db, otherCustomer.id, productA, 1);
      await placeOrder(otherCustomer.token, { addressId: seedAddress(db, otherCustomer.id) });
      await request(app).patch(`/api/orders/${first.id}/confirm`).set(auth(admin.token));

      const all = await request(app).get('/api/orders/admin/all?page=1&limit=1').set(auth(admin.token));
      const confirmed = await request(app).get('/api/orders/admin/all?status=CONFIRMED').set(auth(superAdmin.token));
      const badFilter = await request(app).get('/api/orders/admin/all?status=SHIPPED').set(auth(admin.token));

      expect(all.status).toBe(200);
      expect(all.body.data.items).toHaveLength(1);
      expect(all.body.data.pagination).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });
      expect(confirmed.body.data.items).toHaveLength(1);
      expect(confirmed.body.data.items[0].id).toBe(first.id);
      expect(badFilter.status).toBe(422);
    });

    it('admin can view any order details', async () => {
      const order = await placeDefaultOrder();

      const res = await request(app).get(`/api/orders/${order.id}`).set(auth(admin.token));

      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(order.id);
    });

    it('admin can confirm a PENDING order', async () => {
      const order = await placeDefaultOrder();

      const res = await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(admin.token));

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('CONFIRMED');
      expect(res.body.data.payment.status).toBe('PENDING');
      expect(res.body.data.statusHistory.at(-1)).toMatchObject({ fromStatus: 'PENDING', toStatus: 'CONFIRMED' });
    });

    it('cannot confirm an order twice or confirm a cancelled order', async () => {
      const order = await placeDefaultOrder();
      await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(admin.token));
      const again = await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(admin.token));

      addToCart(db, customer.id, productA, 1);
      const second = (await placeOrder()).body.data;
      await request(app).delete(`/api/orders/${second.id}`).set(auth(customer.token));
      const cancelled = await request(app).patch(`/api/orders/${second.id}/confirm`).set(auth(admin.token));

      expect(again.status).toBe(409);
      expect(cancelled.status).toBe(409);
      // 2 SALE (first order) + 1 SALE and 1 ORDER_CANCELLED (second order); confirming never moves stock.
      expect(db.state.movements).toHaveLength(4);
    });

    it('advances through the full lifecycle and marks COD payment PAID on delivery', async () => {
      const order = await placeDefaultOrder();
      await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(admin.token));
      approveInErp(db, order.id);

      const statuses = ['PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
      let last: request.Response | undefined;
      for (const status of statuses) {
        last = await request(app)
          .patch(`/api/orders/${order.id}/status`)
          .set(auth(superAdmin.token))
          .send({ status, note: `Moved to ${status}` });
        expect(last.status).toBe(200);
        expect(last.body.data.status).toBe(status);
      }

      expect(last?.body.data.payment).toMatchObject({ status: 'PAID', paidAt: expect.any(String) });
      expect(last?.body.data.completedAt).not.toBeNull();
      expect(db.state.payments[0]?.collectedBy).toBe(superAdmin.id);
      expect(db.state.deliveries[0]?.dispatchedAt).toBeInstanceOf(Date);
      expect(db.state.deliveries[0]?.deliveredAt).toBeInstanceOf(Date);
      expect(last?.body.data.statusHistory.map((h: Row) => h.toStatus)).toEqual([
        'PENDING',
        'CONFIRMED',
        'PREPARING',
        'OUT_FOR_DELIVERY',
        'DELIVERED',
      ]);
    });

    it('rejects invalid status transitions with 409', async () => {
      const order = await placeDefaultOrder();
      const setStatus = (status: string) =>
        request(app).patch(`/api/orders/${order.id}/status`).set(auth(admin.token)).send({ status });

      const pendingToPreparing = await setStatus('PREPARING');
      const confirmViaStatus = await setStatus('CONFIRMED');
      await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(admin.token));
      const skipAhead = await setStatus('DELIVERED');
      const cancelViaStatus = await setStatus('CANCELLED');
      const pickupFlow = await setStatus('READY_FOR_PICKUP');

      for (const res of [pendingToPreparing, confirmViaStatus, skipAhead, cancelViaStatus, pickupFlow]) {
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('CONFLICT');
      }
      expect(confirmViaStatus.body.message).toContain('/confirm');
      expect(db.state.orders[0]?.status).toBe('CONFIRMED');
    });

    it('rejects unknown status values with 422', async () => {
      const order = await placeDefaultOrder();

      const res = await request(app)
        .patch(`/api/orders/${order.id}/status`)
        .set(auth(admin.token))
        .send({ status: 'SHIPPED' });

      expect(res.status).toBe(422);
    });

    it('returns 404 when confirming a non-existent order', async () => {
      const res = await request(app).patch(`/api/orders/${generateUuidV7()}/confirm`).set(auth(admin.token));

      expect(res.status).toBe(404);
    });
  });

  describe('Audit trail', () => {
    it('records confirmation and every lifecycle step against the authenticated admin', async () => {
      const order = await placeDefaultOrder();
      await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(admin.token)).expect(200);
      approveInErp(db, order.id);
      await request(app)
        .patch(`/api/orders/${order.id}/status`)
        .set(auth(superAdmin.token))
        .send({ status: 'PREPARING', note: 'Packing now', adminId: admin.id })
        .expect(200);

      expect(db.auditLogs).toHaveLength(2);
      expect(db.auditLogs[0]).toMatchObject({
        admin: { connect: { id: admin.id } },
        action: 'ORDER_STATUS_UPDATED',
        module: 'ORDERS',
        entityType: 'Order',
        entityId: order.id,
        oldValue: { status: 'PENDING' },
        newValue: { status: 'CONFIRMED', orderNumber: order.orderNumber },
      });
      expect(db.auditLogs[1]).toMatchObject({
        admin: { connect: { id: superAdmin.id } },
        action: 'ORDER_STATUS_UPDATED',
        oldValue: { status: 'CONFIRMED' },
        newValue: { status: 'PREPARING', note: 'Packing now' },
      });
    });

    it('audits a customer cancellation once and never audits rejected transitions', async () => {
      const order = await placeDefaultOrder();
      await request(app).patch(`/api/orders/${order.id}/status`).set(auth(admin.token)).send({ status: 'DELIVERED' }).expect(409);
      await request(app).patch(`/api/orders/${generateUuidV7()}/confirm`).set(auth(admin.token)).expect(404);
      await request(app).delete(`/api/orders/${order.id}`).set(auth(customer.token)).expect(200);
      await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(admin.token)).expect(409);
      await request(app).delete(`/api/orders/${order.id}`).set(auth(customer.token)).expect(409);

      expect(db.auditLogs).toHaveLength(1);
      expect(db.auditLogs[0]).toMatchObject({
        action: 'ORDER_CANCELLED',
        newValue: { status: 'CANCELLED', actorType: 'CUSTOMER', reasonCode: 'CUSTOMER_REQUEST', refundRequired: false },
      });
    });

    it('keeps the confirmation when the audit write fails', async () => {
      const order = await placeDefaultOrder();
      db.auditControl.fail = true;

      const res = await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(admin.token));

      expect(res.status).toBe(200);
      expect(db.state.orders[0]?.status).toBe('CONFIRMED');
      expect(stockOf(productA)).toBe(8);
      expect(db.auditLogs).toHaveLength(0);
    });
  });

  // ===========================================================================
  // 4. INVENTORY INTEGRATION
  // ===========================================================================
  describe('Inventory integration', () => {
    it('reserves stock with SALE movements on order creation', async () => {
      const order = await placeDefaultOrder();

      expect(stockOf(productA)).toBe(8);
      expect(stockOf(productB)).toBe(2);
      expect(db.state.inventories.find((i) => i.productId === productA)).toMatchObject({ erpAvailable: 10, reservedQuantity: 2 });
      expect(db.state.movements).toHaveLength(2);
      for (const movement of db.state.movements) {
        expect(movement).toMatchObject({
          type: 'SALE',
          orderId: order.id,
          performedBy: customer.id,
          note: `Order ${order.orderNumber} placed`,
        });
      }
      expect(db.state.movements.find((m) => m.productId === productA)).toMatchObject({
        quantityDelta: -2,
        quantityAfter: 8,
      });
    });

    it('does not change stock again when the order is confirmed', async () => {
      const order = await placeDefaultOrder();

      const res = await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(admin.token));

      expect(res.status).toBe(200);
      expect(stockOf(productA)).toBe(8);
      expect(stockOf(productB)).toBe(2);
      expect(db.state.movements).toHaveLength(2);
    });

    it('rejects a second order that exceeds what is still sellable and leaves the cart', async () => {
      await placeDefaultOrder();
      addToCart(db, otherCustomer.id, productB, 3);
      const otherAddress = seedAddress(db, otherCustomer.id);

      const res = await placeOrder(otherCustomer.token, { addressId: otherAddress });

      expect(res.status).toBe(409);
      expect(res.body.error.details.items[0]).toMatchObject({ reason: 'INSUFFICIENT_STOCK', available: 2, requested: 3 });
      expect(db.state.orders).toHaveLength(1);
      expect(db.state.cartItems).toHaveLength(1);
      expect(stockOf(productB)).toBe(2);
    });

    it('rolls the whole order back when a reservation hits a concurrent change', async () => {
      addToCart(db, customer.id, productA, 2);
      addToCart(db, customer.id, productB, 3);
      // Stock disappears between checkout validation and the reservation of the second line.
      const inv = db.state.inventories.find((i) => i.productId === productB) as Row;
      const original = db.inventory.updateMany.getMockImplementation()!;
      db.inventory.updateMany.mockImplementation(async (args) => {
        if (args.where.productId === productB) inv.reservedQuantity += 1;
        return original(args);
      });

      const res = await placeOrder();

      expect(res.status).toBe(409);
      expect(db.state.orders).toHaveLength(0);
      expect(db.state.orderItems).toHaveLength(0);
      expect(db.state.cartItems).toHaveLength(2);
    });

    it('never restores a reservation from the ERP value: a sync only moves erpAvailable', async () => {
      await placeDefaultOrder();
      const inv = db.state.inventories.find((i) => i.productId === productA) as Row;

      // ERP reports the same quantity again (or a different one): reservations stay untouched.
      inv.erpAvailable = 10;
      expect(stockOf(productA)).toBe(8);
      inv.erpAvailable = 7;
      expect(stockOf(productA)).toBe(5);
      expect(inv.reservedQuantity).toBe(2);
    });

    it('rolls back reservations when a later write in order creation fails', async () => {
      addToCart(db, customer.id, productA, 1);
      db.payment.create.mockRejectedValueOnce(new Error('DB write failed'));

      const res = await placeOrder();

      expect(res.status).toBe(500);
      expect(db.state.orders).toHaveLength(0);
      expect(db.state.orderItems).toHaveLength(0);
      expect(db.state.deliveries).toHaveLength(0);
      expect(db.state.cartItems).toHaveLength(1);
      expect(stockOf(productA)).toBe(10);
      expect(db.state.movements).toHaveLength(0);
    });

    it('keeps order history snapshots when the product later goes inactive', async () => {
      const order = await placeDefaultOrder();
      const product = db.state.products.find((p) => p.id === productA) as Row;
      product.status = 'ARCHIVED';
      product.regularPrice = '1.00';
      product.sku = 'NEW-SKU';

      const res = await request(app).get(`/api/orders/${order.id}`).set(auth(customer.token));

      expect(res.status).toBe(200);
      const item = res.body.data.items.find((i: Row) => i.productId === productA);
      expect(item).toMatchObject({ productName: 'Hydrating Serum', unitPrice: 250.5, sku: expect.stringMatching(/^SKU-/) });
      expect(item.variantId).toBeUndefined();
    });

    it('snapshots an empty brand and the ERP id when the product has no brand or SKU', async () => {
      const bare = seedProduct(db, { brandName: null, sku: null, stock: 5 });
      addToCart(db, customer.id, bare, 1);

      const res = await placeOrder();

      expect(res.status).toBe(201);
      expect(db.state.orderItems[0]).toMatchObject({ productId: bare, brandName: '', sku: `erp-${bare}` });
    });

    it('rejects confirmation when a product was removed from the order afterwards', async () => {
      const order = await placeDefaultOrder();
      (db.state.orderItems.find((i) => i.productId === productA) as Row).productId = null;

      const res = await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(admin.token));

      expect(res.status).toBe(409);
      expect(res.body.message).toContain('no longer exists');
      expect(db.state.orders[0]?.status).toBe('PENDING');
    });
  });

  // ===========================================================================
  // 5. NOTIFICATIONS
  // ===========================================================================
  describe('Notifications integration', () => {
    const notificationsOf = (userId: string) => db.state.notifications.filter((n) => n.userId === userId);
    const confirm = (orderId: string) => request(app).patch(`/api/orders/${orderId}/confirm`).set(auth(admin.token));
    const advance = (orderId: string, status: string) =>
      request(app).patch(`/api/orders/${orderId}/status`).set(auth(admin.token)).send({ status });

    const expectOrderNotification = (
      order: { id: string; orderNumber: string },
      event: string,
      status: string,
      title: string,
    ) => {
      const eventKey = `${event}:${order.id}:${customer.id}`;
      const notification = db.state.notifications.find((n) => n.id === notificationIdFromEventKey(eventKey));
      expect(notification).toMatchObject({
        userId: customer.id,
        type: 'ORDER_STATUS',
        title,
        data: { orderId: order.id, orderNumber: order.orderNumber, status, deepLink: `/orders/${order.id}` },
      });
      expect(notification?.body).toContain(order.orderNumber);
    };

    it('notifies the customer when an order is created', async () => {
      const order = await placeDefaultOrder();

      expect(notificationsOf(customer.id)).toHaveLength(1);
      expectOrderNotification(order, 'ORDER_CREATED', 'PENDING', 'Order received');
    });

    it('notifies the customer at every delivery lifecycle step', async () => {
      const order = await placeDefaultOrder();

      expect((await confirm(order.id)).status).toBe(200);
      expectOrderNotification(order, 'ORDER_CONFIRMED', 'CONFIRMED', 'Order confirmed');

      approveInErp(db, order.id);
      expect((await advance(order.id, 'PREPARING')).status).toBe(200);
      expectOrderNotification(order, 'ORDER_PREPARING', 'PREPARING', 'Your order is being prepared');

      expect((await advance(order.id, 'OUT_FOR_DELIVERY')).status).toBe(200);
      expectOrderNotification(order, 'ORDER_OUT_FOR_DELIVERY', 'OUT_FOR_DELIVERY', 'Your order is on the way');

      expect((await advance(order.id, 'DELIVERED')).status).toBe(200);
      expectOrderNotification(order, 'ORDER_DELIVERED', 'DELIVERED', 'Order delivered');

      expect(notificationsOf(customer.id)).toHaveLength(5);
      expect(notificationsOf(admin.id)).toHaveLength(0);
    });

    it('notifies the customer when they cancel their order', async () => {
      const order = await placeDefaultOrder();

      const res = await request(app).delete(`/api/orders/${order.id}`).set(auth(customer.token));

      expect(res.status).toBe(200);
      expectOrderNotification(order, 'ORDER_CANCELLED', 'CANCELLED', 'Order cancelled');
    });

    it('notifies the order owner, not the admin, when an admin cancels', async () => {
      const order = await placeDefaultOrder();
      const notifications = createNotificationsModule({ database: db as unknown as PrismaClient }).service;
      const { service } = createOrdersModule({ integration: { async confirm() {}, async ensureShipment() {} }, database: db as unknown as PrismaClient, notifications });

      await service.cancelOrderAsAdmin(admin.id, order.id, 'Customer unreachable');

      expectOrderNotification(order, 'ORDER_CANCELLED', 'CANCELLED', 'Order cancelled');
      expect(notificationsOf(admin.id)).toHaveLength(0);
      // The administrator's cancellation note is customer-facing: it is part of the notification.
      expect(notificationsOf(customer.id).at(-1)).toMatchObject({ body: expect.stringContaining('Note from ORE Care: Customer unreachable') });
    });

    it('does not create duplicates when the same event is replayed', async () => {
      const order = await placeDefaultOrder();
      await confirm(order.id);
      const notifications = createNotificationsModule({ database: db as unknown as PrismaClient }).service;
      const detail = db.state.orders.find((o) => o.id === order.id) as Row;
      const replay = buildOrderStatusNotification(
        { id: detail.id, orderNumber: detail.orderNumber, userId: detail.userId },
        OrderStatus.CONFIRMED,
      );

      const first = await notifications.notify(replay as CreateNotificationInput);
      await notifications.notifySafely(replay as CreateNotificationInput);
      const repeatedConfirm = await confirm(order.id);

      expect(repeatedConfirm.status).toBe(409);
      expect(first.id).toBe(notificationIdFromEventKey(`ORDER_CONFIRMED:${order.id}:${customer.id}`));
      expect(notificationsOf(customer.id)).toHaveLength(2);
      expect(notificationsOf(customer.id).filter((n) => n.title === 'Order confirmed')).toHaveLength(1);
    });

    it('keeps the order and logs when notification storage fails', async () => {
      const errorLog = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
      const order = await placeDefaultOrder();
      db.notification.create.mockRejectedValueOnce(new Error('notifications table unavailable'));

      const res = await confirm(order.id);

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('CONFIRMED');
      expect(db.state.orders[0]?.status).toBe('CONFIRMED');
      expect(db.state.movements).toHaveLength(2);
      expect(stockOf(productA)).toBe(8);
      expect(notificationsOf(customer.id).map((n) => n.title)).toEqual(['Order received']);
      expect(errorLog).toHaveBeenCalledWith(
        expect.stringContaining(`ORDER_CONFIRMED:${order.id}`),
        expect.any(Error),
      );
      errorLog.mockRestore();
    });

    it('creates the order even when notification storage fails at checkout', async () => {
      const errorLog = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
      db.notification.create.mockRejectedValueOnce(new Error('notifications table unavailable'));
      addToCart(db, customer.id, productA, 1);

      const res = await placeOrder();

      expect(res.status).toBe(201);
      expect(db.state.orders).toHaveLength(1);
      expect(db.state.cartItems).toHaveLength(0);
      expect(notificationsOf(customer.id)).toHaveLength(0);
      expect(errorLog).toHaveBeenCalled();
      errorLog.mockRestore();
    });

    it('keeps the order when every delivery provider fails', async () => {
      const order = await placeDefaultOrder();
      const rejecting = { name: 'push', send: vi.fn().mockRejectedValue(new Error('push gateway down')) };
      const throwing = {
        name: 'sms',
        send: vi.fn(() => {
          throw new Error('sms misconfigured');
        }),
      };
      const notifications = createNotificationsModule({
        database: db as unknown as PrismaClient,
        providers: [rejecting, throwing],
      }).service;
      const { service } = createOrdersModule({ integration: { async confirm() {}, async ensureShipment() {} }, database: db as unknown as PrismaClient, notifications });

      const detail = await service.confirmOrder(admin.id, order.id);

      expect(detail.status).toBe('CONFIRMED');
      expect(rejecting.send).toHaveBeenCalledTimes(1);
      expect(throwing.send).toHaveBeenCalledTimes(1);
      expectOrderNotification(order, 'ORDER_CONFIRMED', 'CONFIRMED', 'Order confirmed');
    });

    it('keeps the order when the injected notifier itself throws', async () => {
      const errorLog = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
      const order = await placeDefaultOrder();
      const notifications = { notifySafely: vi.fn().mockRejectedValue(new Error('unexpected')) };
      const { service } = createOrdersModule({ integration: { async confirm() {}, async ensureShipment() {} }, database: db as unknown as PrismaClient, notifications });

      const detail = await service.cancelOrderAsAdmin(admin.id, order.id);

      expect(detail.status).toBe('CANCELLED');
      expect(db.state.orders[0]?.status).toBe('CANCELLED');
      expect(notifications.notifySafely).toHaveBeenCalledTimes(1);
      expect(errorLog).toHaveBeenCalled();
      errorLog.mockRestore();
    });

    it('does not notify when the business operation fails', async () => {
      const order = await placeDefaultOrder();

      const res = await advance(order.id, 'DELIVERED');

      expect(res.status).toBe(409);
      expect(notificationsOf(customer.id)).toHaveLength(1);
    });

    it('isolates notifications per user through the customer API', async () => {
      await placeDefaultOrder();
      const own = await request(app).get('/api/notifications').set(auth(customer.token));
      const foreign = await request(app).get('/api/notifications').set(auth(otherCustomer.token));
      const foreignCount = await request(app).get('/api/notifications/unread-count').set(auth(otherCustomer.token));
      const id = own.body.data.items[0].id;
      const foreignRead = await request(app).patch(`/api/notifications/${id}/read`).set(auth(otherCustomer.token));

      expect(own.body.data.items).toHaveLength(1);
      expect(foreign.body.data.items).toHaveLength(0);
      expect(foreignCount.body.data.unreadCount).toBe(0);
      expect(foreignRead.status).toBe(404);
      expect(db.state.notifications[0]?.readAt).toBeNull();
    });

    it('exposes only client-safe order data', async () => {
      const order = await placeDefaultOrder();
      await confirm(order.id);

      const res = await request(app).get('/api/notifications').set(auth(customer.token));

      for (const item of res.body.data.items) {
        expect(Object.keys(item.data).sort()).toEqual(['deepLink', 'event', 'orderId', 'orderNumber', 'status']);
        expect(item).not.toHaveProperty('userId');
        expect(item).not.toHaveProperty('eventKey');
      }
      const serialized = JSON.stringify(res.body.data.items);
      expect(serialized).not.toContain(customer.id);
      expect(serialized).not.toContain(admin.id);
    });
  });
});
