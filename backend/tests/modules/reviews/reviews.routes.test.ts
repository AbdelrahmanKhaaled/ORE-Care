import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateAccessToken } from '@/common/utils/jwt.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { toReviewerName } from '@/modules/reviews/reviews.service.js';

interface UserFixture {
  id: string;
  fullName: string;
  phoneE164: string;
  email: string;
  role: string;
  status: string;
  deletedAt: null;
}

interface ProductFixture {
  id: string;
  name: string;
  slug: string;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  deletedAt: Date | null;
  ratingAvg: number;
  ratingCount: number;
}

interface OrderFixture {
  id: string;
  userId: string;
  status: string;
  completedAt: Date | null;
  items: Array<{ id: string; productId: string }>;
}

interface ReviewFixture {
  id: string;
  productId: string;
  userId: string;
  orderItemId: string | null;
  rating: number;
  comment: string | null;
  status: 'PUBLISHED' | 'HIDDEN';
  createdAt: Date;
  updatedAt: Date;
}

function createInMemoryReviewsPrisma() {
  const users: UserFixture[] = [];
  const products: ProductFixture[] = [];
  const orders: OrderFixture[] = [];
  const reviews: ReviewFixture[] = [];
  let clock = 0;
  const tick = () => new Date(Date.UTC(2026, 8, 28, 12, 0, 0) + clock++ * 1000);

  const toRecord = (r: ReviewFixture) => {
    const product = products.find((p) => p.id === r.productId) as ProductFixture;
    const user = users.find((u) => u.id === r.userId) as UserFixture;
    return {
      ...r,
      product: { id: product.id, name: product.name, slug: product.slug },
      user: { fullName: user.fullName },
    };
  };

  const matchesWhere = (r: ReviewFixture, where: { productId?: string; userId?: string; status?: string }) =>
    (where.productId === undefined || r.productId === where.productId) &&
    (where.userId === undefined || r.userId === where.userId) &&
    (where.status === undefined || r.status === where.status);

  const sortReviews = (rows: ReviewFixture[], orderBy: Array<Record<string, 'asc' | 'desc'>>) => {
    const first = orderBy[0] ?? {};
    return [...rows].sort((a, b) => {
      if (first.rating) {
        const diff = first.rating === 'desc' ? b.rating - a.rating : a.rating - b.rating;
        if (diff !== 0) return diff;
      }
      return b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id);
    });
  };

  const mockPrisma = {
    $queryRaw: vi.fn().mockResolvedValue([{ 1: 1 }]),
    $transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => {
      const savedReviews = reviews.map((r) => ({ ...r }));
      const savedProducts = products.map((p) => ({ ...p }));
      try {
        return await callback(mockPrisma);
      } catch (error) {
        reviews.splice(0, reviews.length, ...savedReviews);
        products.splice(0, products.length, ...savedProducts);
        throw error;
      }
    }),
    user: {
      findUnique: vi.fn(async ({ where }) => users.find((u) => u.id === where.id) ?? null),
    },
    product: {
      findUnique: vi.fn(async ({ where }) => {
        const p = products.find((x) => x.id === where.id);
        return p ? { id: p.id, status: p.status, deletedAt: p.deletedAt } : null;
      }),
      update: vi.fn(async ({ where, data }) => {
        const p = products.find((x) => x.id === where.id) as ProductFixture;
        Object.assign(p, data);
        return { id: p.id };
      }),
    },
    orderItem: {
      findFirst: vi.fn(async ({ where }) => {
        const match = orders
          .filter((o) => o.userId === where.order.userId && o.status === where.order.status)
          .sort((a, b) => (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0))
          .flatMap((o) => o.items)
          .find((i) => i.productId === where.productId);
        return match ? { id: match.id } : null;
      }),
    },
    productReview: {
      create: vi.fn(async ({ data }) => {
        if (reviews.some((r) => r.userId === data.userId && r.productId === data.productId)) {
          throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
        }
        const now = tick();
        reviews.push({ status: 'PUBLISHED', ...data, createdAt: now, updatedAt: now });
        return { id: data.id };
      }),
      findUnique: vi.fn(async ({ where }) => {
        const r = where.id
          ? reviews.find((x) => x.id === where.id)
          : reviews.find(
              (x) => x.userId === where.userId_productId.userId && x.productId === where.userId_productId.productId,
            );
        return r ? toRecord(r) : null;
      }),
      findMany: vi.fn(async ({ where, orderBy, skip, take }) =>
        sortReviews(
          reviews.filter((r) => matchesWhere(r, where)),
          orderBy,
        )
          .slice(skip, skip + take)
          .map(toRecord),
      ),
      count: vi.fn(async ({ where }) => reviews.filter((r) => matchesWhere(r, where)).length),
      update: vi.fn(async ({ where, data }) => {
        const r = reviews.find((x) => x.id === where.id);
        if (!r) throw Object.assign(new Error('Record not found'), { code: 'P2025' });
        Object.assign(r, data, { updatedAt: tick() });
        return { id: r.id };
      }),
      delete: vi.fn(async ({ where }) => {
        const index = reviews.findIndex((x) => x.id === where.id);
        if (index < 0) throw Object.assign(new Error('Record not found'), { code: 'P2025' });
        reviews.splice(index, 1);
        return { id: where.id };
      }),
      groupBy: vi.fn(async ({ where }) => {
        const counts = new Map<number, number>();
        for (const r of reviews.filter((x) => matchesWhere(x, where))) {
          counts.set(r.rating, (counts.get(r.rating) ?? 0) + 1);
        }
        return [...counts].map(([rating, count]) => ({ rating, _count: { _all: count } }));
      }),
    },
    fixtures: { users, products, orders, reviews, tick },
  };

  return mockPrisma;
}

