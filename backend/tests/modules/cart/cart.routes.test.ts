import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateAccessToken } from '@/common/utils/jwt.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';

interface UserFixture {
  id: string;
  fullName: string;
  phoneE164: string;
  email: string | null;
  role: 'CUSTOMER' | 'ADMIN' | 'SUPER_ADMIN';
  status: 'ACTIVE' | 'SUSPENDED';
  deletedAt: Date | null;
}

interface ProductFixture {
  id: string;
  name: string;
  slug: string;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  deletedAt: Date | null;
  images: Array<{ url: string; isPrimary: boolean; sortOrder: number }>;
}

interface VariantFixture {
  id: string;
  productId: string;
  sku: string;
  sizeValue: number | null;
  sizeUnit: 'ML' | 'G' | 'OZ' | 'PCS' | null;
  price: number;
  compareAtPrice: number | null;
  isActive: boolean;
}

interface InventoryFixture {
  variantId: string;
  quantityOnHand: number;
  lowStockThreshold: number;
}

interface CartFixture {
  id: string;
  userId: string;
  lastActivityAt?: Date | null;
}

const prismaError = (code: string, message: string) => Object.assign(new Error(message), { code });

interface CartItemFixture {
  id: string;
  cartId: string;
  variantId: string;
  quantity: number;
  createdAt: Date;
}

function createInMemoryCartPrisma() {
  const users: UserFixture[] = [];
  const products: ProductFixture[] = [];
  const variants: VariantFixture[] = [];
  const inventories: InventoryFixture[] = [];
  const carts: CartFixture[] = [];
  const cartItems: CartItemFixture[] = [];

  const findProduct = (id: string) => {
    const product = products.find((p) => p.id === id);
    if (!product) throw new Error('Product fixture missing');
    return product;
  };

  const toItemDetail = (item: CartItemFixture) => {
    const variant = variants.find((v) => v.id === item.variantId);
    if (!variant) throw new Error('Variant fixture missing');
    const product = findProduct(variant.productId);
    const inventory = inventories.find((i) => i.variantId === variant.id);
    const images = [...product.images]
      .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder)
      .slice(0, 1)
      .map((img) => ({ url: img.url }));

    return {
      id: item.id,
      variantId: item.variantId,
      quantity: item.quantity,
      variant: {
        id: variant.id,
        sku: variant.sku,
        sizeValue: variant.sizeValue,
        sizeUnit: variant.sizeUnit,
        price: variant.price,
        compareAtPrice: variant.compareAtPrice,
        isActive: variant.isActive,
        inventory: inventory ? { quantityOnHand: inventory.quantityOnHand } : null,
        product: {
          id: product.id,
          name: product.name,
          slug: product.slug,
          status: product.status,
          deletedAt: product.deletedAt,
          brand: { id: 'brand-1', name: 'Glow Lab', slug: 'glow-lab' },
          images,
        },
      },
    };
  };

  const mockPrisma = {
    $queryRaw: vi.fn().mockResolvedValue([{ 1: 1 }]),
    user: {
      findUnique: vi.fn(async ({ where }) => users.find((u) => u.id === where.id) ?? null),
    },
    productVariant: {
      findUnique: vi.fn(async ({ where }) => {
        const variant = variants.find((v) => v.id === where.id);
        if (!variant) return null;
        const product = findProduct(variant.productId);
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
        const inv = inventories.find((i) => i.variantId === where.variantId);
        return inv ? { ...inv, updatedAt: new Date() } : null;
      }),
    },
    cart: {
      findUnique: vi.fn(async ({ where }) => {
        const cart = carts.find((c) => c.userId === where.userId);
        return cart ? { ...cart } : null;
      }),
      upsert: vi.fn(async ({ where, create }) => {
        const existing = carts.find((c) => c.userId === where.userId);
        if (existing) return { ...existing };
        const cart = { id: create.id, userId: create.userId, lastActivityAt: null };
        carts.push(cart);
        return { ...cart };
      }),
      /** One statement with an optional nested line write: checked first, then applied as a whole. */
      update: vi.fn(async ({ where, data }) => {
        const cart = carts.find((c) => c.id === where.id);
        if (!cart) throw prismaError('P2025', 'Record to update not found');
        const { items, ...fields } = data;
        const target = items?.update
          ? cartItems.find((i) => i.id === items.update.where.id && i.cartId === cart.id)
          : undefined;
        if (items?.update && !target) throw prismaError('P2025', 'Record to update not found');
        if (items?.create && cartItems.some((i) => i.cartId === cart.id && i.variantId === items.create.variantId)) {
          throw prismaError('P2002', 'Unique constraint failed on uq_cart_items_cart_variant');
        }
        if (items?.create) {
          cartItems.push({ ...items.create, cartId: cart.id, createdAt: new Date(Date.now() + cartItems.length) });
        }
        if (target) Object.assign(target, items.update.data);
        Object.assign(cart, fields);
        return { id: cart.id };
      }),
    },
    cartItem: {
      findMany: vi.fn(async ({ where }) =>
        cartItems
          .filter((i) => i.cartId === where.cartId)
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .map(toItemDetail),
      ),
      findUnique: vi.fn(async ({ where }) => {
        const item = where.id
          ? cartItems.find((i) => i.id === where.id)
          : cartItems.find(
              (i) =>
                i.cartId === where.cartId_variantId.cartId &&
                i.variantId === where.cartId_variantId.variantId,
            );
        if (!item) return null;
        const cart = carts.find((c) => c.id === item.cartId);
        return { ...item, cart: { userId: cart?.userId } };
      }),
      create: vi.fn(async ({ data }) => {
        const item = { ...data, createdAt: new Date(Date.now() + cartItems.length) };
        cartItems.push(item);
        return { id: item.id };
      }),
      update: vi.fn(async ({ where, data }) => {
        const item = cartItems.find((i) => i.id === where.id);
        if (!item) throw new Error('Cart item not found');
        item.quantity = data.quantity;
        return { id: item.id };
      }),
      delete: vi.fn(async ({ where }) => {
        const index = cartItems.findIndex((i) => i.id === where.id);
        if (index === -1) throw new Error('Cart item not found');
        return cartItems.splice(index, 1)[0];
      }),
      deleteMany: vi.fn(async ({ where }) => {
        const before = cartItems.length;
        for (let i = cartItems.length - 1; i >= 0; i--) {
          if (cartItems[i]?.cartId === where.cartId) cartItems.splice(i, 1);
        }
        return { count: before - cartItems.length };
      }),
    },
    fixtures: { users, products, variants, inventories, carts, cartItems },
  };

  return mockPrisma;
}

