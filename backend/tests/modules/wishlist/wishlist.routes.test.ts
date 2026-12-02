import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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
  role: 'CUSTOMER';
  status: 'ACTIVE';
  deletedAt: Date | null;
}

interface ProductFixture {
  id: string;
  name: string;
  slug: string;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  deletedAt: Date | null;
  shortDescription: string | null;
  isFeatured: boolean;
  ratingAvg: number;
  ratingCount: number;
  sku: string | null;
  sizeValue: number | null;
  sizeUnit: 'ML' | 'G' | 'OZ' | 'PCS' | null;
  regularPrice: number;
  salePrice: number | null;
  compareAtPrice: number | null;
  currency: string;
  brand: { id: string; name: string; slug: string } | null;
  images: Array<{ url: string; isPrimary: boolean; sortOrder: number }>;
  /** ERP stock; `null` means there is no inventory row. */
  erpAvailable: number | null;
  reservedQuantity: number;
  lowStockThreshold: number;
}

interface WishlistItemFixture {
  userId: string;
  productId: string;
  createdAt: Date;
}

function createInMemoryWishlistPrisma() {
  const users: UserFixture[] = [];
  const products: ProductFixture[] = [];
  const wishlistItems: WishlistItemFixture[] = [];

  const toItemDetail = (item: WishlistItemFixture) => {
    const product = products.find((p) => p.id === item.productId);
    if (!product) throw new Error('Product fixture missing');
    return {
      productId: item.productId,
      createdAt: item.createdAt,
      product: {
        id: product.id,
        name: product.name,
        slug: product.slug,
        status: product.status,
        shortDescription: product.shortDescription,
        isFeatured: product.isFeatured,
        ratingAvg: product.ratingAvg,
        ratingCount: product.ratingCount,
        brand: product.brand,
        images: [...product.images]
          .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder)
          .slice(0, 1)
          .map((img) => ({ url: img.url })),
        sku: product.sku,
        sizeValue: product.sizeValue,
        sizeUnit: product.sizeUnit,
        regularPrice: product.regularPrice,
        salePrice: product.salePrice,
        compareAtPrice: product.compareAtPrice,
        currency: product.currency,
        deletedAt: product.deletedAt,
        inventory:
          product.erpAvailable === null
            ? null
            : {
                erpAvailable: product.erpAvailable,
                reservedQuantity: product.reservedQuantity,
                lowStockThreshold: product.lowStockThreshold,
              },
      },
    };
  };

  const mockPrisma = {
    $queryRaw: vi.fn().mockResolvedValue([{ 1: 1 }]),
    user: {
      findUnique: vi.fn(async ({ where }) => users.find((u) => u.id === where.id) ?? null),
    },
    product: {
      findUnique: vi.fn(async ({ where }) => {
        const product = products.find((p) => p.id === where.id);
        return product ? { id: product.id, status: product.status, deletedAt: product.deletedAt } : null;
      }),
    },
    wishlistItem: {
      findMany: vi.fn(async ({ where }) =>
        wishlistItems
          .filter((i) => i.userId === where.userId)
          .filter((i) => products.find((p) => p.id === i.productId)?.deletedAt === null)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .map(toItemDetail),
      ),
      findUnique: vi.fn(async ({ where }) => {
        const { userId, productId } = where.userId_productId;
        const item = wishlistItems.find((i) => i.userId === userId && i.productId === productId);
        return item ? { userId: item.userId, productId: item.productId } : null;
      }),
      create: vi.fn(async ({ data }) => {
        if (wishlistItems.some((i) => i.userId === data.userId && i.productId === data.productId)) {
          throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
        }
        wishlistItems.push({ ...data, createdAt: new Date(Date.now() + wishlistItems.length) });
        return { productId: data.productId };
      }),
      deleteMany: vi.fn(async ({ where }) => {
        const index = wishlistItems.findIndex(
          (i) => i.userId === where.userId && i.productId === where.productId,
        );
        if (index === -1) return { count: 0 };
        wishlistItems.splice(index, 1);
        return { count: 1 };
      }),
    },
    fixtures: { users, products, wishlistItems },
  };

  return mockPrisma;
}