type MockPrisma = ReturnType<typeof createInMemoryReviewsPrisma>;

function seedUser(db: MockPrisma, fullName: string) {
  const id = generateUuidV7();
  const phoneE164 = `+2010${Math.floor(10000000 + Math.random() * 89999999)}`;
  const email = `${id}@orecare.test`;
  db.fixtures.users.push({ id, fullName, phoneE164, email, role: 'CUSTOMER', status: 'ACTIVE', deletedAt: null });
  return { id, phoneE164, email, token: generateAccessToken({ userId: id, phoneE164, email, role: 'CUSTOMER' }) };
}

function seedProduct(db: MockPrisma, name: string, status: ProductFixture['status'] = 'ACTIVE') {
  const id = generateUuidV7();
  db.fixtures.products.push({
    id,
    name,
    slug: name.toLowerCase().replace(/\s+/g, '-'),
    status,
    deletedAt: null,
    ratingAvg: 0,
    ratingCount: 0,
  });
  return id;
}

function seedOrder(db: MockPrisma, userId: string, status: string, productIds: string[]) {
  const order: OrderFixture = {
    id: generateUuidV7(),
    userId,
    status,
    completedAt: status === 'DELIVERED' ? db.fixtures.tick() : null,
    items: productIds.map((productId) => ({ id: generateUuidV7(), productId })),
  };
  db.fixtures.orders.push(order);
  return order;
}

