import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateAccessToken } from '@/common/utils/jwt.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';

import { unansweredColumns } from '../../helpers/skin-answers.js';
import { EMPTY_STATE } from '@/modules/product-intelligence/product-intelligence.rules.js';
import { generateRecommendations } from '@/modules/recommendations/recommendation.engine.js';

interface Label {
  id: string;
  code: string;
  name: string;
}

interface ProductFixture {
  id: string;
  name: string;
  slug: string;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  deletedAt: Date | null;
  isFeatured: boolean;
  ratingAvg: number;
  purchaseCount: number;
  brand: { id: string; name: string; slug: string } | null;
  categories: Array<{ id: string; name: string; slug: string }>;
  sku: string | null;
  regularPrice: number;
  salePrice: number | null;
  compareAtPrice: number | null;
  currency: string;
  erpAvailable: number;
  reservedQuantity: number;
  skinTypeIds: string[];
  concernIds: string[];
  goals: Label[];
  /** Overrides of the approved data every fixture has; null when nobody has entered any. */
  intelligence: Record<string, unknown> | null;
}

interface ProfileFixture {
  userId: string;
  skinType: Label;
  concerns: Label[];
  goals: Label[];
}

interface SessionFixture {
  id: string;
  userId: string;
  status: string;
  createdAt: Date;
  rawOutput: unknown;
  metrics: Array<{ metric: string; score: number }>;
}

interface ProductWhere {
  OR: Array<{
    skinTypes?: { some: { skinTypeId: { in: string[] } } };
    skinConcerns?: { some: { skinConcernId: { in: string[] } } };
    beautyGoals?: { some: { beautyGoalId?: { in: string[] }; beautyGoal?: { code: { in: string[] } } } };
  }>;
  status: string;
  deletedAt: null;
  categories?: { some: { category: { slug: { in: string[] } } } };
  brand?: { slug: string };
}

/** The row `findForEvaluation` reads. */
const toEvaluationRow = (p: ProductFixture) => ({
  id: p.id, status: p.status, deletedAt: p.deletedAt, skinTypeIds: p.skinTypeIds, concernIds: p.concernIds, goalIds: p.goals.map(({ id }) => id),
  ingredients: [{ id: 'base', key: 0, at: 0 }], allergens: null,
});
const toIntelligenceRow = (p: ProductFixture) => ({
  ...EMPTY_STATE, productId: p.id, careClass: 'FACE_SKINCARE', routineStepId: 'step', routineStep: { id: 'step', code: 'SERUM', nameAr: '', nameEn: '', isActive: true }, useMorning: true, useEvening: true,
  usageFrequency: 'DAILY', instructionsAr: 'x', instructionsEn: 'x', ingredientsDeclaration: 'COMPLETE', allergenDeclaration: 'NONE_DECLARED', sensitiveSkin: 'SUITABLE',
  generalCare: 'SUITABLE', restrictionStatus: 'NONE', recommendationEnabled: true, reviewStatus: 'APPROVED', version: 1, safetyVersion: 1, approvedSafetyVersion: 1, ...p.intelligence,
});

