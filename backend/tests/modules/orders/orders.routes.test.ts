import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateAccessToken } from '@/common/utils/jwt.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { createOrdersModule } from '@/modules/orders/orders.module.js';

type Role = 'CUSTOMER' | 'ADMIN' | 'SUPER_ADMIN';
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

interface State {
  users: Row[];
  products: Row[];
  variants: Row[];
  inventories: Row[];
  movements: Row[];
  carts: Row[];
  cartItems: Row[];
  cities: Row[];
  areas: Row[];
  addresses: Row[];
  orders: Row[];
  orderItems: Row[];
  deliveries: Row[];
  payments: Row[];
  statusHistory: Row[];
}

function createInMemoryOrdersPrisma() {
  const state: State = {
    users: [],
    products: [],
    variants: [],
    inventories: [],
    movements: [],
    carts: [],
    cartItems: [],
    cities: [],
    areas: [],
    addresses: [],
    orders: [],
    orderItems: [],
    deliveries: [],
    payments: [],
    statusHistory: [],
  };
  let clock = 0;
  const tick = () => new Date(Date.UTC(2026, 8, 28, 12, 0, 0) + clock++ * 1000);

  const snapshot = () =>
    Object.fromEntries(
      Object.entries(state).map(([key, rows]) => [key, (rows as Row[]).map((row) => ({ ...row }))]),
    ) as unknown as State;
  const restore = (saved: State) => {
    for (const key of Object.keys(state) as (keyof State)[]) {
      state[key].splice(0, state[key].length, ...saved[key]);
    }
  };

  const byId = (rows: Row[], id: string) => rows.find((r) => r.id === id);

  const toOrderDetail = (order: Row) => ({
    ...order,
    user: { email: byId(state.users, order.userId)?.email ?? null },
    items: state.orderItems
      .filter((i) => i.orderId === order.id)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((i) => ({ ...i })),
    delivery: state.deliveries.find((d) => d.orderId === order.id) ?? null,
    payments: state.payments
      .filter((p) => p.orderId === order.id)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 1)
      .map((p) => ({ method: p.method, status: p.status, amount: p.amount, paidAt: p.paidAt })),
    statusHistory: state.statusHistory
      .filter((h) => h.orderId === order.id)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((h) => ({ fromStatus: h.fromStatus, toStatus: h.toStatus, note: h.note, createdAt: h.createdAt })),
  });

  const filterOrders = (where: Row) =>
    state.orders.filter(
      (o) =>
        (where.userId === undefined || o.userId === where.userId) &&
        (where.status === undefined || o.status === where.status),
    );

  const mockPrisma = {
    $queryRaw: vi.fn().mockResolvedValue([{ 1: 1 }]),
    $transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => {
      const saved = snapshot();
      try {
        return await callback(mockPrisma);
      } catch (error) {
        restore(saved);
        throw error;
      }
    }),
    user: {
      findUnique: vi.fn(async ({ where }) => byId(state.users, where.id) ?? null),
    },
    cart: {
      findUnique: vi.fn(async ({ where }) => {
        const cart = state.carts.find((c) => c.userId === where.userId);
        if (!cart) return null;
        return {
          id: cart.id,
          items: state.cartItems
            .filter((i) => i.cartId === cart.id)
            .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
            .map((item) => {
              const variant = byId(state.variants, item.variantId) as Row;
              const product = byId(state.products, variant.productId) as Row;
              const inventory = state.inventories.find((inv) => inv.variantId === variant.id);
              return {
                id: item.id,
                quantity: item.quantity,
                variant: {
                  ...variant,
                  inventory: inventory ? { quantityOnHand: inventory.quantityOnHand } : null,
                  product: {
                    id: product.id,
                    name: product.name,
                    status: product.status,
                    deletedAt: product.deletedAt,
                    keyIngredient: product.keyIngredient,
                    brand: { name: product.brandName },
                    images: [{ url: product.imageUrl }],
                  },
                },
              };
            }),
        };
      }),
    },
    cartItem: {
      deleteMany: vi.fn(async ({ where }) => {
        const before = state.cartItems.length;
        const remaining = state.cartItems.filter(
          (i) => !(i.cartId === where.cartId && where.id.in.includes(i.id)),
        );
        state.cartItems.splice(0, state.cartItems.length, ...remaining);
        return { count: before - remaining.length };
      }),
    },
    address: {
      findUnique: vi.fn(async ({ where }) => {
        const address = byId(state.addresses, where.id);
        if (!address) return null;
        const area = byId(state.areas, address.areaId) as Row;
        const city = byId(state.cities, area.cityId) as Row;
        return {
          ...address,
          area: {
            name: area.name,
            isActive: area.isActive,
            isDeliverable: area.isDeliverable,
            city: { name: city.name, isActive: city.isActive },
          },
        };
      }),
    },
    order: {
      create: vi.fn(async ({ data }) => {
        const now = tick();
        state.orders.push({
          completedAt: null,
          cancelledAt: null,
          cancelReason: null,
          placedAt: now,
          createdAt: now,
          ...data,
        });
        return { id: data.id };
      }),
      findUnique: vi.fn(async ({ where }) => {
        const order = byId(state.orders, where.id);
        return order ? toOrderDetail(order) : null;
      }),
      findMany: vi.fn(async ({ where, skip, take }) =>
        filterOrders(where)
          .sort((a, b) => b.placedAt.getTime() - a.placedAt.getTime())
          .slice(skip, skip + take)
          .map((o) => {
            const detail = toOrderDetail(o);
            return {
              id: o.id,
              orderNumber: o.orderNumber,
              status: o.status,
              totalAmount: o.totalAmount,
              currency: o.currency,
              placedAt: o.placedAt,
              customerName: o.customerName,
              customerPhone: o.customerPhone,
              payments: detail.payments.map((p) => ({ method: p.method, status: p.status })),
              _count: { items: detail.items.length },
            };
          }),
      ),
      count: vi.fn(async ({ where }) => filterOrders(where).length),
      updateMany: vi.fn(async ({ where, data }) => {
        const order = state.orders.find((o) => o.id === where.id && o.status === where.status);
        if (!order) return { count: 0 };
        Object.assign(order, data);
        return { count: 1 };
      }),
    },
    orderItem: {
      createMany: vi.fn(async ({ data }) => {
        state.orderItems.push(...data.map((d: Row) => ({ ...d })));
        return { count: data.length };
      }),
    },
    orderDelivery: {
      create: vi.fn(async ({ data }) => {
        state.deliveries.push({ dispatchedAt: null, deliveredAt: null, ...data });
        return { orderId: data.orderId };
      }),
      updateMany: vi.fn(async ({ where, data }) => {
        const rows = state.deliveries.filter((d) => d.orderId === where.orderId);
        rows.forEach((d) => Object.assign(d, data));
        return { count: rows.length };
      }),
    },
    payment: {
      create: vi.fn(async ({ data }) => {
        state.payments.push({ paidAt: null, collectedBy: null, createdAt: tick(), ...data });
        return { id: data.id };
      }),
      updateMany: vi.fn(async ({ where, data }) => {
        const rows = state.payments.filter((p) => p.orderId === where.orderId && p.status === where.status);
        rows.forEach((p) => Object.assign(p, data));
        return { count: rows.length };
      }),
    },
    orderStatusHistory: {
      create: vi.fn(async ({ data }) => {
        state.statusHistory.push({ note: null, changedBy: null, createdAt: tick(), ...data });
        return { id: data.id };
      }),
    },
    productVariant: {
      findUnique: vi.fn(async ({ where }) => {
        const variant = byId(state.variants, where.id);
        if (!variant) return null;
        const product = byId(state.products, variant.productId) as Row;
        return {
          id: variant.id,
          productId: variant.productId,
          isActive: variant.isActive,
          product: { id: product.id, status: product.status, deletedAt: product.deletedAt },
        };
      }),
    },
    inventory: {
      findUnique: vi.fn(async ({ where }) => {
        const inv = state.inventories.find((i) => i.variantId === where.variantId);
        return inv ? { ...inv } : null;
      }),
      create: vi.fn(async ({ data }) => {
        const inv = { lowStockThreshold: 5, updatedAt: new Date(), ...data };
        state.inventories.push(inv);
        return { ...inv };
      }),
      updateMany: vi.fn(async ({ where, data }) => {
        const inv = state.inventories.find(
          (i) => i.variantId === where.variantId && i.quantityOnHand === where.quantityOnHand,
        );
        if (!inv) return { count: 0 };
        inv.quantityOnHand = data.quantityOnHand;
        return { count: 1 };
      }),
    },
    inventoryMovement: {
      create: vi.fn(async ({ data }) => {
        const movement = { createdAt: tick(), ...data };
        state.movements.push(movement);
        return { ...movement };
      }),
    },
    state,
  };

  return mockPrisma;
}