describe('Reviews Module Integration Tests', () => {
  let app: Express;
  let db: MockPrisma;
  let alice: ReturnType<typeof seedUser>;
  let bob: ReturnType<typeof seedUser>;
  let carol: ReturnType<typeof seedUser>;
  let serum: string;
  let pendingProduct: string;
  let cancelledProduct: string;
  let draftProduct: string;
  let deliveredOrder: OrderFixture;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const createReview = (token: string, productId: string, body: Record<string, unknown> = { rating: 5, comment: 'Love it!' }) =>
    request(app).post(`/api/reviews/products/${productId}`).set(auth(token)).send(body);

  beforeEach(() => {
    db = createInMemoryReviewsPrisma();
    app = createApp({ config: env, appInfo, prisma: db as unknown as PrismaClient });

    alice = seedUser(db, 'Alice Mahmoud Hassan');
    bob = seedUser(db, 'Bob Adel');
    carol = seedUser(db, 'Carol');

    serum = seedProduct(db, 'Hydra Serum');
    pendingProduct = seedProduct(db, 'Pending Cream');
    cancelledProduct = seedProduct(db, 'Cancelled Toner');
    draftProduct = seedProduct(db, 'Draft Mask', 'DRAFT');

    deliveredOrder = seedOrder(db, alice.id, 'DELIVERED', [serum, draftProduct]);
    seedOrder(db, alice.id, 'PENDING', [pendingProduct]);
    seedOrder(db, alice.id, 'CONFIRMED', [pendingProduct]);
    seedOrder(db, alice.id, 'CANCELLED', [cancelledProduct]);
    seedOrder(db, bob.id, 'DELIVERED', [serum]);
  });

  // ===========================================================================
  // 1. REVIEW CREATION
  // ===========================================================================
  describe('Review creation', () => {
    it('lets a customer review a product from a delivered order', async () => {
      const res = await createReview(alice.token, serum, { rating: 4, comment: '  Very hydrating  ' });

      expect(res.status).toBe(201);
      expect(res.body.data).toEqual({
        id: expect.any(String),
        rating: 4,
        comment: 'Very hydrating',
        status: 'PUBLISHED',
        product: { id: serum, name: 'Hydra Serum', slug: 'hydra-serum' },
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      });

      const stored = db.fixtures.reviews[0] as ReviewFixture;
      expect(stored.userId).toBe(alice.id);
      expect(stored.orderItemId).toBe(deliveredOrder.items[0]?.id);
    });

    it('allows a review without a comment', async () => {
      const res = await createReview(alice.token, serum, { rating: 3 });

      expect(res.status).toBe(201);
      expect(res.body.data.comment).toBeNull();
    });

    it('updates the product rating stats', async () => {
      await createReview(alice.token, serum, { rating: 4 });
      await createReview(bob.token, serum, { rating: 5 });

      const product = db.fixtures.products.find((p) => p.id === serum);
      expect(product).toMatchObject({ ratingAvg: 4.5, ratingCount: 2 });
    });

    it('rejects a product that is only in pending or confirmed orders', async () => {
      const res = await createReview(alice.token, pendingProduct);

      expect(res.status).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');
      expect(db.fixtures.reviews).toHaveLength(0);
    });

    it('rejects a product from a cancelled order', async () => {
      const res = await createReview(alice.token, cancelledProduct);

      expect(res.status).toBe(403);
      expect(db.fixtures.reviews).toHaveLength(0);
    });

    it('rejects a customer who never purchased the product', async () => {
      const res = await createReview(carol.token, serum);

      expect(res.status).toBe(403);
      expect(db.fixtures.reviews).toHaveLength(0);
    });

    it('rejects a duplicate review with 409', async () => {
      await createReview(alice.token, serum);
      const res = await createReview(alice.token, serum, { rating: 1 });

      expect(res.status).toBe(409);
      expect(db.fixtures.reviews).toHaveLength(1);
    });

    it('returns 404 for inactive or unknown products', async () => {
      const draft = await createReview(alice.token, draftProduct);
      const unknown = await createReview(alice.token, generateUuidV7());

      expect(draft.status).toBe(404);
      expect(unknown.status).toBe(404);
    });

    it.each<[string, Record<string, unknown>]>([
      ['missing rating', { comment: 'Nice product' }],
      ['rating below 1', { rating: 0 }],
      ['rating above 5', { rating: 6 }],
      ['decimal rating', { rating: 4.5 }],
      ['string rating', { rating: '5' }],
      ['too short comment', { rating: 5, comment: 'ok' }],
      ['too long comment', { rating: 5, comment: 'a'.repeat(2001) }],
    ])('rejects %s with 422', async (_label, body) => {
      const res = await createReview(alice.token, serum, body);

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });
  });

  // ===========================================================================
  // 2. UPDATE / DELETE / OWN REVIEWS
  // ===========================================================================
  describe('Update and delete', () => {
    it('lets the owner update their review and refreshes the rating', async () => {
      const created = await createReview(alice.token, serum, { rating: 2, comment: 'Not great' });

      const res = await request(app)
        .patch(`/api/reviews/${created.body.data.id}`)
        .set(auth(alice.token))
        .send({ rating: 5, comment: 'Changed my mind, excellent' });

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ rating: 5, comment: 'Changed my mind, excellent' });
      expect(db.fixtures.products.find((p) => p.id === serum)?.ratingAvg).toBe(5);
    });

    it('allows clearing the comment', async () => {
      const created = await createReview(alice.token, serum);

      const res = await request(app).patch(`/api/reviews/${created.body.data.id}`).set(auth(alice.token)).send({ comment: null });

      expect(res.status).toBe(200);
      expect(res.body.data.comment).toBeNull();
      expect(res.body.data.rating).toBe(5);
    });

    it('rejects an empty update with 422', async () => {
      const created = await createReview(alice.token, serum);

      const res = await request(app).patch(`/api/reviews/${created.body.data.id}`).set(auth(alice.token)).send({});

      expect(res.status).toBe(422);
    });

    it('lets the owner delete their review and refreshes the rating', async () => {
      const created = await createReview(alice.token, serum, { rating: 1 });
      await createReview(bob.token, serum, { rating: 5 });

      const res = await request(app).delete(`/api/reviews/${created.body.data.id}`).set(auth(alice.token));

      expect(res.status).toBe(200);
      expect(res.body.data).toBeNull();
      expect(db.fixtures.reviews.map((r) => r.userId)).toEqual([bob.id]);
      expect(db.fixtures.products.find((p) => p.id === serum)).toMatchObject({ ratingAvg: 5, ratingCount: 1 });
    });

    it('allows reviewing again after deleting', async () => {
      const created = await createReview(alice.token, serum);
      await request(app).delete(`/api/reviews/${created.body.data.id}`).set(auth(alice.token));

      const res = await createReview(alice.token, serum, { rating: 3 });

      expect(res.status).toBe(201);
    });

    it("prevents another user from updating or deleting a review", async () => {
      const created = await createReview(alice.token, serum, { rating: 4 });
      const id = created.body.data.id;

      const update = await request(app).patch(`/api/reviews/${id}`).set(auth(bob.token)).send({ rating: 1 });
      const remove = await request(app).delete(`/api/reviews/${id}`).set(auth(bob.token));

      expect(update.status).toBe(404);
      expect(remove.status).toBe(404);
      expect(db.fixtures.reviews[0]).toMatchObject({ id, rating: 4 });
    });

    it('returns 404 for a non-existing review', async () => {
      const res = await request(app).delete(`/api/reviews/${generateUuidV7()}`).set(auth(alice.token));

      expect(res.status).toBe(404);
    });

    it("lists only the current user's reviews, including hidden ones", async () => {
      const created = await createReview(alice.token, serum);
      await createReview(bob.token, serum);
      const aliceReview = db.fixtures.reviews.find((r) => r.id === created.body.data.id) as ReviewFixture;
      aliceReview.status = 'HIDDEN';

      const res = await request(app).get('/api/reviews/me').set(auth(alice.token));

      expect(res.status).toBe(200);
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0]).toMatchObject({ id: created.body.data.id, status: 'HIDDEN' });
      expect(res.body.data.pagination).toEqual({ page: 1, limit: 10, total: 1, totalPages: 1 });
    });
  });

  // ===========================================================================
  // 3. PUBLIC
  // ===========================================================================
  describe('Public endpoints', () => {
    const seedReview = (rating: number, status: ReviewFixture['status'] = 'PUBLISHED', userId = carol.id) => {
      const now = db.fixtures.tick();
      db.fixtures.reviews.push({
        id: generateUuidV7(),
        productId: serum,
        userId,
        orderItemId: null,
        rating,
        comment: `Rated ${rating}`,
        status,
        createdAt: now,
        updatedAt: now,
      });
    };

    it('returns published product reviews without private data', async () => {
      await createReview(alice.token, serum, { rating: 5, comment: 'Amazing serum' });
      seedReview(2, 'HIDDEN');

      const res = await request(app).get(`/api/products/${serum}/reviews`);

      expect(res.status).toBe(200);
      expect(res.body.data.items).toEqual([
        {
          rating: 5,
          comment: 'Amazing serum',
          reviewerName: 'Alice H.',
          isVerifiedPurchase: true,
          createdAt: expect.any(String),
          updatedAt: expect.any(String),
        },
      ]);
      expect(res.body.data.pagination.total).toBe(1);

      const body = JSON.stringify(res.body);
      for (const secret of [alice.id, alice.email, alice.phoneE164, deliveredOrder.items[0]?.id as string]) {
        expect(body).not.toContain(secret);
      }
    });

    it('sorts and paginates product reviews', async () => {
      seedReview(3);
      seedReview(5);
      seedReview(1);

      const highest = await request(app).get(`/api/products/${serum}/reviews?sort=highest`);
      const lowest = await request(app).get(`/api/products/${serum}/reviews?sort=lowest&limit=1&page=2`);
      const newest = await request(app).get(`/api/products/${serum}/reviews`);

      expect(highest.body.data.items.map((r: { rating: number }) => r.rating)).toEqual([5, 3, 1]);
      expect(lowest.body.data.items.map((r: { rating: number }) => r.rating)).toEqual([3]);
      expect(lowest.body.data.pagination).toEqual({ page: 2, limit: 1, total: 3, totalPages: 3 });
      expect(newest.body.data.items.map((r: { rating: number }) => r.rating)).toEqual([1, 5, 3]);
    });

    it('calculates the rating average from published reviews', async () => {
      for (const rating of [5, 5, 4, 3]) seedReview(rating);
      seedReview(1, 'HIDDEN');

      const res = await request(app).get(`/api/products/${serum}/rating-summary`);

      expect(res.status).toBe(200);
      expect(res.body.data.average).toBe(4.25);
      expect(res.body.data.total).toBe(4);
    });

    it('returns the rating distribution', async () => {
      for (const rating of [5, 5, 5, 4, 2]) seedReview(rating);

      const res = await request(app).get(`/api/products/${serum}/rating-summary`);

      expect(res.body.data).toEqual({
        average: 4.2,
        total: 5,
        distribution: { 5: 3, 4: 1, 3: 0, 2: 1, 1: 0 },
      });
    });

    it('returns an empty summary for a product without reviews', async () => {
      const res = await request(app).get(`/api/products/${serum}/rating-summary`);

      expect(res.body.data).toEqual({ average: 0, total: 0, distribution: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 } });
    });

    it('returns 404 for inactive or unknown products', async () => {
      const draft = await request(app).get(`/api/products/${draftProduct}/reviews`);
      const unknown = await request(app).get(`/api/products/${generateUuidV7()}/rating-summary`);

      expect(draft.status).toBe(404);
      expect(unknown.status).toBe(404);
    });

    it('is also reachable under the configured API prefix', async () => {
      const res = await request(app).get(`${env.API_PREFIX}/products/${serum}/rating-summary`);

      expect(res.status).toBe(200);
    });

    it('builds reviewer display names', () => {
      expect(toReviewerName('Sara Ahmed hassan')).toBe('Sara H.');
      expect(toReviewerName('  Mona  ')).toBe('Mona');
      expect(toReviewerName('   ')).toBe('ORÈ Customer');
    });
  });

  // ===========================================================================
  // 4. SECURITY
  // ===========================================================================
  describe('Security', () => {
    it('rejects customer routes without authentication with 401', async () => {
      const id = generateUuidV7();
      const responses = await Promise.all([
        request(app).post(`/api/reviews/products/${serum}`).send({ rating: 5 }),
        request(app).patch(`/api/reviews/${id}`).send({ rating: 5 }),
        request(app).delete(`/api/reviews/${id}`),
        request(app).get('/api/reviews/me'),
      ]);

      for (const res of responses) {
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('UNAUTHORIZED');
      }
      expect(db.fixtures.reviews).toHaveLength(0);
    });

    it('rejects invalid UUIDs with 422', async () => {
      const responses = await Promise.all([
        createReview(alice.token, 'not-a-uuid'),
        request(app).patch('/api/reviews/not-a-uuid').set(auth(alice.token)).send({ rating: 5 }),
        request(app).delete('/api/reviews/123').set(auth(alice.token)),
        request(app).get('/api/products/not-a-uuid/reviews'),
        request(app).get('/api/products/not-a-uuid/rating-summary'),
      ]);

      for (const res of responses) {
        expect(res.status).toBe(422);
        expect(res.body.code).toBe('VALIDATION_ERROR');
      }
    });

    it('rejects invalid pagination and sort with 422', async () => {
      const limit = await request(app).get(`/api/products/${serum}/reviews?limit=100`);
      const sort = await request(app).get(`/api/products/${serum}/reviews?sort=random`);

      expect(limit.status).toBe(422);
      expect(sort.status).toBe(422);
    });
  });
});