type MockPrisma = ReturnType<typeof createInMemoryCartPrisma>;

function seedUser(mockPrisma: MockPrisma, name: string) {
  const id = generateUuidV7();
  const phoneE164 = `+2010${Math.floor(10000000 + Math.random() * 89999999)}`;
  mockPrisma.fixtures.users.push({
    id,
    fullName: name,
    phoneE164,
    email: null,
    role: 'CUSTOMER',
    status: 'ACTIVE',
    deletedAt: null,
  });
  return { id, token: generateAccessToken({ userId: id, phoneE164, email: null, role: 'CUSTOMER' }) };
}

function seedVariant(
  mockPrisma: MockPrisma,
  options: {
    price?: number;
    stock?: number | null;
    variantActive?: boolean;
    productStatus?: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
    productDeleted?: boolean;
  } = {},
) {
  const { price = 250.5, stock = 10, variantActive = true, productStatus = 'ACTIVE', productDeleted = false } =
    options;
  const productId = generateUuidV7();
  const variantId = generateUuidV7();
  mockPrisma.fixtures.products.push({
    id: productId,
    name: 'Hydrating Serum',
    slug: `hydrating-serum-${productId.slice(-6)}`,
    status: productStatus,
    deletedAt: productDeleted ? new Date() : null,
    images: [
      { url: 'https://cdn.example.com/secondary.jpg', isPrimary: false, sortOrder: 0 },
      { url: 'https://cdn.example.com/primary.jpg', isPrimary: true, sortOrder: 1 },
    ],
  });
  mockPrisma.fixtures.variants.push({
    id: variantId,
    productId,
    sku: `SKU-${variantId.slice(-8)}`,
    sizeValue: 30,
    sizeUnit: 'ML',
    price,
    compareAtPrice: null,
    isActive: variantActive,
  });
  if (stock !== null) {
    mockPrisma.fixtures.inventories.push({ variantId, quantityOnHand: stock, lowStockThreshold: 5 });
  }
  return variantId;
}