type MockPrisma = ReturnType<typeof createInMemoryOrdersPrisma>;

function seedUser(db: MockPrisma, role: Role, fullName = `${role} User`) {
  const id = generateUuidV7();
  const phoneE164 = `+2010${Math.floor(10000000 + Math.random() * 89999999)}`;
  db.state.users.push({ id, fullName, phoneE164, email: null, role, status: 'ACTIVE', deletedAt: null });
  return { id, token: generateAccessToken({ userId: id, phoneE164, email: null, role }) };
}

function seedVariant(
  db: MockPrisma,
  options: { price?: string; stock?: number; name?: string; productStatus?: string; variantActive?: boolean } = {},
) {
  const { price = '250.50', stock = 10, name = 'Hydrating Serum', productStatus = 'ACTIVE', variantActive = true } =
    options;
  const productId = generateUuidV7();
  const variantId = generateUuidV7();
  db.state.products.push({
    id: productId,
    name,
    status: productStatus,
    deletedAt: null,
    keyIngredient: 'Hyaluronic Acid',
    brandName: 'ORÈ Labs',
    imageUrl: `https://cdn.example.com/${productId}.jpg`,
  });
  db.state.variants.push({
    id: variantId,
    productId,
    sku: `SKU-${variantId.slice(-8)}`,
    sizeValue: 30,
    sizeUnit: 'ML',
    price,
    compareAtPrice: null,
    isActive: variantActive,
  });
  db.state.inventories.push({ variantId, quantityOnHand: stock, lowStockThreshold: 5 });
  return variantId;
}