function createInMemoryRecommendationsPrisma() {
  const users: Array<{ id: string; fullName: string; phoneE164: string; role: string; status: string; deletedAt: null }> =
    [];
  const profiles: ProfileFixture[] = [];
  const sessions: SessionFixture[] = [];
  const products: ProductFixture[] = [];

  const matchesRelevance = (p: ProductFixture, clause: ProductWhere['OR'][number]) => {
    if (clause.skinTypes) return p.skinTypeIds.some((id) => clause.skinTypes?.some.skinTypeId.in.includes(id));
    if (clause.skinConcerns) {
      return p.concernIds.some((id) => clause.skinConcerns?.some.skinConcernId.in.includes(id));
    }
    const goalFilter = clause.beautyGoals?.some;
    if (goalFilter?.beautyGoalId) return p.goals.some((g) => goalFilter.beautyGoalId?.in.includes(g.id));
    if (goalFilter?.beautyGoal) return p.goals.some((g) => goalFilter.beautyGoal?.code.in.includes(g.code));
    return false;
  };

  const mockPrisma = {
    $queryRaw: vi.fn(async (query?: { sql?: string; values?: unknown[] }) =>
      query?.sql?.includes('product_ingredients') ? products.filter((p) => query.values!.includes(p.id)).map(toEvaluationRow) : [{ 1: 1 }]),
    productIntelligence: {
      findMany: vi.fn(async ({ where }: { where: { productId: { in: string[] } } }) => products.filter((p) => p.intelligence && where.productId.in.includes(p.id)).map(toIntelligenceRow)),
    },
    ingredientGroupMember: { findMany: vi.fn(async () => []) },
    userProfile: { findUnique: vi.fn(async () => null) },
    user: {
      findUnique: vi.fn(async ({ where }) => users.find((u) => u.id === where.id) ?? null),
    },
    skinProfile: {
      findUnique: vi.fn(async ({ where }) => {
        const profile = profiles.find((p) => p.userId === where.userId);
        if (!profile) return null;
        return {
          version: 1,
          user: { profile: null },
          currentResponse: {
            ...unansweredColumns(),
            ageRange: 'AGE_25_35',
            sensitivity: 'LOW',
            allergyStatus: 'NONE',
            skinTypeId: profile.skinType.id,
            skinType: profile.skinType,
            concerns: profile.concerns.map((skinConcern) => ({ skinConcern })),
            goals: profile.goals.map((beautyGoal) => ({ beautyGoal })),
          },
        };
      }),
    },
    skinPersonalizationConsent: { findFirst: vi.fn(async (): Promise<{ granted: boolean } | null> => null) },
    customerOwnedProduct: { findMany: vi.fn(async () => []) },
    aiAnalysisSession: {
      findFirst: vi.fn(async ({ where }) => {
        const latest = sessions
          .filter((s) => s.userId === where.userId && s.status === where.status)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
        return latest ? { id: latest.id, rawOutput: latest.rawOutput, metrics: latest.metrics } : null;
      }),
    },
    skinType: { findMany: vi.fn(async () => [...new Set(products.flatMap((p) => p.skinTypeIds))].map((id) => ({ id }))) },
    compatibilityRule: { findMany: vi.fn(async () => []) },
    product: {
      findMany: vi.fn(async ({ where, take }: { where: ProductWhere; take: number }) =>
        products
          .filter((p) => p.status === where.status && p.deletedAt === where.deletedAt)
          .filter((p) => where.OR.some((clause) => matchesRelevance(p, clause)))
          .filter(
            (p) => !where.categories || p.categories.some((c) => where.categories?.some.category.slug.in.includes(c.slug)),
          )
          .filter((p) => !where.brand || p.brand?.slug === where.brand.slug)
          .slice(0, take)
          .map((p) => ({
            id: p.id,
            name: p.name,
            slug: p.slug,
            shortDescription: `${p.name} description`,
            keyIngredient: null,
            isFeatured: p.isFeatured,
            ratingAvg: p.ratingAvg,
            ratingCount: 3,
            purchaseCount: p.purchaseCount,
            brand: p.brand,
            categories: p.categories.map((category) => ({ category })),
            images: [{ url: `https://cdn.orecare.test/${p.slug}.jpg` }],
            sku: p.sku,
            regularPrice: p.regularPrice,
            salePrice: p.salePrice,
            compareAtPrice: p.compareAtPrice,
            currency: p.currency,
            inventory: { erpAvailable: p.erpAvailable, reservedQuantity: p.reservedQuantity },
            skinTypes: p.skinTypeIds.map((skinTypeId) => ({ skinTypeId })),
            skinConcerns: p.concernIds.map((skinConcernId) => ({ skinConcernId })),
            beautyGoals: p.goals.map((beautyGoal) => ({ beautyGoal })),
          })),
      ),
    },
    fixtures: { users, profiles, sessions, products },
  };

  return mockPrisma;
}

type MockPrisma = ReturnType<typeof createInMemoryRecommendationsPrisma>;

const label = (code: string, name: string): Label => ({ id: generateUuidV7(), code, name });