type MockPrisma = ReturnType<typeof createInMemoryWishlistPrisma>;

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

function seedProduct(mockPrisma: MockPrisma, overrides: Partial<ProductFixture> = {}) {
  const id = generateUuidV7();
  mockPrisma.fixtures.products.push({
    id,
    name: 'Vitamin C Serum',
    slug: `vitamin-c-serum-${id.slice(-6)}`,
    status: 'ACTIVE',
    deletedAt: null,
    shortDescription: 'Brightening serum',
    isFeatured: false,
    ratingAvg: 4.5,
    ratingCount: 12,
    brand: { id: generateUuidV7(), name: 'The Ordinary', slug: 'the-ordinary' },
    images: [
      { url: 'https://cdn.example.com/side.jpg', isPrimary: false, sortOrder: 0 },
      { url: 'https://cdn.example.com/front.jpg', isPrimary: true, sortOrder: 1 },
    ],
    sku: 'SKU-VITC-30',
    sizeValue: 30,
    sizeUnit: 'ML',
    regularPrice: 450,
    salePrice: null,
    compareAtPrice: null,
    currency: 'SAR',
    erpAvailable: 150,
    reservedQuantity: 0,
    lowStockThreshold: 5,
    ...overrides,
  });
  return id;
}

describe('Wishlist Module Integration Tests', () => {
  let app: Express;
  let mockPrisma: MockPrisma;
  let userA: { id: string; token: string };
  let userB: { id: string; token: string };
  let productId: string;

  const getWishlist = (token: string) =>
    request(app).get('/api/wishlist').set('Authorization', `Bearer ${token}`);
  const addItem = (token: string, body: Record<string, unknown>) =>
    request(app).post('/api/wishlist/items').set('Authorization', `Bearer ${token}`).send(body);
  const removeItem = (token: string, id: string) =>
    request(app).delete(`/api/wishlist/items/${id}`).set('Authorization', `Bearer ${token}`);

  beforeEach(() => {
    mockPrisma = createInMemoryWishlistPrisma();
    app = createApp({ config: env, appInfo, prisma: mockPrisma as unknown as PrismaClient });
    userA = seedUser(mockPrisma, 'User A');
    userB = seedUser(mockPrisma, 'User B');
    productId = seedProduct(mockPrisma);
  });

  describe('GET /api/wishlist', () => {
    it('returns an empty wishlist for a user without entries', async () => {
      const res = await getWishlist(userA.token);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toEqual({ items: [], totalItems: 0 });
    });

    it('is also reachable under the configured API prefix', async () => {
      const res = await request(app)
        .get(`${env.API_PREFIX}/wishlist`)
        .set('Authorization', `Bearer ${userA.token}`);

      expect(res.status).toBe(200);
    });

    it('returns product details, brand, primary image, ERP pricing, rating, stock and availability', async () => {
      await addItem(userA.token, { productId });

      const res = await getWishlist(userA.token);
      const [item] = res.body.data.items;

      expect(res.body.data.totalItems).toBe(1);
      expect(item).toEqual({
        productId,
        name: 'Vitamin C Serum',
        slug: expect.stringContaining('vitamin-c-serum'),
        shortDescription: 'Brightening serum',
        isFeatured: false,
        sku: 'SKU-VITC-30',
        brand: { id: expect.any(String), name: 'The Ordinary', slug: 'the-ordinary' },
        primaryImage: 'https://cdn.example.com/front.jpg',
        sizeValue: 30,
        sizeUnit: 'ML',
        price: 450,
        regularPrice: 450,
        salePrice: null,
        compareAtPrice: null,
        onSale: false,
        currency: 'SAR',
        ratingAvg: 4.5,
        ratingCount: 12,
        stockStatus: 'IN_STOCK',
        inStock: true,
        availableQuantity: 99,
        availability: 'IN_STOCK',
        addedAt: expect.any(String),
      });
      expect(item.variants).toBeUndefined();
      expect(item.minPrice).toBeUndefined();
    });

    it('prices with the ERP rule: a lower sale price wins and the regular price is struck through', async () => {
      const saleId = seedProduct(mockPrisma, { regularPrice: 400, salePrice: 320.75 });
      await addItem(userA.token, { productId: saleId });

      const [item] = (await getWishlist(userA.token)).body.data.items;

      expect(item).toMatchObject({ price: 320.75, regularPrice: 400, salePrice: 320.75, compareAtPrice: 400, onSale: true });
    });

    it('returns null brand and SKU for products INBUCO sent without them', async () => {
      const bareId = seedProduct(mockPrisma, { brand: null, sku: null });
      await addItem(userA.token, { productId: bareId });

      const [item] = (await getWishlist(userA.token)).body.data.items;

      expect(item).toMatchObject({ productId: bareId, brand: null, sku: null });
    });

    it('subtracts local reservations from the ERP stock', async () => {
      const reservedId = seedProduct(mockPrisma, { erpAvailable: 10, reservedQuantity: 10 });
      await addItem(userA.token, { productId: reservedId });

      const [item] = (await getWishlist(userA.token)).body.data.items;

      expect(item).toMatchObject({ availability: 'OUT_OF_STOCK', inStock: false, availableQuantity: 0, stockStatus: 'OUT_OF_STOCK' });
    });

    it('flags low stock and reports no sellable stock for products that are no longer active', async () => {
      const lowId = seedProduct(mockPrisma, { erpAvailable: 2, lowStockThreshold: 5 });
      const archivedId = seedProduct(mockPrisma);
      await addItem(userA.token, { productId: lowId });
      await addItem(userA.token, { productId: archivedId });
      const archived = mockPrisma.fixtures.products.find((p) => p.id === archivedId);
      if (archived) archived.status = 'ARCHIVED';

      const res = await getWishlist(userA.token);
      const byId = new Map(res.body.data.items.map((i: { productId: string }) => [i.productId, i])) as Map<
        string,
        { stockStatus: string; availableQuantity: number; inStock: boolean }
      >;

      expect(byId.get(lowId)).toMatchObject({ stockStatus: 'LOW_STOCK', availableQuantity: 2, inStock: true });
      expect(byId.get(archivedId)).toMatchObject({ availableQuantity: 0, inStock: false });
    });

    it('reports OUT_OF_STOCK and UNAVAILABLE products correctly', async () => {
      const outOfStockId = seedProduct(mockPrisma, { erpAvailable: 0 });
      const archivedLaterId = seedProduct(mockPrisma);
      await addItem(userA.token, { productId: outOfStockId });
      await addItem(userA.token, { productId: archivedLaterId });

      const archived = mockPrisma.fixtures.products.find((p) => p.id === archivedLaterId);
      if (archived) archived.status = 'ARCHIVED';

      const res = await getWishlist(userA.token);
      const byId = new Map(
        res.body.data.items.map((i: { productId: string; availability: string }) => [i.productId, i.availability]),
      );

      expect(byId.get(outOfStockId)).toBe('OUT_OF_STOCK');
      expect(byId.get(archivedLaterId)).toBe('UNAVAILABLE');
    });

    it('does not expose internal fields', async () => {
      await addItem(userA.token, { productId });
      const res = await getWishlist(userA.token);
      const [item] = res.body.data.items;

      expect(item.userId).toBeUndefined();
      expect(item.status).toBeUndefined();
      expect(item.inventory).toBeUndefined();
      expect(item.quantityOnHand).toBeUndefined();
      expect(item.erpAvailable).toBeUndefined();
      expect(item.reservedQuantity).toBeUndefined();
      expect(item.lowStockThreshold).toBeUndefined();
      expect(item.erpExternalId).toBeUndefined();
      expect(res.body.data.userId).toBeUndefined();
    });
  });

  describe('POST /api/wishlist/items', () => {
    it('adds a product and creates the wishlist implicitly on first add', async () => {
      expect(mockPrisma.fixtures.wishlistItems).toHaveLength(0);

      const res = await addItem(userA.token, { productId });

      expect(res.status).toBe(201);
      expect(res.body.data.totalItems).toBe(1);
      expect(res.body.data.items[0].productId).toBe(productId);
      expect(mockPrisma.fixtures.wishlistItems).toEqual([
        expect.objectContaining({ userId: userA.id, productId }),
      ]);
    });

    it('prevents duplicate products with 409', async () => {
      await addItem(userA.token, { productId });
      const res = await addItem(userA.token, { productId });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('CONFLICT');
      expect(res.body.message).toBe('Product is already in your wishlist');
      expect(mockPrisma.fixtures.wishlistItems).toHaveLength(1);
    });

    it('maps a concurrent duplicate insert to the same 409 response', async () => {
      mockPrisma.wishlistItem.findUnique.mockResolvedValueOnce(null);
      mockPrisma.fixtures.wishlistItems.push({ userId: userA.id, productId, createdAt: new Date() });

      const res = await addItem(userA.token, { productId });

      expect(res.status).toBe(409);
      expect(res.body.message).toBe('Product is already in your wishlist');
    });

    it('allows different users to wishlist the same product', async () => {
      await addItem(userA.token, { productId });
      const res = await addItem(userB.token, { productId });

      expect(res.status).toBe(201);
      expect(mockPrisma.fixtures.wishlistItems).toHaveLength(2);
    });

    it.each(['DRAFT', 'ARCHIVED'] as const)('rejects a %s product with 404', async (status) => {
      const inactiveId = seedProduct(mockPrisma, { status });
      const res = await addItem(userA.token, { productId: inactiveId });

      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Product not found or not available');
      expect(mockPrisma.fixtures.wishlistItems).toHaveLength(0);
    });

    it('rejects a deleted product with 404', async () => {
      const deletedId = seedProduct(mockPrisma, { deletedAt: new Date() });
      const res = await addItem(userA.token, { productId: deletedId });

      expect(res.status).toBe(404);
    });

    it('rejects a non-existent product with 404', async () => {
      const res = await addItem(userA.token, { productId: generateUuidV7() });

      expect(res.status).toBe(404);
    });

    it.each<[Record<string, unknown>]>([[{}], [{ productId: 'not-a-uuid' }], [{ productId: 123 }]])(
      'rejects invalid payload %j with 422',
      async (body) => {
        const res = await addItem(userA.token, body);

        expect(res.status).toBe(422);
        expect(res.body.code).toBe('VALIDATION_ERROR');
      },
    );
  });

  describe('DELETE /api/wishlist/items/:productId', () => {
    it('removes a product from the wishlist', async () => {
      const secondId = seedProduct(mockPrisma);
      await addItem(userA.token, { productId });
      await addItem(userA.token, { productId: secondId });

      const res = await removeItem(userA.token, productId);

      expect(res.status).toBe(200);
      expect(res.body.data.totalItems).toBe(1);
      expect(res.body.data.items[0].productId).toBe(secondId);
    });

    it('returns 404 when the product is not in the wishlist', async () => {
      const res = await removeItem(userA.token, productId);

      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Product is not in your wishlist');
    });

    it('rejects a malformed product ID with 422', async () => {
      const res = await removeItem(userA.token, 'bad-id');

      expect(res.status).toBe(422);
    });
  });

  describe('Security', () => {
    it('rejects every wishlist route without authentication with 401', async () => {
      const responses = await Promise.all([
        request(app).get('/api/wishlist'),
        request(app).post('/api/wishlist/items').send({ productId }),
        request(app).delete(`/api/wishlist/items/${productId}`),
      ]);

      for (const res of responses) {
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('UNAUTHORIZED');
      }
      expect(mockPrisma.fixtures.wishlistItems).toHaveLength(0);
    });

    it('rejects an invalid token with 401', async () => {
      const res = await request(app).get('/api/wishlist').set('Authorization', 'Bearer invalid.token.value');

      expect(res.status).toBe(401);
    });

    it("does not show another user's wishlist", async () => {
      await addItem(userA.token, { productId });

      const resB = await getWishlist(userB.token);

      expect(resB.body.data).toEqual({ items: [], totalItems: 0 });
    });

    it("cannot remove a product from another user's wishlist", async () => {
      await addItem(userA.token, { productId });

      const res = await removeItem(userB.token, productId);

      expect(res.status).toBe(404);
      expect(mockPrisma.fixtures.wishlistItems).toEqual([
        expect.objectContaining({ userId: userA.id, productId }),
      ]);

      const resA = await getWishlist(userA.token);
      expect(resA.body.data.totalItems).toBe(1);
    });
  });
});