function addToCart(db: MockPrisma, userId: string, variantId: string, quantity: number) {
  let cart = db.state.carts.find((c) => c.userId === userId);
  if (!cart) {
    cart = { id: generateUuidV7(), userId };
    db.state.carts.push(cart);
  }
  db.state.cartItems.push({
    id: generateUuidV7(),
    cartId: cart.id,
    variantId,
    quantity,
    createdAt: new Date(Date.now() + db.state.cartItems.length),
  });
}

function seedAddress(db: MockPrisma, userId: string, areaOptions: { isDeliverable?: boolean } = {}) {
  const cityId = generateUuidV7();
  const areaId = generateUuidV7();
  const id = generateUuidV7();
  db.state.cities.push({ id: cityId, name: 'Cairo', isActive: true });
  db.state.areas.push({
    id: areaId,
    cityId,
    name: 'New Cairo',
    isActive: true,
    isDeliverable: areaOptions.isDeliverable ?? true,
  });
  db.state.addresses.push({
    id,
    userId,
    areaId,
    recipientName: 'Sarah Nour',
    recipientPhone: '01011112222',
    street: '90th Street',
    building: '12',
    floor: '3',
    apartment: '302',
    landmark: 'Near the mall',
    latitude: null,
    longitude: null,
  });
  return id;
}