describe('Cart Module Integration Tests', () => {
  let app: Express;
  let mockPrisma: MockPrisma;
  let userA: { id: string; token: string };
  let userB: { id: string; token: string };
  let variantId: string;

  const addItem = (token: string, body: Record<string, unknown>) =>
    request(app).post('/api/cart/items').set('Authorization', `Bearer ${token}`).send(body);

  beforeEach(() => {
    mockPrisma = createInMemoryCartPrisma();
    app = createApp({ config: env, appInfo, prisma: mockPrisma as unknown as PrismaClient });
    userA = seedUser(mockPrisma, 'User A');
    userB = seedUser(mockPrisma, 'User B');
    variantId = seedVariant(mockPrisma, { price: 250.5, stock: 10 });
  });

  // ===========================================================================
  // 1. CART RETRIEVAL
  // ===========================================================================
  describe('GET /api/cart', () => {
    it('auto-creates and returns an empty cart on first access', async () => {
      expect(mockPrisma.fixtures.carts).toHaveLength(0);

      const res = await request(app).get('/api/cart').set('Authorization', `Bearer ${userA.token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items).toEqual([]);
      expect(res.body.data.summary).toEqual({ totalItems: 0, totalPrice: 0, couponDiscount: 0, total: 0 });
      expect(mockPrisma.fixtures.carts).toHaveLength(1);
      expect(mockPrisma.fixtures.carts[0]?.userId).toBe(userA.id);
      expect(res.body.data.id).toBe(mockPrisma.fixtures.carts[0]?.id);
    });

    it('returns the same cart on subsequent requests', async () => {
      const first = await request(app).get('/api/cart').set('Authorization', `Bearer ${userA.token}`);
      const second = await request(app).get('/api/cart').set('Authorization', `Bearer ${userA.token}`);

      expect(second.body.data.id).toBe(first.body.data.id);
      expect(mockPrisma.fixtures.carts).toHaveLength(1);
    });

    it('is also reachable under the configured API prefix', async () => {
      const res = await request(app)
        .get(`${env.API_PREFIX}/cart`)
        .set('Authorization', `Bearer ${userA.token}`);

      expect(res.status).toBe(200);
    });

    it('returns cart items with product info, image, prices and summary', async () => {
      const secondVariantId = seedVariant(mockPrisma, { price: 99.99, stock: 5 });
      await addItem(userA.token, { variantId, quantity: 2 });
      await addItem(userA.token, { variantId: secondVariantId, quantity: 3 });

      const res = await request(app).get('/api/cart').set('Authorization', `Bearer ${userA.token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items).toHaveLength(2);

      const [first, second] = res.body.data.items;
      expect(first).toMatchObject({
        variantId,
        quantity: 2,
        unitPrice: 250.5,
        subtotal: 501,
        image: 'https://cdn.example.com/primary.jpg',
        sizeValue: 30,
        sizeUnit: 'ML',
        isAvailable: true,
      });
      expect(first.product).toEqual({
        id: expect.any(String),
        name: 'Hydrating Serum',
        slug: expect.stringContaining('hydrating-serum'),
      });
      expect(second).toMatchObject({ variantId: secondVariantId, quantity: 3, unitPrice: 99.99, subtotal: 299.97 });
      expect(first.brand).toEqual({ id: 'brand-1', name: 'Glow Lab', slug: 'glow-lab' });
      expect(first).toMatchObject({ availableQuantity: 10, unavailableReason: null });
      expect(second).toMatchObject({ availableQuantity: 5, unavailableReason: null });

      expect(res.body.data.summary).toEqual({ totalItems: 5, totalPrice: 800.97, couponDiscount: 0, total: 800.97 });
    });

    it('flags items that became unavailable without exposing inventory records', async () => {
      await addItem(userA.token, { variantId, quantity: 4 });
      const inventory = mockPrisma.fixtures.inventories.find((i) => i.variantId === variantId);
      if (inventory) inventory.quantityOnHand = 2;

      const res = await request(app).get('/api/cart').set('Authorization', `Bearer ${userA.token}`);
      const item = res.body.data.items[0];

      expect(item.isAvailable).toBe(false);
      expect(item.unavailableReason).toBe('INSUFFICIENT_STOCK');
      expect(item.availableQuantity).toBe(2);
      expect(item.inventory).toBeUndefined();
      expect(item.quantityOnHand).toBeUndefined();
      expect(item.variant).toBeUndefined();
      expect(item.cartId).toBeUndefined();
      expect(res.body.data.userId).toBeUndefined();
    });

    it('explains why a line cannot be checked out', async () => {
      const soldOutId = seedVariant(mockPrisma, { stock: 5 });
      const deactivatedId = seedVariant(mockPrisma, { stock: 5 });
      const archivedId = seedVariant(mockPrisma, { stock: 5 });
      const plentyId = seedVariant(mockPrisma, { stock: 500 });
      for (const id of [soldOutId, deactivatedId, archivedId, plentyId]) {
        await addItem(userA.token, { variantId: id, quantity: 1 });
      }

      const { inventories, variants, products } = mockPrisma.fixtures;
      const soldOut = inventories.find((i) => i.variantId === soldOutId);
      if (soldOut) soldOut.quantityOnHand = 0;
      const deactivated = variants.find((v) => v.id === deactivatedId);
      if (deactivated) deactivated.isActive = false;
      const archivedProductId = variants.find((v) => v.id === archivedId)?.productId;
      const archived = products.find((p) => p.id === archivedProductId);
      if (archived) archived.status = 'ARCHIVED';

      const res = await request(app).get('/api/cart').set('Authorization', `Bearer ${userA.token}`);
      const byVariant = (id: string) =>
        res.body.data.items.find((item: { variantId: string }) => item.variantId === id);

      expect(byVariant(soldOutId)).toMatchObject({ unavailableReason: 'OUT_OF_STOCK', availableQuantity: 0, isAvailable: false });
      expect(byVariant(deactivatedId)).toMatchObject({ unavailableReason: 'VARIANT_UNAVAILABLE', isAvailable: false });
      expect(byVariant(archivedId)).toMatchObject({ unavailableReason: 'PRODUCT_UNAVAILABLE', isAvailable: false });
      expect(byVariant(plentyId)).toMatchObject({ unavailableReason: null, availableQuantity: 99, isAvailable: true });
    });
  });

  // ===========================================================================
  // 2. ADD ITEMS
  // ===========================================================================
  describe('POST /api/cart/items', () => {
    it('adds a valid variant to the cart', async () => {
      const res = await addItem(userA.token, { variantId, quantity: 2 });

      expect(res.status).toBe(200);
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0]).toMatchObject({ variantId, quantity: 2, subtotal: 501 });
      expect(res.body.data.summary).toEqual({ totalItems: 2, totalPrice: 501, couponDiscount: 0, total: 501 });
      expect(mockPrisma.fixtures.cartItems).toHaveLength(1);
    });

    it('increases quantity when the same variant is added twice', async () => {
      await addItem(userA.token, { variantId, quantity: 2 });
      const res = await addItem(userA.token, { variantId, quantity: 3 });

      expect(res.status).toBe(200);
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0].quantity).toBe(5);
      expect(mockPrisma.fixtures.cartItems).toHaveLength(1);
      expect(mockPrisma.fixtures.cartItems[0]?.quantity).toBe(5);
    });

    it('rejects adding more than available stock with 409', async () => {
      const res = await addItem(userA.token, { variantId, quantity: 11 });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Insufficient stock');
      expect(mockPrisma.fixtures.cartItems).toHaveLength(0);
    });

    it('rejects increasing quantity beyond available stock with 409', async () => {
      await addItem(userA.token, { variantId, quantity: 8 });
      const res = await addItem(userA.token, { variantId, quantity: 3 });

      expect(res.status).toBe(409);
      expect(res.body.message).toBe('Insufficient stock');
      expect(mockPrisma.fixtures.cartItems[0]?.quantity).toBe(8);
    });

    it('rejects an out-of-stock variant with 409', async () => {
      const outOfStockId = seedVariant(mockPrisma, { stock: 0 });
      const noInventoryId = seedVariant(mockPrisma, { stock: null });

      expect((await addItem(userA.token, { variantId: outOfStockId, quantity: 1 })).status).toBe(409);
      expect((await addItem(userA.token, { variantId: noInventoryId, quantity: 1 })).status).toBe(409);
    });

    it('rejects an inactive variant with 404', async () => {
      const inactiveId = seedVariant(mockPrisma, { variantActive: false });
      const res = await addItem(userA.token, { variantId: inactiveId, quantity: 1 });

      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Product variant is not available');
    });

    it('rejects a variant of an inactive (non-ACTIVE) product with 404', async () => {
      const draftId = seedVariant(mockPrisma, { productStatus: 'DRAFT' });
      const archivedId = seedVariant(mockPrisma, { productStatus: 'ARCHIVED' });

      expect((await addItem(userA.token, { variantId: draftId, quantity: 1 })).status).toBe(404);
      expect((await addItem(userA.token, { variantId: archivedId, quantity: 1 })).status).toBe(404);
      expect(mockPrisma.fixtures.cartItems).toHaveLength(0);
    });

    it('rejects a variant of a deleted product with 404', async () => {
      const deletedId = seedVariant(mockPrisma, { productDeleted: true });
      const res = await addItem(userA.token, { variantId: deletedId, quantity: 1 });

      expect(res.status).toBe(404);
    });

    it('rejects a non-existent variant with 404', async () => {
      const res = await addItem(userA.token, { variantId: generateUuidV7(), quantity: 1 });

      expect(res.status).toBe(404);
    });

    it('rejects exceeding the per-item quantity limit across additions', async () => {
      const bigStockId = seedVariant(mockPrisma, { stock: 1000 });
      await addItem(userA.token, { variantId: bigStockId, quantity: 90 });
      const res = await addItem(userA.token, { variantId: bigStockId, quantity: 10 });

      expect(res.status).toBe(400);
      expect(mockPrisma.fixtures.cartItems[0]?.quantity).toBe(90);
    });

    it.each<[Record<string, unknown>]>([
      [{ variantId: 'not-a-uuid', quantity: 1 }],
      [{ quantity: 1 }],
      [{ variantId: '__VARIANT__', quantity: 0 }],
      [{ variantId: '__VARIANT__', quantity: -2 }],
      [{ variantId: '__VARIANT__', quantity: 1.5 }],
      [{ variantId: '__VARIANT__', quantity: '2' }],
      [{ variantId: '__VARIANT__', quantity: 100 }],
      [{ variantId: '__VARIANT__' }],
    ])('rejects invalid payload %j with 422', async (body) => {
      const payload = body.variantId === '__VARIANT__' ? { ...body, variantId } : body;
      const res = await addItem(userA.token, payload);

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(mockPrisma.fixtures.cartItems).toHaveLength(0);
    });
  });

  // ===========================================================================
  // 3. UPDATE QUANTITY
  // ===========================================================================
  describe('PATCH /api/cart/items/:id', () => {
    const updateItem = (token: string, id: string, body: Record<string, unknown>) =>
      request(app).patch(`/api/cart/items/${id}`).set('Authorization', `Bearer ${token}`).send(body);

    let itemId: string;

    beforeEach(async () => {
      const res = await addItem(userA.token, { variantId, quantity: 2 });
      itemId = res.body.data.items[0].id;
    });

    it('updates item quantity', async () => {
      const res = await updateItem(userA.token, itemId, { quantity: 6 });

      expect(res.status).toBe(200);
      expect(res.body.data.items[0].quantity).toBe(6);
      expect(res.body.data.summary).toEqual({ totalItems: 6, totalPrice: 1503, couponDiscount: 0, total: 1503 });
    });

    it('removes the item when quantity becomes zero', async () => {
      const res = await updateItem(userA.token, itemId, { quantity: 0 });

      expect(res.status).toBe(200);
      expect(res.body.data.items).toEqual([]);
      expect(res.body.data.summary).toEqual({ totalItems: 0, totalPrice: 0, couponDiscount: 0, total: 0 });
      expect(mockPrisma.fixtures.cartItems).toHaveLength(0);
    });

    it('rejects quantity exceeding inventory with 409', async () => {
      const res = await updateItem(userA.token, itemId, { quantity: 11 });

      expect(res.status).toBe(409);
      expect(res.body.message).toBe('Insufficient stock');
      expect(mockPrisma.fixtures.cartItems[0]?.quantity).toBe(2);
    });

    it('rejects update when the variant was deactivated after being added', async () => {
      const variant = mockPrisma.fixtures.variants.find((v) => v.id === variantId);
      if (variant) variant.isActive = false;

      const res = await updateItem(userA.token, itemId, { quantity: 3 });

      expect(res.status).toBe(404);
      expect(mockPrisma.fixtures.cartItems[0]?.quantity).toBe(2);
    });

    it('returns 404 for a non-existent cart item', async () => {
      const res = await updateItem(userA.token, generateUuidV7(), { quantity: 1 });

      expect(res.status).toBe(404);
    });

    it.each([[{ quantity: -1 }], [{ quantity: 100 }], [{ quantity: 2.5 }], [{}]])(
      'rejects invalid payload %j with 422',
      async (body) => {
        const res = await updateItem(userA.token, itemId, body);
        expect(res.status).toBe(422);
      },
    );

    it('rejects a malformed item ID with 422', async () => {
      const res = await updateItem(userA.token, 'bad-id', { quantity: 1 });
      expect(res.status).toBe(422);
    });
  });

  // ===========================================================================
  // 4. REMOVE & CLEAR
  // ===========================================================================
  describe('DELETE /api/cart/items/:id and DELETE /api/cart/clear', () => {
    it('removes a single item', async () => {
      const secondVariantId = seedVariant(mockPrisma, { price: 10 });
      await addItem(userA.token, { variantId, quantity: 1 });
      const added = await addItem(userA.token, { variantId: secondVariantId, quantity: 2 });
      const itemToRemove = added.body.data.items.find(
        (i: { variantId: string }) => i.variantId === secondVariantId,
      );

      const res = await request(app)
        .delete(`/api/cart/items/${itemToRemove.id}`)
        .set('Authorization', `Bearer ${userA.token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0].variantId).toBe(variantId);
      expect(res.body.data.summary).toEqual({ totalItems: 1, totalPrice: 250.5, couponDiscount: 0, total: 250.5 });
    });

    it('clears all items from the cart', async () => {
      const secondVariantId = seedVariant(mockPrisma);
      await addItem(userA.token, { variantId, quantity: 1 });
      await addItem(userA.token, { variantId: secondVariantId, quantity: 1 });

      const res = await request(app).delete('/api/cart/clear').set('Authorization', `Bearer ${userA.token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items).toEqual([]);
      expect(res.body.data.summary).toEqual({ totalItems: 0, totalPrice: 0, couponDiscount: 0, total: 0 });
      expect(mockPrisma.fixtures.cartItems).toHaveLength(0);
      expect(mockPrisma.fixtures.carts).toHaveLength(1);
    });

    it('clearing only affects the current user cart', async () => {
      await addItem(userA.token, { variantId, quantity: 1 });
      await addItem(userB.token, { variantId, quantity: 2 });

      await request(app).delete('/api/cart/clear').set('Authorization', `Bearer ${userA.token}`);

      const resB = await request(app).get('/api/cart').set('Authorization', `Bearer ${userB.token}`);
      expect(resB.body.data.items).toHaveLength(1);
      expect(resB.body.data.items[0].quantity).toBe(2);
    });
  });

  // ===========================================================================
  // 5. PRODUCT-ADDITION TIMESTAMP (abandoned-cart timer)
  // ===========================================================================
  describe('lastActivityAt (last product addition)', () => {
    let t0: Date;
    const at = (offsetMs: number) => new Date(t0.getTime() + offsetMs);
    const moveClockTo = (offsetMs: number) => vi.setSystemTime(at(offsetMs));
    const cartOf = (userId: string) => mockPrisma.fixtures.carts.find((c) => c.userId === userId);
    const MINUTE = 60_000;

    beforeEach(() => {
      // Only Date is faked; tokens stay valid because every step is a few minutes.
      t0 = new Date(Math.floor(Date.now() / 1000) * 1000);
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(t0);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('is set when a new product is added', async () => {
      await request(app).get('/api/cart').set('Authorization', `Bearer ${userA.token}`);
      expect(cartOf(userA.id)?.lastActivityAt).toBeNull();

      moveClockTo(MINUTE);
      const res = await addItem(userA.token, { variantId, quantity: 1 });

      expect(res.status).toBe(200);
      expect(cartOf(userA.id)?.lastActivityAt).toEqual(at(MINUTE));
    });

    it('moves forward when more of an existing line is added through add-item', async () => {
      await addItem(userA.token, { variantId, quantity: 2 });
      moveClockTo(5 * MINUTE);
      await addItem(userA.token, { variantId, quantity: 3 });

      expect(mockPrisma.fixtures.cartItems[0]?.quantity).toBe(5);
      expect(cartOf(userA.id)?.lastActivityAt).toEqual(at(5 * MINUTE));
    });

    it('is not moved by quantity edits (including no-op edits), removals, clearing or reading the cart', async () => {
      const second = seedVariant(mockPrisma, { price: 10 });
      await addItem(userA.token, { variantId, quantity: 2 });
      const added = await addItem(userA.token, { variantId: second, quantity: 1 });
      const [first, other] = added.body.data.items as Array<{ id: string }>;

      moveClockTo(MINUTE);
      await request(app).patch(`/api/cart/items/${first?.id}`).set('Authorization', `Bearer ${userA.token}`).send({ quantity: 6 });
      await request(app).patch(`/api/cart/items/${first?.id}`).set('Authorization', `Bearer ${userA.token}`).send({ quantity: 6 });
      await request(app).patch(`/api/cart/items/${first?.id}`).set('Authorization', `Bearer ${userA.token}`).send({ quantity: 1 });
      await request(app).get('/api/cart').set('Authorization', `Bearer ${userA.token}`);
      expect(cartOf(userA.id)?.lastActivityAt).toEqual(t0);

      moveClockTo(2 * MINUTE);
      await request(app).delete(`/api/cart/items/${other?.id}`).set('Authorization', `Bearer ${userA.token}`);
      await request(app).patch(`/api/cart/items/${first?.id}`).set('Authorization', `Bearer ${userA.token}`).send({ quantity: 0 });
      expect(mockPrisma.fixtures.cartItems).toHaveLength(0);
      expect(cartOf(userA.id)?.lastActivityAt).toEqual(t0);

      await addItem(userA.token, { variantId, quantity: 1 });
      moveClockTo(3 * MINUTE);
      await request(app).delete('/api/cart/clear').set('Authorization', `Bearer ${userA.token}`);
      expect(mockPrisma.fixtures.cartItems).toHaveLength(0);
      expect(cartOf(userA.id)?.lastActivityAt).toEqual(at(2 * MINUTE));
    });

    it('is not moved by failed additions', async () => {
      const bigStock = seedVariant(mockPrisma, { stock: 1000 });
      const inactive = seedVariant(mockPrisma, { variantActive: false });
      await addItem(userA.token, { variantId, quantity: 8 });
      await addItem(userA.token, { variantId: bigStock, quantity: 90 });

      moveClockTo(MINUTE);
      const failures = [
        await addItem(userA.token, { variantId, quantity: 3 }),
        await addItem(userA.token, { variantId: bigStock, quantity: 10 }),
        await addItem(userA.token, { variantId: inactive, quantity: 1 }),
        await addItem(userA.token, { variantId: generateUuidV7(), quantity: 1 }),
        await addItem(userA.token, { variantId, quantity: 0 }),
      ];

      expect(failures.map((res) => res.status)).toEqual([409, 400, 404, 404, 422]);
      expect(cartOf(userA.id)?.lastActivityAt).toEqual(t0);
    });

    it('is written in the same statement as the cart line', async () => {
      await addItem(userA.token, { variantId, quantity: 1 });
      moveClockTo(MINUTE);
      await addItem(userA.token, { variantId, quantity: 1 });

      expect(mockPrisma.cartItem.create).not.toHaveBeenCalled();
      expect(mockPrisma.cartItem.update).not.toHaveBeenCalled();
      const writes = mockPrisma.cart.update.mock.calls.map(([args]) => args.data);
      expect(writes).toEqual([
        { lastActivityAt: t0, items: { create: { id: expect.any(String), variantId, quantity: 1 } } },
        { lastActivityAt: at(MINUTE), items: { update: { where: { id: expect.any(String) }, data: { quantity: 2 } } } },
      ]);
    });

    it('leaves the line and the timestamp untouched when the combined write fails', async () => {
      mockPrisma.cart.update.mockRejectedValueOnce(new Error('connection lost'));
      const failedCreate = await addItem(userA.token, { variantId, quantity: 1 });

      expect(failedCreate.status).toBe(500);
      expect(mockPrisma.fixtures.cartItems).toHaveLength(0);
      expect(cartOf(userA.id)?.lastActivityAt).toBeNull();

      await addItem(userA.token, { variantId, quantity: 2 });
      moveClockTo(MINUTE);
      mockPrisma.cart.update.mockRejectedValueOnce(new Error('connection lost'));
      const failedIncrease = await addItem(userA.token, { variantId, quantity: 1 });

      expect(failedIncrease.status).toBe(500);
      expect(mockPrisma.fixtures.cartItems[0]?.quantity).toBe(2);
      expect(cartOf(userA.id)?.lastActivityAt).toEqual(t0);
    });
  });

  // ===========================================================================
  // 6. SECURITY
  // ===========================================================================
  describe('Security', () => {
    it('rejects every cart route without authentication with 401', async () => {
      const id = generateUuidV7();
      const responses = await Promise.all([
        request(app).get('/api/cart'),
        request(app).post('/api/cart/items').send({ variantId, quantity: 1 }),
        request(app).patch(`/api/cart/items/${id}`).send({ quantity: 1 }),
        request(app).delete(`/api/cart/items/${id}`),
        request(app).delete('/api/cart/clear'),
      ]);

      for (const res of responses) {
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('UNAUTHORIZED');
      }
      expect(mockPrisma.fixtures.carts).toHaveLength(0);
    });

    it('rejects an invalid token with 401', async () => {
      const res = await request(app).get('/api/cart').set('Authorization', 'Bearer invalid.token.value');

      expect(res.status).toBe(401);
    });

    it('each user only sees their own cart', async () => {
      await addItem(userA.token, { variantId, quantity: 3 });

      const resB = await request(app).get('/api/cart').set('Authorization', `Bearer ${userB.token}`);
      const resA = await request(app).get('/api/cart').set('Authorization', `Bearer ${userA.token}`);

      expect(resB.body.data.items).toEqual([]);
      expect(resB.body.data.id).not.toBe(resA.body.data.id);
      expect(resA.body.data.items).toHaveLength(1);
    });

    it("prevents a user from updating another user's cart item", async () => {
      const added = await addItem(userA.token, { variantId, quantity: 2 });
      const itemId = added.body.data.items[0].id;

      const res = await request(app)
        .patch(`/api/cart/items/${itemId}`)
        .set('Authorization', `Bearer ${userB.token}`)
        .send({ quantity: 5 });

      expect(res.status).toBe(404);
      expect(res.body.code).toBe('NOT_FOUND');
      expect(mockPrisma.fixtures.cartItems[0]?.quantity).toBe(2);
    });

    it("prevents a user from deleting another user's cart item", async () => {
      const added = await addItem(userA.token, { variantId, quantity: 2 });
      const itemId = added.body.data.items[0].id;

      const res = await request(app)
        .delete(`/api/cart/items/${itemId}`)
        .set('Authorization', `Bearer ${userB.token}`);

      expect(res.status).toBe(404);
      expect(mockPrisma.fixtures.cartItems).toHaveLength(1);
    });
  });
});