function seedUser(db: MockPrisma, name: string) {
  const id = generateUuidV7();
  const phoneE164 = `+2010${Math.floor(10000000 + Math.random() * 89999999)}`;
  db.fixtures.users.push({ id, fullName: name, phoneE164, role: 'CUSTOMER', status: 'ACTIVE', deletedAt: null });
  return { id, token: generateAccessToken({ userId: id, phoneE164, email: null, role: 'CUSTOMER' }) };
}

describe('Recommendations Module Integration Tests', () => {
  let app: Express;
  let db: MockPrisma;
  let userA: { id: string; token: string };
  let userB: { id: string; token: string };
  let userC: { id: string; token: string };
  let clock: number;

  const T = { oily: label('OILY', 'Oily'), dry: label('DRY', 'Dry') };
  const C = { acne: label('ACNE', 'Acne'), dryness: label('DRYNESS', 'Dryness'), pores: label('LARGE_PORES', 'Large Pores') };
  const G = {
    hydration: label('HYDRATION', 'Hydration'),
    oilControl: label('OIL_CONTROL', 'Oil Control'),
    brightening: label('BRIGHTENING', 'Brightening'),
  };
  const brandA = { id: generateUuidV7(), name: 'Brand A', slug: 'brand-a' };
  const brandB = { id: generateUuidV7(), name: 'Brand B', slug: 'brand-b' };
  const serums = { id: generateUuidV7(), name: 'Serums', slug: 'serums' };
  const creams = { id: generateUuidV7(), name: 'Creams', slug: 'creams' };

  const ids = {} as Record<
    'oilGel' | 'hydraCream' | 'acneSpot' | 'draft' | 'archived' | 'deleted' | 'bare' | 'glowSerum',
    string
  >;

  const addProduct = (key: keyof typeof ids, overrides: Partial<ProductFixture>) => {
    const id = generateUuidV7();
    ids[key] = id;
    db.fixtures.products.push({
      id,
      name: key,
      slug: key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`),
      status: 'ACTIVE',
      deletedAt: null,
      isFeatured: false,
      ratingAvg: 4,
      purchaseCount: 0,
      brand: brandA,
      categories: [serums],
      sku: `SKU-${key}`,
      regularPrice: 250,
      salePrice: null,
      compareAtPrice: null,
      currency: 'SAR',
      erpAvailable: 10,
      reservedQuantity: 0,
      skinTypeIds: [],
      concernIds: [],
      goals: [],
      intelligence: {},
      ...overrides,
    });
  };

  const addAnalysis = (
    userId: string,
    status: string,
    skinType: Label,
    concerns: Label[],
    metrics: Array<{ metric: string; score: number }>,
  ) => {
    db.fixtures.sessions.push({
      id: generateUuidV7(),
      userId,
      status,
      createdAt: new Date(Date.UTC(2026, 8, 28, 12, 0, clock++)),
      rawOutput: { imageUrl: 'https://cdn.orecare.test/selfie.jpg', result: { skinType, concerns, confidenceScore: 0.9 } },
      metrics,
    });
  };

  const getRecs = (token: string, query = '') =>
    request(app).get(`/api/recommendations${query}`).set({ Authorization: `Bearer ${token}` });
  const itemIds = (res: request.Response) => res.body.data.items.map((i: { product: { id: string } }) => i.product.id);

  beforeEach(() => {
    db = createInMemoryRecommendationsPrisma();
    app = createApp({ config: env, appInfo, prisma: db as unknown as PrismaClient });
    clock = 0;
    userA = seedUser(db, 'User A');
    userB = seedUser(db, 'User B');
    userC = seedUser(db, 'User C');

    addProduct('oilGel', {
      skinTypeIds: [T.oily.id],
      concernIds: [C.acne.id, C.pores.id],
      goals: [G.oilControl],
    });
    addProduct('hydraCream', {
      skinTypeIds: [T.dry.id],
      concernIds: [C.dryness.id],
      goals: [G.hydration],
      brand: brandB,
      categories: [creams],
    });
    // Body care: what is known about it does not depend on the skin type of the face.
    addProduct('acneSpot', { concernIds: [C.acne.id], regularPrice: 90, erpAvailable: 0, intelligence: { careClass: 'BODY_CARE' } });
    addProduct('glowSerum', { goals: [G.brightening] });
    const matchesEverything = {
      skinTypeIds: [T.oily.id, T.dry.id],
      concernIds: [C.acne.id, C.pores.id, C.dryness.id],
      goals: [G.oilControl, G.hydration],
    };
    addProduct('draft', { ...matchesEverything, status: 'DRAFT' });
    addProduct('archived', { ...matchesEverything, status: 'ARCHIVED' });
    addProduct('deleted', { ...matchesEverything, deletedAt: new Date() });

    db.fixtures.profiles.push({ userId: userA.id, skinType: T.oily, concerns: [C.acne, C.pores], goals: [G.oilControl] });
    db.fixtures.profiles.push({ userId: userC.id, skinType: T.dry, concerns: [C.dryness], goals: [G.hydration] });
  });

  // ===========================================================================
  // 1. PERSONALIZED RECOMMENDATIONS
  // ===========================================================================
  describe('Personalized recommendations', () => {
    it('returns ranked recommendations for a user with a skin profile', async () => {
      const res = await getRecs(userA.token);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(itemIds(res)).toEqual([ids.oilGel, ids.acneSpot]);
      expect(res.body.data.basedOn).toEqual({ skinProfile: true, skinAnalysis: false });
      expect(res.body.data.pagination).toEqual({ page: 1, limit: 20, total: 2, totalPages: 1 });
    });

    it('scores products and ranks the best match first', async () => {
      const res = await getRecs(userA.token);
      const [top, second] = res.body.data.items;

      expect(top.score).toBe(100);
      expect(second.score).toBeGreaterThan(0);
      expect(second.score).toBeLessThan(top.score);
    });

    it('generates human-readable reasons', async () => {
      const res = await getRecs(userA.token);
      const [top, second] = res.body.data.items;

      expect(top.reasons).toEqual([
        'Matches oily skin',
        'Targets acne concern',
        'Targets large pores concern',
        'Supports your oil control goal',
      ]);
      expect(second.reasons).toEqual(['Targets acne concern']);
    });

    it('returns product summary data', async () => {
      const res = await getRecs(userA.token);
      const second = res.body.data.items[1];

      expect(second.product).toEqual({
        id: ids.acneSpot,
        name: 'acneSpot',
        sizeValue: null,
        sizeUnit: null,
        slug: 'acne-spot',
        shortDescription: 'acneSpot description',
        keyIngredient: null,
        sku: 'SKU-acneSpot',
        brand: brandA,
        categories: [serums],
        primaryImage: 'https://cdn.orecare.test/acne-spot.jpg',
        price: 90,
        regularPrice: 90,
        salePrice: null,
        compareAtPrice: null,
        onSale: false,
        currency: 'SAR',
        inStock: false,
        availableQuantity: 0,
        ratingAvg: 4,
        ratingCount: 3,
      });
    });

    it('prices with the ERP rule and derives stock from ERP minus reservations', async () => {
      db.fixtures.products.splice(0, db.fixtures.products.length);
      addProduct('oilGel', {
        skinTypeIds: [T.oily.id],
        concernIds: [C.acne.id],
        isFeatured: true,
        regularPrice: 300,
        salePrice: 220,
        erpAvailable: 5,
        reservedQuantity: 3,
      });

      const res = await getRecs(userA.token);
      const product = res.body.data.items[0].product;

      expect(product).toMatchObject({
        price: 220,
        regularPrice: 300,
        salePrice: 220,
        compareAtPrice: 300,
        onSale: true,
        inStock: true,
        availableQuantity: 2,
      });
      expect(product.minPrice).toBeUndefined();
      expect(product.hasMultipleVariants).toBeUndefined();
    });

    it('returns products without a brand or SKU with null values', async () => {
      db.fixtures.products.splice(0, db.fixtures.products.length);
      addProduct('bare', { skinTypeIds: [T.oily.id], concernIds: [C.acne.id], brand: null, sku: null });

      const res = await getRecs(userA.token);

      expect(res.body.data.items[0].product).toMatchObject({ id: ids.bare, brand: null, sku: null });
    });

    it('returns an empty result for a user without a skin profile', async () => {
      const res = await getRecs(userB.token);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        items: [],
        basedOn: { skinProfile: false, skinAnalysis: false },
        pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
      });
      expect(db.product.findMany).not.toHaveBeenCalled();
    });

    it('only returns ACTIVE, non-deleted products', async () => {
      const res = await getRecs(userA.token);
      const returned = itemIds(res);

      for (const excluded of [ids.draft, ids.archived, ids.deleted]) {
        expect(returned).not.toContain(excluded);
      }
      expect(db.product.findMany.mock.calls[0]?.[0].where).toMatchObject({
        status: 'ACTIVE',
        deletedAt: null,
      });
      expect(db.product.findMany.mock.calls[0]?.[0].where).not.toHaveProperty('variants');
    });

    it('is also reachable under the configured API prefix', async () => {
      const res = await request(app)
        .get(`${env.API_PREFIX}/recommendations`)
        .set({ Authorization: `Bearer ${userA.token}` });

      expect(res.status).toBe(200);
    });
  });

  // ===========================================================================
  // 2. SKIN ANALYSES HAVE NO INFLUENCE (regression: their values are placeholders, not measurements)
  // ===========================================================================
  describe('Skin analyses', () => {
    it.each([
      ['contradicts the profile', () => addAnalysis(userA.id, 'COMPLETED', T.dry, [C.dryness], [{ metric: 'HYDRATION', score: 45 }])],
      ['agrees with the profile', () => addAnalysis(userA.id, 'COMPLETED', T.oily, [C.acne], [])],
      ['reports weak metrics', () => addAnalysis(userA.id, 'COMPLETED', T.oily, [], [{ metric: 'BRIGHTNESS', score: 30 }])],
      ['failed', () => addAnalysis(userA.id, 'FAILED', T.dry, [], [])],
    ])('returns exactly the same response when an analysis %s', async (_case, analyse) => {
      const before = await getRecs(userA.token);
      analyse();
      const after = await getRecs(userA.token);

      expect(after.status).toBe(200);
      expect(after.body.data).toEqual(before.body.data);
      expect(after.body.data.basedOn).toEqual({ skinProfile: true, skinAnalysis: false });
      expect(JSON.stringify(after.body)).not.toMatch(/detected|analysis\b.*skin type/i);
    });

    it('never reads the stored analyses', async () => {
      addAnalysis(userA.id, 'COMPLETED', T.dry, [C.dryness], []);
      await getRecs(userA.token);

      expect(db.aiAnalysisSession.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('Personal choices', () => {
    it('returns nothing to a customer who declined personal suggestions', async () => {
      db.skinPersonalizationConsent.findFirst.mockResolvedValueOnce({ granted: false });

      const res = await getRecs(userA.token);

      expect(res.body.data).toMatchObject({ items: [], basedOn: { skinProfile: false, skinAnalysis: false } });
      expect(db.product.findMany).not.toHaveBeenCalled();
    });

    it('needs permission once the answers come from the questionnaire, which asks for it', async () => {
      const answers = (version: number | null) => async () => ({
        version: 1,
        user: { profile: null },
        currentResponse: {
          ...unansweredColumns(), ageRange: 'AGE_25_35' as string, sensitivity: 'LOW', allergyStatus: 'NONE', questionnaireVersion: version, skinTypeId: T.oily.id, skinType: T.oily, concerns: [], goals: [],
        },
      });
      db.skinProfile.findUnique.mockImplementation(answers(1) as never);
      expect((await getRecs(userA.token)).body.data.items).toEqual([]);

      db.skinPersonalizationConsent.findFirst.mockResolvedValueOnce({ granted: true });
      expect((await getRecs(userA.token)).body.data.items.length).toBeGreaterThan(0);
    });

    it('ignores an unknown skin type instead of guessing one, and leaves out declared allergens', async () => {
      db.skinProfile.findUnique.mockImplementation((async () => ({
        version: 1,
        user: { profile: null },
        currentResponse: {
          ...unansweredColumns(), ageRange: 'AGE_25_35', sensitivity: 'LOW', skinTypeUnknown: true, skinType: null,
          concerns: [{ skinConcern: C.acne }], goals: [], allergyStatus: 'DECLARED',
          allergies: [{ ingredient: { id: 'i1', nameEn: 'QA', nameAr: null, isActive: true } }],
        },
      })) as never);

      const res = await getRecs(userA.token);

      expect(res.body.data.items[0].score).toBe(100);
      expect(JSON.stringify(res.body)).not.toMatch(/Matches/);
      const where = db.product.findMany.mock.calls[0]![0].where as unknown as Record<string, unknown>;
      expect(JSON.stringify(where.OR)).not.toContain('skinTypes');
      expect(where.NOT).toEqual({
        OR: [
          { allergens: { some: { ingredientId: { in: ['i1'] } } } },
          { intelligenceIngredients: { some: { ingredientId: { in: ['i1'] } } } },
        ],
      });
    });
  });

  describe('Merged concerns and admin opt-out', () => {
    it('treats a stored answer of a merged concern as its canonical option, once', async () => {
      const legacy = { ...label('OLD_ACNE', 'Old acne'), canonical: C.acne };
      db.fixtures.profiles.splice(0, db.fixtures.profiles.length, {
        userId: userA.id,
        skinType: T.oily,
        concerns: [legacy, C.acne],
        goals: [],
      });

      const res = await getRecs(userA.token);
      const gel = res.body.data.items.find((i: { product: { id: string } }) => i.product.id === ids.oilGel);

      expect(gel.score).toBe(100);
      expect(gel.reasons).toEqual(['Matches oily skin', 'Targets acne concern']);
    });

    it('never chooses a product without approved data, one an admin switched off, or one that is not meant for the customer', async () => {
      const { oilGel } = Object.fromEntries(db.fixtures.products.map((p) => [p.name, p])) as Record<string, ProductFixture>;
      expect(itemIds(await getRecs(userA.token))).toContain(ids.oilGel);
      for (const intelligence of [
        null, { careClass: 'UNCLASSIFIED' }, { recommendationEnabled: false }, { reviewStatus: 'DRAFT' },
        // Approved, but the ingredients changed afterwards.
        { safetyVersion: 2 },
      ]) {
        oilGel!.intelligence = intelligence;
        expect(itemIds(await getRecs(userA.token)), JSON.stringify(intelligence)).not.toContain(ids.oilGel);
      }
      Object.assign(oilGel!, { intelligence: {}, skinTypeIds: [T.dry.id] });
      expect(itemIds(await getRecs(userA.token))).not.toContain(ids.oilGel);
    });

    it('chooses nothing while an allergy is unknown', async () => {
      const profile = await db.skinProfile.findUnique({ where: { userId: userA.id } });
      db.skinProfile.findUnique.mockResolvedValue({ ...profile!, currentResponse: { ...profile!.currentResponse, allergyStatus: 'NOT_SURE' } } as never);
      expect((await getRecs(userA.token)).body.data).toMatchObject({ items: [], basedOn: { skinProfile: true } });
    });
  });

  // ===========================================================================
  // 3. FILTERS & VALIDATION
  // ===========================================================================
  describe('Filters and validation', () => {
    it('paginates ranked results', async () => {
      const res = await getRecs(userA.token, '?page=2&limit=1');

      expect(itemIds(res)).toEqual([ids.acneSpot]);
      expect(res.body.data.pagination).toEqual({ page: 2, limit: 1, total: 2, totalPages: 2 });
    });

    it('filters by category and brand slug', async () => {
      const byCategory = await getRecs(userC.token, '?category=creams');
      const byBrand = await getRecs(userC.token, '?brand=brand-a');
      const both = await getRecs(userC.token, '?category=creams&brand=brand-b');

      expect(itemIds(byCategory)).toEqual([ids.hydraCream]);
      expect(itemIds(byBrand)).toEqual([]);
      expect(itemIds(both)).toEqual([ids.hydraCream]);
    });

    it.each(['?limit=0', '?limit=51', '?page=0', '?page=abc', '?category=Not%20A%20Slug', '?brand='])(
      'rejects invalid query %s with 422',
      async (query) => {
        const res = await getRecs(userA.token, query);

        expect(res.status).toBe(422);
        expect(res.body.code).toBe('VALIDATION_ERROR');
      },
    );
  });

  // ===========================================================================
  // 4. SECURITY
  // ===========================================================================
  describe('Security', () => {
    it('rejects unauthenticated requests with 401', async () => {
      const res = await request(app).get('/api/recommendations');

      expect(res.status).toBe(401);
      expect(res.body.code).toBe('UNAUTHORIZED');
    });

    it('rejects an invalid token with 401', async () => {
      const res = await request(app).get('/api/recommendations').set('Authorization', 'Bearer invalid.token.value');

      expect(res.status).toBe(401);
    });

    it("bases recommendations only on the requesting user's data", async () => {
      addAnalysis(userA.id, 'COMPLETED', T.oily, [C.acne], [{ metric: 'BRIGHTNESS', score: 10 }]);

      const resC = await getRecs(userC.token);

      expect(itemIds(resC)).toEqual([ids.hydraCream]);
      expect(resC.body.data.basedOn.skinAnalysis).toBe(false);
      expect(resC.body.data.items[0].reasons).toEqual([
        'Matches dry skin',
        'Targets dryness concern',
        'Supports your hydration goal',
      ]);
      expect(db.skinProfile.findUnique.mock.calls.at(-1)?.[0].where).toEqual({ userId: userC.id });
    });

    it('exposes only product, score and reasons per item', async () => {
      addAnalysis(userA.id, 'COMPLETED', T.dry, [C.dryness], [{ metric: 'HYDRATION', score: 20 }]);
      const res = await getRecs(userA.token);

      expect(Object.keys(res.body.data).sort()).toEqual(['basedOn', 'items', 'pagination']);
      for (const item of res.body.data.items) {
        expect(Object.keys(item).sort()).toEqual(['product', 'reasons', 'score']);
        for (const hidden of ['isFeatured', 'purchaseCount', 'skinTypes', 'skinConcerns', 'beautyGoals', 'status']) {
          expect(item.product[hidden]).toBeUndefined();
        }
      }
      expect(JSON.stringify(res.body)).not.toContain(userA.id);
    });
  });

  // ===========================================================================
  // 5. ENGINE
  // ===========================================================================
  describe('generateRecommendations', () => {
    const candidate = (productId: string, overrides: Record<string, unknown> = {}) => ({
      productId,
      name: productId,
      skinTypeIds: [T.oily.id],
      concernIds: [],
      goals: [],
      isFeatured: false,
      ratingAvg: 4,
      purchaseCount: 0,
      ...overrides,
    });
    const profile = { skinType: T.oily, concerns: [C.acne], goals: [] };

    it('breaks score ties by featured flag, rating and popularity', () => {
      const ranked = generateRecommendations({
        profile,
        products: [
          candidate('plain'),
          candidate('popular', { purchaseCount: 50 }),
          candidate('rated', { ratingAvg: 4.8 }),
          candidate('featured', { isFeatured: true }),
        ],
      });

      expect(ranked.map((r) => r.productId)).toEqual(['featured', 'rated', 'popular', 'plain']);
    });

    it('drops products without any match', () => {
      const ranked = generateRecommendations({
        profile,
        products: [candidate('none', { skinTypeIds: [T.dry.id] })],
      });

      expect(ranked).toEqual([]);
    });

    it('keeps scores within 1–100', () => {
      const ranked = generateRecommendations({
        profile,
        products: [candidate('full', { concernIds: [C.acne.id] }), candidate('partial')],
      });

      expect(ranked.map((r) => r.score)).toEqual([100, 60]);
    });
  });
});