describe('Orders Module Integration Tests', () => {
  let app: Express;
  let db: MockPrisma;
  let customer: { id: string; token: string };
  let otherCustomer: { id: string; token: string };
  let admin: { id: string; token: string };
  let superAdmin: { id: string; token: string };
  let variantA: string;
  let variantB: string;
  let addressId: string;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const stockOf = (variantId: string) => db.state.inventories.find((i) => i.variantId === variantId)?.quantityOnHand;

  const placeOrder = async (token = customer.token, body: Record<string, unknown> = { addressId }) =>
    request(app).post('/api/orders').set(auth(token)).send(body);

  const placeDefaultOrder = async () => {
    addToCart(db, customer.id, variantA, 2);
    addToCart(db, customer.id, variantB, 3);
    const res = await placeOrder();
    expect(res.status).toBe(201);
    return res.body.data;
  };

  beforeEach(() => {
    db = createInMemoryOrdersPrisma();
    app = createApp({ config: env, appInfo, prisma: db as unknown as PrismaClient });
    customer = seedUser(db, 'CUSTOMER', 'Sarah Nour');
    otherCustomer = seedUser(db, 'CUSTOMER', 'Ahmed Ali');
    admin = seedUser(db, 'ADMIN');
    superAdmin = seedUser(db, 'SUPER_ADMIN');
    variantA = seedVariant(db, { price: '250.50', stock: 10, name: 'Hydrating Serum' });
    variantB = seedVariant(db, { price: '99.99', stock: 5, name: 'Gentle Cleanser' });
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
        currency: 'EGP',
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
      const itemA = order.items.find((i: Row) => i.variantId === variantA);
      expect(itemA).toMatchObject({
        productName: 'Hydrating Serum',
        brandName: 'ORÈ Labs',
        sizeLabel: '30 ML',
        unitPrice: 250.5,
        quantity: 2,
        lineTotal: 501,
      });
      expect(db.state.orderItems).toHaveLength(2);
      expect(db.state.orderItems.find((i) => i.variantId === variantA)).toMatchObject({
        keyIngredient: 'Hyaluronic Acid',
        unitPrice: '250.50',
        lineTotal: '501.00',
      });
    });

    it('keeps historical snapshot data after the product changes', async () => {
      const order = await placeDefaultOrder();
      const variant = db.state.variants.find((v) => v.id === variantA) as Row;
      const product = db.state.products.find((p) => p.id === variant.productId) as Row;
      variant.price = '999.00';
      product.name = 'Renamed Product';

      const res = await request(app).get(`/api/orders/${order.id}`).set(auth(customer.token));
      const itemA = res.body.data.items.find((i: Row) => i.variantId === variantA);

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
        currency: 'EGP',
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
      const draftVariant = seedVariant(db, { productStatus: 'DRAFT' });
      const inactiveVariant = seedVariant(db, { variantActive: false });
      addToCart(db, customer.id, variantA, 1);
      addToCart(db, customer.id, draftVariant, 1);
      addToCart(db, customer.id, inactiveVariant, 1);

      const res = await placeOrder();

      expect(res.status).toBe(409);
      expect(res.body.message).toBe('Some items in your cart are unavailable');
      expect(res.body.error.details.items).toHaveLength(2);
      expect(res.body.error.details.items.every((i: Row) => i.reason === 'UNAVAILABLE')).toBe(true);
      expect(db.state.orders).toHaveLength(0);
      expect(db.state.cartItems).toHaveLength(3);
    });

    it('rejects cart quantities above current stock with 409', async () => {
      addToCart(db, customer.id, variantB, 6);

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
      addToCart(db, customer.id, variantA, 1);

      const res = await placeOrder(customer.token, { addressId: foreignAddress });

      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Address not found');
      expect(db.state.orders).toHaveLength(0);
    });

    it('rejects an address in an undeliverable area with 400', async () => {
      const blockedAddress = seedAddress(db, customer.id, { isDeliverable: false });
      addToCart(db, customer.id, variantA, 1);

      const res = await placeOrder(customer.token, { addressId: blockedAddress });

      expect(res.status).toBe(400);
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
      addToCart(db, otherCustomer.id, variantA, 1);
      const otherAddress = seedAddress(db, otherCustomer.id);
      await placeOrder(otherCustomer.token, { addressId: otherAddress });

      const res = await request(app).get('/api/orders').set(auth(customer.token));

      expect(res.status).toBe(200);
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0]).toEqual({
        id: expect.any(String),
        orderNumber: expect.any(String),
        status: 'PENDING',
        totalAmount: 800.97,
        currency: 'EGP',
        itemCount: 2,
        customerName: expect.any(String),
        customerPhone: expect.any(String),
        paymentMethod: 'CASH_ON_DELIVERY',
        paymentStatus: 'PENDING',
        placedAt: expect.any(String),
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

    it('cancels a PENDING order without creating inventory movements', async () => {
      const order = await placeDefaultOrder();

      const res = await request(app).delete(`/api/orders/${order.id}`).set(auth(customer.token));

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('CANCELLED');
      expect(res.body.data.cancelledAt).not.toBeNull();
      expect(res.body.data.payment.status).toBe('CANCELLED');
      expect(res.body.data.statusHistory.at(-1)).toMatchObject({ fromStatus: 'PENDING', toStatus: 'CANCELLED' });
      expect(db.state.movements).toHaveLength(0);
      expect(stockOf(variantA)).toBe(10);
    });

    it('cannot cancel a CONFIRMED order', async () => {
      const order = await placeDefaultOrder();
      await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(admin.token));

      const res = await request(app).delete(`/api/orders/${order.id}`).set(auth(customer.token));

      expect(res.status).toBe(409);
      expect(db.state.orders[0]?.status).toBe('CONFIRMED');
    });

    it('admin cancels any PENDING order with a reason and no inventory movements', async () => {
      const order = await placeDefaultOrder();
      const { service } = createOrdersModule({ database: db as unknown as PrismaClient });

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
      expect(db.state.movements).toHaveLength(0);
    });

    it('admin cannot cancel a CONFIRMED order (409)', async () => {
      const order = await placeDefaultOrder();
      await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(admin.token));
      const { service } = createOrdersModule({ database: db as unknown as PrismaClient });

      await expect(service.cancelOrderAsAdmin(admin.id, order.id)).rejects.toMatchObject({ statusCode: 409 });
      expect(db.state.orders[0]?.status).toBe('CONFIRMED');
    });
  });

  // ===========================================================================
  // 2. SECURITY
  // ===========================================================================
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
      expect(db.state.movements).toHaveLength(0);
    });
  });

  // ===========================================================================
  // 3. ADMIN FLOW
  // ===========================================================================
  describe('Admin flow', () => {
    it('admin can list all orders with pagination and status filter', async () => {
      const first = await placeDefaultOrder();
      addToCart(db, otherCustomer.id, variantA, 1);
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

      addToCart(db, customer.id, variantA, 1);
      const second = (await placeOrder()).body.data;
      await request(app).delete(`/api/orders/${second.id}`).set(auth(customer.token));
      const cancelled = await request(app).patch(`/api/orders/${second.id}/confirm`).set(auth(admin.token));

      expect(again.status).toBe(409);
      expect(cancelled.status).toBe(409);
      expect(db.state.movements).toHaveLength(2);
    });

    it('advances through the full lifecycle and marks COD payment PAID on delivery', async () => {
      const order = await placeDefaultOrder();
      await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(admin.token));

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

  // ===========================================================================
  // 4. INVENTORY INTEGRATION
  // ===========================================================================
  describe('Inventory integration', () => {
    it('does not deduct inventory or create movements on order creation', async () => {
      await placeDefaultOrder();

      expect(stockOf(variantA)).toBe(10);
      expect(stockOf(variantB)).toBe(5);
      expect(db.state.movements).toHaveLength(0);
    });

    it('deducts inventory and creates SALE movements on confirmation', async () => {
      const order = await placeDefaultOrder();

      await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(admin.token));

      expect(stockOf(variantA)).toBe(8);
      expect(stockOf(variantB)).toBe(2);
      expect(db.state.movements).toHaveLength(2);
      for (const movement of db.state.movements) {
        expect(movement).toMatchObject({
          type: 'SALE',
          orderId: order.id,
          performedBy: admin.id,
          note: `Order ${order.orderNumber} confirmed`,
        });
      }
      expect(db.state.movements.find((m) => m.variantId === variantA)).toMatchObject({
        quantityDelta: -2,
        quantityAfter: 8,
      });
    });

    it('blocks confirmation when stock became insufficient and rolls everything back', async () => {
      const order = await placeDefaultOrder();
      const invB = db.state.inventories.find((i) => i.variantId === variantB) as Row;
      invB.quantityOnHand = 2;

      const res = await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(admin.token));

      expect(res.status).toBe(409);
      expect(res.body.message).toContain('Insufficient stock for SKU');
      expect(res.body.error.details).toMatchObject({ available: 2, requested: 3 });
      expect(db.state.orders[0]?.status).toBe('PENDING');
      expect(stockOf(variantA)).toBe(10);
      expect(stockOf(variantB)).toBe(2);
      expect(db.state.movements).toHaveLength(0);
      expect(db.state.statusHistory).toHaveLength(1);
    });

    it('rolls back stock deduction when a later write in the confirmation fails', async () => {
      const order = await placeDefaultOrder();
      db.orderStatusHistory.create.mockRejectedValueOnce(new Error('DB write failed'));

      const res = await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(admin.token));

      expect(res.status).toBe(500);
      expect(db.state.orders[0]?.status).toBe('PENDING');
      expect(stockOf(variantA)).toBe(10);
      expect(stockOf(variantB)).toBe(5);
      expect(db.state.movements).toHaveLength(0);
    });

    it('rolls back order creation when a write fails and keeps the cart intact', async () => {
      addToCart(db, customer.id, variantA, 1);
      db.payment.create.mockRejectedValueOnce(new Error('DB write failed'));

      const res = await placeOrder();

      expect(res.status).toBe(500);
      expect(db.state.orders).toHaveLength(0);
      expect(db.state.orderItems).toHaveLength(0);
      expect(db.state.deliveries).toHaveLength(0);
      expect(db.state.cartItems).toHaveLength(1);
    });

    it('rejects confirmation when a product variant was deactivated after ordering', async () => {
      const order = await placeDefaultOrder();
      const variant = db.state.variants.find((v) => v.id === variantA) as Row;
      variant.isActive = false;

      const res = await request(app).patch(`/api/orders/${order.id}/confirm`).set(auth(admin.token));

      expect(res.status).toBe(409);
      expect(res.body.message).toContain('no longer available');
      expect(db.state.orders[0]?.status).toBe('PENDING');
      expect(db.state.movements).toHaveLength(0);
    });
  });
});
