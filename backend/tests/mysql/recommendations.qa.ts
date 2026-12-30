/** Recommendations against a REAL MySQL 8 (isolated QA container). Every product, order and customer is synthetic. */
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateAccessToken } from '@/common/utils/jwt.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env, type Env } from '@/config/env.js';
import { prisma } from '@/database/prisma.js';
import type { InbucoCatalogSource } from '@/modules/erp/inbuco.client.js';
import { JobQueue } from '@/modules/jobs/job-queue.js';
import { DEFAULT_CONFIG, type RecommendationConfig } from '@/modules/recommendations/recommendation-settings.js';
import type { RecommendationRefreshService } from '@/modules/recommendations/refresh.service.js';
import { NOTICE_VERSION } from '@/modules/skin-questionnaire/questionnaire.catalogue.js';

import { seedBeautyGoals } from '../../prisma/seeds/beautyGoals.seed.js';
import { seedPermissions } from '../../prisma/seeds/permissions.seed.js';
import { seedSkinConcerns } from '../../prisma/seeds/skinConcerns.seed.js';
import { seedSkinTypes } from '../../prisma/seeds/skinTypes.seed.js';

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';
interface Actor { id: string; token: string }
/* eslint-disable @typescript-eslint/no-explicit-any -- response bodies are asserted field by field */

const DAY = 86_400_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY);

describe('real MySQL: recommendations', () => {
  let app: ReturnType<typeof createApp>;
  let jobs: JobQueue;
  let refresher: RecommendationRefreshService;
  const map: Record<'type' | 'concern' | 'goal' | 'step', Record<string, string>> = { type: {}, concern: {}, goal: {}, step: {} };
  let admin: Actor;
  let viewer: Actor;
  let base: Array<{ ingredientId: string }>;
  let allergen: string;
  const brands: Record<string, string> = {};
  const categories: Record<string, string> = {};

  const build = (over: Partial<Env> = {}, queue = jobs) =>
    createApp({ config: { ...env, ...over }, appInfo, prisma, jobs: queue, orderIntegration: { async confirm() {}, async ensureShipment() {} }, erpSource: {} as InbucoCatalogSource });
  const sendTo = (target: ReturnType<typeof createApp>, who: Actor | null, method: Method, path: string, body?: object) => {
    const req = request(target)[method](`/api/v1${path}`);
    if (who) req.set({ Authorization: `Bearer ${who.token}` });
    return body ? req.send(body) : req;
  };
  const send = (who: Actor | null, method: Method, path: string, body?: object) => sendTo(app, who, method, path, body);
  const ok = async (pending: PromiseLike<request.Response>, status = 200) => {
    const res = await pending;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body.data;
  };
  const refused = async (pending: PromiseLike<request.Response>, status: number, reason?: string) => {
    const res = await pending;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    if (reason) expect(res.body.error.details.reason).toBe(reason);
    return res.body;
  };
  async function user(role: 'CUSTOMER' | 'ADMIN' = 'CUSTOMER', permissions: string[] = []): Promise<Actor> {
    const id = generateUuidV7();
    const n = Math.floor(10000000 + Math.random() * 89999999);
    const phoneE164 = `+2012${n}`;
    await prisma.user.create({ data: { id, fullName: `QA ${role} ${n}`, phoneCountryCode: '+20', phoneNumber: `12${n}`, phoneE164, passwordHash: 'x', role, status: 'ACTIVE' } });
    for (const code of permissions) {
      const permission = await prisma.permission.findUniqueOrThrow({ where: { code } });
      await prisma.adminPermission.create({ data: { id: generateUuidV7(), userId: id, permissionId: permission.id } });
    }
    return { id, token: generateAccessToken({ userId: id, phoneE164, email: null, role }) };
  }

  const pi = '/admin/product-intelligence';
  const reviewOf = async (id: string) => (await ok(send(admin, 'get', `${pi}/products/${id}`))).review.version as number;
  const change = async (id: string, changes: object) => ok(send(admin, 'patch', `${pi}/products/${id}`, { expectedVersion: await reviewOf(id), changes }));
  interface ProductOptions { price?: number; stock?: number; brand?: string; category?: string; intelligence?: object | null; approve?: boolean; featured?: boolean }
  let counter = 0;
  /** An approved face product unless said otherwise. `intelligence: null` leaves it without any data. */
  async function product({ price = 50, stock = 10, brand = 'A', category = 'serums', intelligence = {}, approve = true, featured = false }: ProductOptions = {}) {
    const id = generateUuidV7();
    counter += 1;
    await prisma.product.create({
      data: {
        id, erpExternalId: `rc-${id}`, sku: `RC-${id}`, name: `Synthetic ${counter}`, slug: `rc-${id}`, regularPrice: price, status: 'ACTIVE', brandId: brands[brand]!, isFeatured: featured,
        inventory: { create: { erpAvailable: stock } }, categories: { create: { categoryId: categories[category]! } },
      },
    });
    if (intelligence === null) return id;
    await change(id, {
      careClass: 'FACE_SKINCARE', routineStepId: map.step.SERUM, useMorning: true, useEvening: true, usageFrequency: 'DAILY', instructionsAr: 'نص تجريبي', instructionsEn: 'How to use',
      ingredientsDeclaration: 'COMPLETE', ingredients: base, allergenDeclaration: 'NONE_DECLARED', sensitiveSkin: 'SUITABLE', generalCare: 'SUITABLE', restrictionStatus: 'NONE',
      skinTypeIds: [map.type.OILY], skinConcernIds: [map.concern.ACNE], beautyGoalIds: [], routineEnabled: !('careClass' in intelligence), ...intelligence,
    });
    if (approve) {
      await ok(send(admin, 'post', `${pi}/products/${id}/submit`, { expectedVersion: await reviewOf(id) }));
      await ok(send(admin, 'post', `${pi}/products/${id}/approve`, { expectedVersion: await reviewOf(id) }));
    }
    return id;
  }

  const allow = (who: Actor, granted = true) => ok(send(who, 'put', '/skin-profile/privacy', { granted, noticeVersion: NOTICE_VERSION }));
  const profile = async (who: Actor, over: object = {}) => {
    const { version } = await ok(send(who, 'get', '/skin-profile/details'));
    return ok(send(who, 'put', '/skin-profile/answers', {
      questionnaireVersion: 1, expectedProfileVersion: version, noticeVersion: NOTICE_VERSION,
      answers: { ageRange: 'AGE_25_35', skinType: map.type.OILY, sensitivity: 'LOW', concerns: [map.concern.ACNE], allergies: { selection: ['NONE'] }, ...over },
    }));
  };
  const bornYearsAgo = (years: number) => ({ dateOfBirth: `${new Date().getUTCFullYear() - years}-01-01` });
  /** An adult, by their answers or, without a skin profile, by the date of birth of the account. */
  async function customer({ answers, consent = true, age = 30 }: { answers?: object | null; consent?: boolean; age?: number | null } = {}) {
    const who = await user();
    if (answers !== null) await profile(who, answers);
    else if (age !== null) await ok(send(who, 'patch', '/users/me', bornYearsAgo(age)));
    if (consent) await allow(who);
    return who;
  }

  interface OrderOptions { status?: string; at?: Date; quantity?: number }
  async function order(who: Actor, productIds: string[], { status = 'DELIVERED', at = daysAgo(1), quantity = 1 }: OrderOptions = {}) {
    const id = generateUuidV7();
    const items = productIds.map((productId) => ({ id: generateUuidV7(), productId, productName: 'Synthetic', brandName: 'QA', sku: 'QA', unitPrice: 10, quantity, lineTotal: 10 * quantity }));
    await prisma.order.create({
      data: {
        id, orderNumber: `RC-${id.slice(-12)}`, userId: who.id, status: status as never, fulfillmentType: 'PICKUP', currency: 'SAR', subtotalAmount: 10, totalAmount: 10, customerName: 'QA', customerPhone: 'QA',
        placedAt: at, completedAt: ['DELIVERED', 'PICKED_UP'].includes(status) ? at : null, items: { create: items },
      },
    });
    return { id, items };
  }
  const home = (who: Actor | null) => ok(send(who, 'get', '/recommendations/home'));
  const forProduct = (who: Actor | null, id: string) => ok(send(who, 'get', `/recommendations/products/${id}`));
  const one = async (who: Actor | null, section: string, query = '') => {
    const page = await ok(send(who, 'get', `/recommendations/sections/${section}${query}`));
    return { view: page.sections[0] ?? null, ids: (page.sections[0]?.items ?? []).map((i: any) => i.product.id) as string[], missing: page.omitted[0]?.reason ?? null, state: page.personalization };
  };
  const events = (who: Actor | null, ...list: object[]) => send(who, 'post', '/recommendations/events', { events: list });
  const view = (productId: string, over: object = {}) => ({ type: 'PRODUCT_VIEW', productId, ...over });
  const rows = (who: Actor, type?: string) => prisma.recommendationEvent.findMany({ where: { userId: who.id, ...(type && { type: type as never }) } });
  const saveConfig = async (changeConfig: (config: RecommendationConfig) => void) => {
    const { version } = await ok(send(admin, 'get', '/admin/recommendations/settings'));
    const config = structuredClone(DEFAULT_CONFIG);
    changeConfig(config);
    return ok(send(admin, 'put', '/admin/recommendations/settings', { expectedVersion: version, config }));
  };

  beforeAll(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    jobs = new JobQueue(prisma, { paused: () => false });
    app = build();
    refresher = app.locals.recommendationRefresh as RecommendationRefreshService;
    await Promise.all([seedSkinTypes(prisma), seedSkinConcerns(prisma), seedBeautyGoals(prisma), seedPermissions(prisma)]);
    for (const row of await prisma.skinType.findMany({ where: { isActive: true } })) map.type[row.code] = row.id;
    for (const row of await prisma.skinConcern.findMany()) map.concern[row.code] = row.id;
    for (const row of await prisma.beautyGoal.findMany()) map.goal[row.code] = row.id;
    for (const row of await prisma.routineStepDefinition.findMany()) map.step[row.code] = row.id;
    for (const name of ['A', 'B', 'C', 'D']) {
      brands[name] = generateUuidV7();
      await prisma.brand.create({ data: { id: brands[name], name: `QA Brand ${name}`, slug: `rc-brand-${name.toLowerCase()}-${Date.now()}`, isActive: true } });
    }
    for (const name of ['care', 'serums', 'creams', 'makeup', 'other']) {
      categories[name] = generateUuidV7();
      await prisma.category.create({ data: { id: categories[name], name: `QA ${name}`, slug: `rc-${name}-${Date.now()}`, isActive: true, ...(['serums', 'creams'].includes(name) && { parentId: categories.care! }) } });
    }
    admin = await user('ADMIN', ['PRODUCTS_VIEW', 'PRODUCTS_UPDATE', 'PRODUCT_INTELLIGENCE_APPROVE', 'SETTINGS_VIEW', 'SETTINGS_UPDATE']);
    viewer = await user('ADMIN', ['SETTINGS_VIEW']);
    const ingredient = async (nameEn: string) => (await ok(send(admin, 'post', `${pi}/ingredients`, { nameEn: `${nameEn} ${Date.now()}` }), 201)).id;
    base = [{ ingredientId: await ingredient('RC Base') }];
    allergen = await ingredient('RC Allergen');
  }, 60_000);
  afterAll(async () => { await prisma.$disconnect(); });

  /** Every test starts with an empty shop, so a product of one test never appears in another. */
  const reset = async () => {
    await prisma.product.updateMany({ where: { status: 'ACTIVE' }, data: { status: 'ARCHIVED' } });
    await prisma.appSetting.deleteMany({ where: { key: 'recommendation_settings' } });
  };

  describe('sections for everyone', () => {
    it('shows a guest what is popular, or an honest substitute, and nothing personal', async () => {
      await reset();
      const [plain, featured, bought] = [await product({ intelligence: null }), await product({ intelligence: null, featured: true, brand: 'B' }), await product({ intelligence: null, brand: 'C' })];
      const first = await home(null);
      expect(first.personalization).toBe('SIGN_IN');
      // Nothing was ever sold: no popular products are claimed.
      expect(first.sections.map((s: any) => [s.section, s.basis, s.titleEn, s.personalized])).toEqual([['FOR_YOU', 'FEATURED', 'Featured products', false]]);
      expect(first.sections[0].items.map((i: any) => i.product.id)).toEqual([featured]);
      expect(first.omitted).toEqual(expect.arrayContaining([{ section: 'POPULAR', reason: 'NOT_ENOUGH_DATA' }, { section: 'RECENTLY_VIEWED', reason: 'SIGN_IN_REQUIRED' }, { section: 'COMPLETE_ROUTINE', reason: 'SIGN_IN_REQUIRED' }]));

      await order(await user(), [bought]);
      await refresher.refresh();
      const second = await home(null);
      expect(second.sections.map((s: any) => s.section)).toEqual(['POPULAR']);
      expect(second.sections[0].items).toEqual([{ product: expect.objectContaining({ id: bought, price: 50, inStock: true }), reasons: [expect.objectContaining({ code: 'POPULAR' })] }]);
      expect(JSON.stringify(second)).not.toMatch(/score|priority/i);
      expect(plain).toBeTruthy();
    });

    it('leaves out sold-out, archived and switched-off products everywhere', async () => {
      await reset();
      const subject = await product();
      const [good, soldOut, archived, off] = [await product(), await product({ stock: 0 }), await product(), await product({ intelligence: { recommendationEnabled: false } })];
      await prisma.product.update({ where: { id: archived }, data: { status: 'ARCHIVED' } });
      for (const relatedProductId of [good, soldOut, archived, off]) {
        for (const type of ['SIMILAR', 'COMPLEMENTARY'] as const) {
          const [productId, related] = [subject, relatedProductId].sort() as [string, string];
          await prisma.productRelation.create({ data: { id: generateUuidV7(), type, productId, relatedProductId: related, pairKey: `${type}:${productId}:${related}` } as never });
        }
      }
      await order(await user(), [good, soldOut, archived, off]);
      await refresher.refresh();
      expect((await one(null, 'POPULAR')).ids).toEqual([good]);
      expect((await one(null, 'SIMILAR', `?productId=${subject}`)).ids).toEqual([good]);
      expect((await one(null, 'COMPLEMENTARY', `?productId=${subject}`)).ids).toEqual([good]);
      await refused(send(null, 'get', `/recommendations/products/${archived}`), 404);
      await refused(send(null, 'get', `/recommendations/products/${generateUuidV7()}`), 404);
    });
  });

  describe('product page', () => {
    it('separates substitutes, manual complements and other suggestions, without repeating a product', async () => {
      await reset();
      const cream = { category: 'creams', intelligence: { routineStepId: map.step.MOISTURIZER } };
      const subject = await product();
      const [sameBrand, otherPrice, linked, complement, near] = [await product(), await product({ brand: 'B', price: 500 }), await product({ category: 'makeup', brand: 'D', intelligence: { careClass: 'OTHER', routineStepId: null } }), await product({ ...cream, brand: 'C' }), await product({ ...cream })];
      const link = async (type: 'SIMILAR' | 'COMPLEMENTARY', to: string) => {
        const [a, b] = [subject, to].sort() as [string, string];
        await prisma.productRelation.create({ data: { id: generateUuidV7(), type, productId: a, relatedProductId: b, pairKey: `${type}:${a}:${b}` } as never });
      };
      await link('SIMILAR', linked);
      await link('COMPLEMENTARY', complement);
      const page = await forProduct(null, subject);
      const ids = Object.fromEntries(page.sections.map((s: any) => [s.section, s.items.map((i: any) => i.product.id)]));
      // The store's own choice first, then the most alike.
      expect(ids.SIMILAR).toEqual([linked, sameBrand, otherPrice]);
      expect(ids.COMPLEMENTARY).toEqual([complement]);
      expect(ids.ALSO_LIKE).toEqual([near]);
      expect(ids.BOUGHT_TOGETHER).toBeUndefined();
      expect(page.sections.find((s: any) => s.section === 'COMPLEMENTARY').note.code).toBe('NOT_A_COMPATIBILITY_CHECK');
      expect(Object.values(ids).flat()).not.toContain(subject);
      // Same answer every time.
      const again = await forProduct(null, subject);
      expect(again.sections.map((s: any) => s.items)).toEqual(page.sections.map((s: any) => s.items));
      expect((await one(null, 'SIMILAR')).missing).toBe('NOT_ENOUGH_DATA');
    });

    it('never puts products next to each other that an approved rule forbids', async () => {
      await reset();
      const [left, right] = [(await ok(send(admin, 'post', `${pi}/ingredients`, { nameEn: `RC Left ${Date.now()}` }), 201)).id, (await ok(send(admin, 'post', `${pi}/ingredients`, { nameEn: `RC Right ${Date.now()}` }), 201)).id];
      const rule = await ok(send(admin, 'post', `${pi}/compatibility-rules`, { scope: 'SAME_ROUTINE', effect: 'BLOCK', left: { type: 'INGREDIENT', id: left }, right: { type: 'INGREDIENT', id: right }, reasonEn: 'Synthetic', reasonAr: 'تجريبي' }), 201);
      const [subject, blocked, fine] = [await product({ intelligence: { ingredients: [{ ingredientId: left }] } }), await product({ intelligence: { ingredients: [{ ingredientId: right }] } }), await product()];
      for (let i = 0; i < 6; i += 1) await order(await user(), [subject, blocked, fine]);
      for (let i = 0; i < 6; i += 1) await order(await user(), [await product({ intelligence: null, brand: 'D', category: 'other' })]);
      await refresher.refresh();
      expect((await one(null, 'BOUGHT_TOGETHER', `?productId=${subject}`)).ids.sort()).toEqual([blocked, fine].sort());
      await ok(send(admin, 'post', `${pi}/compatibility-rules/${rule.id}/approve`, { expectedVersion: rule.version }));
      expect((await one(null, 'BOUGHT_TOGETHER', `?productId=${subject}`)).ids).toEqual([fine]);
    });
  });

  describe('purchases as evidence', () => {
    it('counts only units that were completed and kept, and repairs the sales counter', async () => {
      await reset();
      const [sold, cancelled, refunded, returned, partly] = await Promise.all(Array.from({ length: 5 }, () => product({ intelligence: null })));
      const who = await user();
      await order(who, [sold!], { quantity: 3 });
      await order(who, [sold!], { status: 'PICKED_UP', quantity: 2 });
      for (const status of ['PENDING', 'CONFIRMED', 'PREPARING', 'CANCELLED']) await order(who, [cancelled!], { status });
      const whole = await order(who, [refunded!]);
      await prisma.refund.create({ data: { id: generateUuidV7(), orderId: whole.id, source: 'RETURN', method: 'CASH_ON_DELIVERY', amount: 10, currency: 'SAR', status: 'SUCCEEDED', reason: 'QA' } as never });
      const after = async (orderRow: Awaited<ReturnType<typeof order>>, status: string, quantity: number, received = false) =>
        prisma.refundRequest.create({
          data: {
            id: generateUuidV7(), orderId: orderRow.id, userId: who.id, status: status as never, reason: 'QA', isFullRefund: false, requestedAmount: 10, currency: 'SAR', method: 'CASH_ON_DELIVERY', ...(received && { returnReceivedAt: new Date() }),
            items: { create: [{ id: generateUuidV7(), orderItemId: orderRow.items[0]!.id, quantity, unitPrice: 10, amount: 10 * quantity }] },
          } as never,
        });
      await after(await order(who, [returned!], { quantity: 2 }), 'REFUNDED', 2);
      const some = await order(who, [partly!], { quantity: 5 });
      await after(some, 'REFUNDED', 2);
      await after(some, 'REJECTED', 1, true);
      await after(some, 'REQUESTED', 1);
      const before = await prisma.product.findUniqueOrThrow({ where: { id: sold! } });
      await refresher.refresh();
      const counts = async () => Promise.all([sold!, cancelled!, refunded!, returned!, partly!].map(async (id) => (await prisma.product.findUniqueOrThrow({ where: { id } })).purchaseCount));
      expect(await counts()).toEqual([5, 0, 0, 0, 3]);
      expect((await prisma.product.findUniqueOrThrow({ where: { id: sold! } })).updatedAt).toEqual(before.updatedAt);
      // The storefront's existing "popularity" order finally means something.
      expect((await ok(send(null, 'get', '/catalog/products?sort=popularity&limit=2'))).items.map((i: any) => i.id)).toEqual([sold, partly]);
      expect((await one(null, 'POPULAR')).ids).toEqual([sold, partly]);
      // Running it again changes nothing; a later refund is corrected.
      await refresher.refresh();
      expect(await counts()).toEqual([5, 0, 0, 0, 3]);
      await after(some, 'REFUNDED', 3);
      await refresher.refresh();
      expect(await counts()).toEqual([5, 0, 0, 0, 0]);
      expect((await one(null, 'POPULAR')).ids).toEqual([sold]);
    });

    it('needs enough orders by enough customers before it says "bought together"', async () => {
      await reset();
      const [a, b, c] = [await product(), await product(), await product()];
      const single = await product({ intelligence: null });
      const shown = async () => (await one(null, 'BOUGHT_TOGETHER', `?productId=${a}`)).ids;
      for (let i = 0; i < 20; i += 1) await order(await user(), [single]);
      const loyal = await user();
      for (let i = 0; i < 8; i += 1) await order(loyal, [a, c]);
      for (let i = 0; i < 4; i += 1) await order(await user(), [a, b]);
      await refresher.refresh();
      expect(await shown()).toEqual([]);
      await order(await user(), [a, b]);
      await refresher.refresh();
      expect(await shown()).toEqual([b]);
      const pair = await prisma.productCopurchase.findUniqueOrThrow({ where: { productId_relatedProductId: { productId: a, relatedProductId: b } } });
      // 5 of the 13 orders with A; 5 x N / (13 x 5) times more often than by chance.
      expect([pair.orderCount, pair.customerCount, Number(pair.confidence)]).toEqual([5, 5, 0.38462]);
      // The thresholds count at once, without a new calculation.
      await saveConfig((config) => { config.boughtTogether = { minOrders: 6, minCustomers: 2, minLift: 1 }; });
      expect(await shown()).toEqual([]);
    });
  });

  describe('events', () => {
    it('stores a visit once, however often it is reported, and nothing for guests or without permission', async () => {
      await reset();
      const id = await product();
      const who = await customer({ answers: null });
      expect(await ok(events(who, view(id), view(id)), 202)).toEqual({ received: 2, stored: 1 });
      await Promise.all(Array.from({ length: 10 }, () => events(who, view(id))));
      expect(await rows(who)).toHaveLength(1);
      // Another half hour is another visit; a report that is too old, in the future or about an unknown product is ignored.
      const at = (ms: number) => ({ occurredAt: new Date(Date.now() - ms).toISOString() });
      expect((await ok(events(who, view(id, at(2 * 3_600_000)), view(id, at(2 * DAY)), view(id, at(-3_600_000)), view(generateUuidV7())), 202)).stored).toBe(1);
      expect((await ok(events(null, view(id)), 202)).stored).toBe(0);
      const [silent, declined] = [await customer({ answers: null, consent: false }), await customer({ answers: null })];
      await allow(declined, false);
      for (const other of [silent, declined]) {
        expect((await ok(events(other, view(id)), 202)).stored).toBe(0);
        expect(await rows(other)).toHaveLength(0);
      }
      // Agreed to a notice that did not mention activity: not enough.
      await prisma.skinPersonalizationConsent.create({ data: { id: generateUuidV7(), userId: silent.id, granted: true, noticeVersion: 'draft-2026-12' } });
      expect((await ok(events(silent, view(id)), 202)).stored).toBe(0);
      expect((await one(silent, 'RECENTLY_VIEWED')).missing).toBe('PERSONALIZATION_OFF');
    });

    it('records and uses nothing about customers who are under 18 or whose age is unknown', async () => {
      await reset();
      const clicked = await product({ intelligence: null, featured: true });
      const bought = await product({ intelligence: null });
      const minors = {
        birthDate: await customer({ answers: null, age: 15 }),
        answer: await customer({ answers: { ageRange: 'UNDER_18', concerns: ['NONE'], allergies: { selection: ['NONE'] } } }),
        unknown: await customer({ answers: null, age: null }),
        // The account's date of birth counts more than the answer.
        contradiction: await customer({ answers: { concerns: ['NONE'] } }),
      };
      await ok(send(minors.contradiction, 'patch', '/users/me', bornYearsAgo(15)));
      const settled = () => new Promise((resolve) => setTimeout(resolve, 300));
      for (const [name, who] of Object.entries(minors)) {
        expect(await ok(send(who, 'get', '/skin-profile/privacy')), name).toMatchObject({ personalization: { status: 'GRANTED' }, activity: 'AGE_RESTRICTED' });
        const page = await home(who);
        // They agreed, so the permission is on. What is missing is an adult's age.
        expect(page).toMatchObject({ personalization: 'ON', activity: 'AGE_RESTRICTED' });
        const { contextId } = page.sections[0];
        // Seeing and clicking a section is counted for the section, without the customer.
        expect((await ok(events(who, view(clicked), { type: 'IMPRESSION', contextId }, { type: 'CLICK', contextId, productId: clicked }), 202)).stored).toBe(2);
        await ok(send(who, 'post', '/cart/items', { productId: clicked, quantity: 1 }));
        await settled();
        expect((await send(who, 'put', `/recommendations/feedback/${clicked}`)).body).toMatchObject({ error: { details: { reason: 'AGE_RESTRICTED' } } });
        await order(who, [bought]);
        expect(await rows(who), name).toEqual([]);
        for (const section of ['RECENTLY_VIEWED', 'BUY_AGAIN']) expect((await one(who, section)).missing).toBe('PERSONALIZATION_OFF');
        // Nothing they did leads to a personal suggestion. The shop itself works as for everyone.
        expect((await one(who, 'FOR_YOU')).view.personalized).toBe(false);
      }
    });

    it('forgets what was recorded as soon as the age no longer allows it', async () => {
      await reset();
      const id = await product();
      const recorded = async () => {
        const who = await customer({ answers: null });
        await ok(events(who, view(id)), 202);
        expect(await rows(who)).toHaveLength(1);
        return who;
      };
      const young = await recorded();
      await ok(send(young, 'patch', '/users/me', bornYearsAgo(15)));
      expect(await rows(young)).toHaveLength(0);

      const removed = await recorded();
      await ok(send(removed, 'patch', '/users/me', { dateOfBirth: null }));
      expect(await rows(removed)).toHaveLength(0);

      // Another change of the account keeps it, and so do answers that say the customer is an adult.
      const adult = await recorded();
      await ok(send(adult, 'patch', '/users/me', { fullName: 'QA Adult' }));
      await profile(adult);
      await ok(send(adult, 'patch', '/users/me', { dateOfBirth: null }));
      expect(await rows(adult)).toHaveLength(1);
      await profile(adult, { ageRange: 'UNDER_18', concerns: ['NONE'] });
      expect(await rows(adult)).toHaveLength(0);

      const withoutProfile = await customer();
      await ok(events(withoutProfile, view(id)), 202);
      await ok(send(withoutProfile, 'delete', '/skin-profile'));
      expect(await rows(withoutProfile)).toHaveLength(0);
    });

    it('needs a new permission from customers of the older form, except for the list they always had', async () => {
      await reset();
      const id = await product();
      const who = await user();
      await ok(send(who, 'post', '/skin-profile', { skinTypeId: map.type.OILY, concernIds: [map.concern.ACNE], beautyGoalIds: [map.goal.HYDRATION], ageRange: 'AGE_25_35', productPreference: 'NATURAL' }), 201);
      expect(await ok(send(who, 'get', '/skin-profile/privacy'))).toMatchObject({ personalization: { status: 'NOT_SET' }, activity: 'NOT_ALLOWED' });
      const page = await home(who);
      expect(page).toMatchObject({ personalization: 'OFF', activity: 'NOT_ALLOWED' });
      expect(page.sections.every((s: any) => !s.personalized)).toBe(true);
      expect((await ok(events(who, view(id)), 202)).stored).toBe(0);
      expect(await ok(send(who, 'get', '/recommendations'))).toMatchObject({ basedOn: { skinProfile: true } });

      await allow(who);
      expect(await home(who)).toMatchObject({ personalization: 'ON', activity: 'ALLOWED' });
      await allow(who, false);
      expect(await home(who)).toMatchObject({ personalization: 'OFF', activity: 'NOT_ALLOWED' });
      expect(await ok(send(who, 'get', '/recommendations'))).toMatchObject({ basedOn: { skinProfile: false }, items: [] });
    });

    it('refuses what only the server may say, private fields and too many requests', async () => {
      const id = await product();
      const who = await customer({ answers: null });
      for (const bad of [{ type: 'PURCHASE', productId: id }, { type: 'CART_ADD', productId: id }, view(id, { searchTerm: 'acne' }), view(id, { userId: admin.id }), view('x')]) await refused(events(who, bad), 422);
      await refused(events(who, ...Array.from({ length: 51 }, () => view(id))), 422);
      await refused(sendTo(app, { id: 'x', token: 'invalid' }, 'post', '/recommendations/events', { events: [view(id)] }), 401);
      const statuses = (await Promise.all(Array.from({ length: 65 }, () => events(who, view(id))))).map((r) => r.status);
      expect(statuses.filter((s) => s === 202)).toHaveLength(60);
      expect(statuses.filter((s) => s === 429)).toHaveLength(5);
    });

    it('accepts impressions and clicks only for what was really shown, to the same viewer, once', async () => {
      await reset();
      const [a, b] = [await product({ intelligence: null, featured: true }), await product({ intelligence: null })];
      const [who, other] = [await customer({ answers: null }), await customer({ answers: null })];
      const { contextId } = (await home(who)).sections[0];
      const shown = { type: 'IMPRESSION', contextId };
      const click = { type: 'CLICK', contextId, productId: a };
      expect((await ok(events(who, shown, click), 202)).stored).toBe(2);
      expect((await ok(events(who, shown, click, shown), 202)).stored).toBe(0);
      // Not in the section, someone else's, a guest's, or changed.
      for (const [viewerOf, event] of [[who, { ...click, productId: b }], [other, shown], [null, shown], [who, { ...shown, contextId: `${contextId.slice(0, -2)}AA` }]] as const) {
        expect((await ok(events(viewerOf, event), 202)).stored).toBe(0);
      }
      // A guest is counted without anything that points to a person.
      const guest = (await home(null)).sections[0].contextId;
      expect((await ok(events(null, { type: 'IMPRESSION', contextId: guest }), 202)).stored).toBe(1);
      expect(await prisma.recommendationEvent.findFirst({ where: { userId: null }, orderBy: { createdAt: 'desc' } })).toMatchObject({ type: 'IMPRESSION', productId: null });
      // Without permission a customer is counted the same way.
      const silent = await customer({ answers: null, consent: false });
      expect((await ok(events(silent, { type: 'IMPRESSION', contextId: (await home(silent)).sections[0].contextId }), 202)).stored).toBe(1);
      expect(await rows(silent)).toHaveLength(0);
    });

    it('counts a cart addition and an order after a click, once, and never fails the cart', async () => {
      await reset();
      await prisma.recommendationEvent.deleteMany();
      const [a, b] = [await product({ intelligence: null, featured: true }), await product({ intelligence: null })];
      const who = await customer({ answers: null });
      const { contextId } = (await home(who)).sections[0];
      await ok(events(who, { type: 'IMPRESSION', contextId }, { type: 'CLICK', contextId, productId: a }), 202);
      const settled = () => new Promise((resolve) => setTimeout(resolve, 300));
      for (const productId of [a, b, a]) await ok(send(who, 'post', '/cart/items', { productId, quantity: 1 }), 200);
      await settled();
      expect((await rows(who, 'CART_ADD')).map((r) => [r.productId, r.section])).toEqual([[a, 'FOR_YOU']]);
      await order(who, [a, b], { at: new Date(Date.now() + 60_000), quantity: 4 });
      await order(who, [a], { at: new Date(Date.now() + 60_000), status: 'PENDING' });
      await prisma.recommendationMetricDaily.deleteMany();
      await refresher.refresh();
      const metrics = () => prisma.recommendationMetricDaily.findMany({ where: { productId: a }, select: { section: true, impressions: true, clicks: true, cartAdds: true, purchases: true } });
      expect(await metrics()).toEqual([{ section: 'FOR_YOU', impressions: 1, clicks: 1, cartAdds: 1, purchases: 1 }]);
      await refresher.refresh();
      expect(await metrics()).toHaveLength(1);
      const status = await ok(send(viewer, 'get', '/admin/recommendations/status'));
      expect(status).toMatchObject({ released: true, refresh: { lastRefreshAt: expect.any(String) }, usage: { days: 30, purchaseAttributionDays: 7 } });
      expect(status.usage.sections.find((s: any) => s.section === 'FOR_YOU')).toMatchObject({ clicks: 1, cartAdds: 1, purchases: 1 });
    });
  });

  describe('personal sections', () => {
    it('ranks approved products that fit the answers and explains why', async () => {
      await reset();
      const fits = [await product(), await product({ brand: 'B' }), await product({ brand: 'C' })];
      const refusedOnes = {
        otherType: await product({ intelligence: { skinTypeIds: [map.type.DRY] } }),
        allergic: await product({ intelligence: { ingredients: [...base, { ingredientId: allergen }] } }),
        unapproved: await product({ approve: false }),
        noData: await product({ intelligence: null }),
        soldOut: await product({ stock: 0 }),
        partial: await product({ intelligence: { ingredientsDeclaration: 'PARTIAL', routineEnabled: false } }).catch(() => ''),
      };
      const who = await customer({ answers: { allergies: { selection: ['KNOWN'], ingredientIds: [allergen] } } });
      const page = await home(who);
      expect(page.personalization).toBe('ON');
      const [forYou] = page.sections;
      expect(forYou).toMatchObject({ section: 'FOR_YOU', basis: 'PERSONAL', personalized: true, titleEn: 'Recommended for you', titleAr: 'مقترح لك', note: { code: 'NOT_MEDICAL_ADVICE' } });
      expect(forYou.items.map((i: any) => i.product.id).sort()).toEqual([...fits].sort());
      expect(forYou.items[0].reasons.map((r: any) => r.code)).toEqual(['MATCHES_SKIN_TYPE', 'SUPPORTS_CONCERN']);
      for (const id of Object.values(refusedOnes)) expect(forYou.items.map((i: any) => i.product.id)).not.toContain(id);
      expect(JSON.stringify(page)).not.toMatch(/"score"|signals|priority/i);
      // Same customer, same moment, same order.
      expect((await home(who)).sections[0].items).toEqual(forYou.items);

      // An allergy nobody can check: nothing is chosen from the answers.
      const unsure = await customer({ answers: { allergies: { selection: ['NOT_SURE'] } } });
      expect((await one(unsure, 'FOR_YOU')).view?.personalized ?? false).toBe(false);
    });

    it('chooses nothing for a customer under 18 or of unknown age, in any list, and still hides what they are allergic to', async () => {
      await reset();
      const fits = [await product({ featured: true }), await product({ brand: 'B', featured: true }), await product({ brand: 'C', category: 'creams', featured: true })];
      const harmful = await product({ brand: 'D', category: 'creams', featured: true, intelligence: { ingredients: [...base, { ingredientId: allergen }] } });
      const answers = { concerns: ['NONE'], goals: [map.goal.HYDRATION], allergies: { selection: ['KNOWN'], ingredientIds: [allergen] } };
      const legacyForm = (over: object) => ({ skinTypeId: map.type.OILY, concernIds: [map.concern.ACNE], beautyGoalIds: [map.goal.HYDRATION], ageRange: 'AGE_25_35', productPreference: 'NATURAL', ...over });
      const older = await user();
      await ok(send(older, 'post', '/skin-profile', legacyForm({})), 201);
      await ok(send(older, 'patch', '/users/me', bornYearsAgo(15)));
      const born = await customer({ answers });
      await ok(send(born, 'patch', '/users/me', bornYearsAgo(15)));
      const restricted = { answered: await customer({ answers: { ...answers, ageRange: 'UNDER_18' } }), born, older };

      for (const [name, who] of Object.entries(restricted)) {
        for (const query of ['', '?limit=50', '?category=x', '?brand=x']) expect(await ok(send(who, 'get', `/recommendations${query}`)), name).toMatchObject({ items: [], basedOn: { skinProfile: false, skinAnalysis: false }, pagination: { total: 0 } });
        for (const page of [await home(who), await forProduct(who, fits[0]!)]) {
          expect(page.sections.length, name).toBeGreaterThan(0);
          for (const section of page.sections) expect(section, name).toMatchObject({ personalized: false, basis: expect.stringMatching(/^(SALES|FEATURED|NEWEST|PRODUCT)$/) });
          expect(JSON.stringify(page), name).not.toMatch(/MATCHES_SKIN_TYPE|SUPPORTS_CONCERN|SUPPORTS_GOAL/);
        }
        for (const section of ['COMPLETE_ROUTINE', 'ROUTINE_PRODUCTS', 'RECENTLY_VIEWED', 'BUY_AGAIN']) expect((await one(who, section)).missing, `${name} ${section}`).toBe('PERSONALIZATION_OFF');
      }
      for (const who of [restricted.answered, restricted.born]) {
        const { ids } = await one(who, 'FOR_YOU');
        expect(ids).toEqual(expect.arrayContaining(fits));
        expect(ids).not.toContain(harmful);
      }
      // The general list of a guest shows it: the store sells it.
      expect((await one(null, 'FOR_YOU')).ids).toContain(harmful);

      // Growing up is enough: the same answers count again.
      await ok(send(born, 'patch', '/users/me', bornYearsAgo(30)));
      expect((await one(born, 'FOR_YOU')).view.personalized).toBe(true);
      expect((await ok(send(born, 'get', '/recommendations'))).basedOn.skinProfile).toBe(true);
    });

    it('answers for every combination of answers a customer can give', async () => {
      await reset();
      const fits = [await product(), await product({ brand: 'B' }), await product({ brand: 'C' })];
      for (const skinType of [map.type.OILY!, 'NOT_SURE']) {
        for (const concerns of [['NONE'], [map.concern.ACNE!]]) {
          for (const goals of [undefined, [map.goal.HYDRATION!]]) {
            const who = await customer({ answers: { skinType, concerns, ...(goals && { goals }) } });
            const { view } = await one(who, 'FOR_YOU');
            // Only a skin type, a concern or a goal says something about what suits the customer.
            const known = skinType !== 'NOT_SURE';
            expect(view?.personalized ?? false, `${skinType} ${concerns} ${goals}`).toBe(known);
            if (known) expect(view.items.map((i: any) => i.product.id).sort()).toEqual([...fits].sort());
          }
        }
      }
    });

    it('learns from activity, and a product already bought, in the cart or dismissed is not suggested again', async () => {
      await reset();
      const makeup = { category: 'makeup', intelligence: { careClass: 'OTHER', routineStepId: null, skinTypeIds: [], skinConcernIds: [], ingredientsDeclaration: 'COMPLETE' } };
      const seen = await product({ ...makeup, brand: 'A' });
      const more = [await product({ ...makeup, brand: 'A' }), await product({ ...makeup, brand: 'B' }), await product({ ...makeup, brand: 'C' }), await product({ ...makeup, brand: 'D' })];
      const unrelated = await product({ intelligence: { careClass: 'HAIR_CARE', routineStepId: null, skinTypeIds: [], skinConcernIds: [] }, category: 'other', brand: 'D' });
      const who = await customer({ answers: null });
      expect((await one(who, 'FOR_YOU')).view.personalized).toBe(false);
      await order(who, [seen]);
      const first = await one(who, 'FOR_YOU');
      expect(first.view).toMatchObject({ basis: 'PERSONAL', personalized: true });
      expect(first.ids).toHaveLength(4);
      expect(first.ids[0]).toBe(more[0]);
      expect(first.ids).not.toContain(seen);
      expect(first.ids).not.toContain(unrelated);
      expect(first.view.items[0].reasons.map((r: any) => r.code)).toEqual(['SIMILAR_TO_INTEREST', 'CATEGORY_INTEREST', 'BRAND_INTEREST']);

      await ok(send(who, 'put', `/recommendations/feedback/${more[0]}`));
      expect((await one(who, 'FOR_YOU')).ids).toEqual(expect.not.arrayContaining([more[0]]));
      // Dismissed here, but still in the shop for the same customer and for everyone else.
      expect((await ok(send(who, 'get', '/catalog/products?limit=50'))).items.map((i: any) => i.id)).toContain(more[0]);
      await ok(send(who, 'delete', `/recommendations/feedback/${more[0]}`));
      expect((await one(who, 'FOR_YOU')).ids).toContain(more[0]);
      await ok(send(who, 'post', '/cart/items', { productId: more[1], quantity: 1 }), 200);
      expect((await one(who, 'FOR_YOU')).ids).not.toContain(more[1]);
    });

    it('keeps each customer’s lists to themselves: recently viewed and buy again', async () => {
      await reset();
      const [a, b, c, soldOut, bad] = [await product(), await product(), await product(), await product({ stock: 0 }), await product()];
      const [who, other] = [await customer({ answers: null }), await customer({ answers: null })];
      const at = (minutes: number) => ({ occurredAt: new Date(Date.now() - minutes * 60_000).toISOString() });
      await ok(events(who, view(a, at(200)), view(b, at(100)), view(a, at(10))), 202);
      await order(who, [b, soldOut, bad], { at: daysAgo(40) });
      await order(who, [c], { at: daysAgo(3) });
      const rated = (await prisma.orderItem.findFirstOrThrow({ where: { productId: bad } })).id;
      await prisma.productReview.create({ data: { id: generateUuidV7(), productId: bad, userId: who.id, orderItemId: rated, rating: 1 } as never });
      expect((await one(who, 'RECENTLY_VIEWED')).ids).toEqual([a, b]);
      expect((await one(who, 'BUY_AGAIN')).ids).toEqual([c, b]);
      expect((await one(other, 'RECENTLY_VIEWED')).missing).toBe('NOT_ENOUGH_DATA');
      expect((await one(other, 'BUY_AGAIN')).missing).toBe('NOT_ENOUGH_DATA');
      expect(JSON.stringify(await home(who))).not.toMatch(/run(ning)? out|used up|due/i);
    });

    it('shows the current routine and what is missing from it, never one that must be reviewed', async () => {
      await reset();
      const daily = (step: string, category = 'creams') => product({ category, intelligence: { routineStepId: map.step[step], skinTypeIds: Object.values(map.type), useEvening: step !== 'SUNSCREEN' } });
      const rule = await prisma.compatibilityRule.count({ where: { effect: 'ALLOW', status: 'APPROVED' } as never });
      if (rule === 0) {
        const extra = (await ok(send(admin, 'post', `${pi}/ingredients`, { nameEn: `RC Extra ${Date.now()}` }), 201)).id;
        base = [...base, { ingredientId: extra }];
        const allowRule = await ok(send(admin, 'post', `${pi}/compatibility-rules`, { scope: 'SAME_ROUTINE', effect: 'ALLOW', left: { type: 'INGREDIENT', id: base[0]!.ingredientId }, right: { type: 'INGREDIENT', id: extra }, reasonEn: 'Synthetic', reasonAr: 'تجريبي' }), 201);
        await ok(send(admin, 'post', `${pi}/compatibility-rules/${allowRule.id}/approve`, { expectedVersion: allowRule.version }));
      }
      const [cleanser, cream, sunscreen] = [await daily('CLEANSER'), await daily('MOISTURIZER'), await daily('SUNSCREEN')];
      const who = await customer({ answers: { routineComplexity: 'BASIC' } });
      expect((await one(who, 'COMPLETE_ROUTINE')).missing).toBe('NOT_ENOUGH_DATA');
      await ok(send(who, 'post', '/routines', {}), 201);
      await ok(send(who, 'put', `/skin-profile/owned-products/${cream}`, {}));
      expect((await one(who, 'ROUTINE_PRODUCTS')).ids).toEqual([cleanser, cream, sunscreen]);
      const missing = await one(who, 'COMPLETE_ROUTINE');
      expect(missing.ids).toEqual([cleanser, sunscreen]);
      expect(missing.view).toMatchObject({ basis: 'OWN_ROUTINE', items: [{ isOwned: false, reasons: [{ code: 'IN_YOUR_ROUTINE' }] }, {}] });
      await ok(send(who, 'post', '/cart/items', { productId: cleanser, quantity: 1 }), 200);
      expect((await one(who, 'COMPLETE_ROUTINE')).ids).toEqual([sunscreen]);

      await prisma.product.update({ where: { id: sunscreen }, data: { status: 'ARCHIVED' } });
      expect((await one(who, 'ROUTINE_PRODUCTS')).missing).toBe('NOT_ENOUGH_DATA');
      const withoutRoutines = build({ SKIN_ROUTINE_ENABLED: false }, new JobQueue(prisma, { paused: () => true }));
      expect((await ok(sendTo(withoutRoutines, who, 'get', '/recommendations/sections/ROUTINE_PRODUCTS'))).omitted).toEqual([{ section: 'ROUTINE_PRODUCTS', reason: 'FEATURE_NOT_AVAILABLE' }]);
    });
  });

  describe('privacy and release', () => {
    const filled = async () => {
      const who = await customer();
      const id = await product();
      await ok(events(who, view(id)), 202);
      await ok(send(who, 'put', `/recommendations/feedback/${id}`));
      expect(await rows(who)).toHaveLength(2);
      return { who, id };
    };

    it('forgets the activity when it is withdrawn, cleared, or the skin data or account is deleted', async () => {
      const [withdrawn, cleared, erased, gone, other] = [await filled(), await filled(), await filled(), await filled(), await filled()];
      await allow(withdrawn.who, false);
      await ok(send(cleared.who, 'delete', '/recommendations/history'));
      await ok(send(erased.who, 'delete', '/skin-profile/data'));
      await ok(send(gone.who, 'delete', '/users/me'));
      for (const { who } of [withdrawn, cleared, erased, gone]) expect(await rows(who)).toHaveLength(0);
      expect(await rows(other.who)).toHaveLength(2);
      const after = await home(withdrawn.who);
      expect(after.personalization).toBe('OFF');
      expect(after.sections.every((s: any) => !s.personalized)).toBe(true);
      await refused(send(withdrawn.who, 'put', `/recommendations/feedback/${withdrawn.id}`), 409, 'PERSONALIZATION_NOT_ALLOWED');
      // Clearing keeps the permission.
      expect((await ok(events(cleared.who, view(cleared.id)), 202)).stored).toBe(1);
    });

    it('stores nothing after a withdrawal or deletion that races with it (20 trials)', async () => {
      const ids = await Promise.all([product(), product(), product()]);
      for (let trial = 0; trial < 20; trial += 1) {
        const who = await customer({ answers: null });
        const end = [() => send(who, 'put', '/skin-profile/privacy', { granted: false, noticeVersion: NOTICE_VERSION }), () => send(who, 'delete', '/users/me')][trial % 2]!;
        const results = await Promise.all([events(who, ...ids.map((id) => view(id))), send(who, 'put', `/recommendations/feedback/${ids[0]}`), end(), events(who, ...ids.map((id) => view(id, { source: 'SEARCH' })))]);
        expect(results.every((r) => r.status < 500), JSON.stringify(results.map((r) => [r.status, r.body.message]))).toBe(true);
        expect(await rows(who), `trial ${trial}`).toHaveLength(0);
      }
    });

    it('records and personalises nothing while the feature is not released; general sections keep working', async () => {
      await reset();
      const bought = await product();
      await order(await user(), [bought]);
      await refresher.refresh();
      const who = await customer();
      const off = build({ PERSONALIZED_RECOMMENDATIONS_ENABLED: false }, new JobQueue(prisma, { paused: () => true }));
      expect(await ok(sendTo(off, null, 'get', '/features'))).toEqual({ skinRoutine: true, personalizedRecommendations: false });
      const page = await ok(sendTo(off, who, 'get', '/recommendations/home'));
      expect(page).toMatchObject({ personalization: 'NOT_AVAILABLE', sections: [{ section: 'POPULAR', personalized: false }] });
      await refused(sendTo(off, who, 'post', '/recommendations/events', { events: [view(bought)] }), 403, 'FEATURE_NOT_AVAILABLE');
      await refused(sendTo(off, who, 'put', `/recommendations/feedback/${bought}`), 403, 'FEATURE_NOT_AVAILABLE');
      await ok(sendTo(off, who, 'post', '/cart/items', { productId: bought, quantity: 1 }), 200);
      await ok(sendTo(off, who, 'delete', '/recommendations/history'));
      expect(await rows(who)).toHaveLength(0);
    });

    it('deletes old events only when that is switched on', async () => {
      const { who, id } = await filled();
      const old = generateUuidV7();
      await prisma.recommendationEvent.create({ data: { id: old, userId: who.id, type: 'PRODUCT_VIEW', productId: id, occurredAt: daysAgo(181) } });
      await refresher.refresh();
      expect(await prisma.recommendationEvent.count({ where: { id: old } })).toBe(1);
      expect((await one(who, 'RECENTLY_VIEWED')).ids).toEqual([id]);
      await saveConfig((config) => { config.retention.deleteExpired = true; });
      await refresher.refresh();
      expect(await prisma.recommendationEvent.count({ where: { id: old } })).toBe(0);
      expect(await rows(who)).toHaveLength(2);
      await reset();
    });
  });

  describe('administration', () => {
    const path = '/admin/recommendations';

    it('saves valid settings once, with the change in the audit log, and refuses everyone without permission', async () => {
      await reset();
      const state = await ok(send(viewer, 'get', `${path}/settings`));
      expect(state).toMatchObject({ version: 0, config: DEFAULT_CONFIG, limits: { maxPriorityWeight: 10 } });
      const config = { ...DEFAULT_CONFIG, sections: { ...DEFAULT_CONFIG.sections, POPULAR: false } };
      const saves = await Promise.all(Array.from({ length: 5 }, () => send(admin, 'put', `${path}/settings`, { expectedVersion: 0, config })));
      expect(saves.map((r) => r.status).sort()).toEqual([200, 409, 409, 409, 409]);
      const next = await Promise.all(Array.from({ length: 5 }, () => send(admin, 'put', `${path}/settings`, { expectedVersion: 1, config })));
      expect(next.map((r) => r.status).sort()).toEqual([200, 409, 409, 409, 409]);
      const [log] = await prisma.adminAuditLog.findMany({ where: { action: 'RECOMMENDATION_SETTINGS_UPDATED', adminId: admin.id }, orderBy: { createdAt: 'desc' } });
      expect(log).toMatchObject({ entityId: 'recommendation_settings', oldValue: { version: 1 }, newValue: { version: 2 } });
      expect((await one(null, 'POPULAR')).missing).toBe('SECTION_DISABLED');
      await refused(send(admin, 'put', `${path}/settings`, { expectedVersion: 2, config: { ...config, weights: { profile: 0, similarity: 0, behaviour: 0, popularity: 10, priority: 90 } } }), 422);
      await refused(send(viewer, 'put', `${path}/settings`, { expectedVersion: 2, config }), 403);
      await refused(send(viewer, 'post', `${path}/refresh`), 403);
      const productAdmin = await user('ADMIN', ['PRODUCTS_VIEW']);
      for (const route of ['settings', 'status']) await refused(send(productAdmin, 'get', `${path}/${route}`), 403);
      await refused(send(await user(), 'get', `${path}/settings`), 403);
      await refused(send(null, 'get', `${path}/settings`), 401);
      await reset();
    });

    it('tries the ranking with a made-up customer and stores nothing', async () => {
      await reset();
      const [best, promoted, third] = [await product({ intelligence: { beautyGoalIds: [map.goal.HYDRATION] } }), await product({ brand: 'B', intelligence: { adminPriority: 100, skinConcernIds: [], beautyGoalIds: [map.goal.HYDRATION] } }), await product({ brand: 'C', category: 'creams' })];
      const wrong = await product({ intelligence: { sensitiveSkin: 'NOT_SUITABLE' } });
      const count = await prisma.recommendationEvent.count();
      const body = { profile: { ageRange: 'AGE_25_35', skinTypeId: map.type.OILY, sensitivity: 'HIGH', concernIds: [map.concern.ACNE], goalIds: [map.goal.HYDRATION] } };
      const preview = await ok(send(viewer, 'post', `${path}/preview`, body));
      expect(preview.weights).toEqual({ profile: 70, similarity: 0, behaviour: 0, popularity: 20, priority: 10 });
      // The highest admin priority adds at most 10 points: not enough to pass a product that fits a concern better.
      expect(preview.candidates.map((c: any) => c.product.id)).toEqual([best, third, promoted]);
      expect(preview.candidates[2].signals.priority).toBe(1);
      expect(preview.excluded).toEqual([{ product: expect.objectContaining({ id: wrong }), reasons: ['NOT_FOR_SENSITIVE_SKIN'] }]);
      expect(preview.result).toMatchObject({ basis: 'PERSONAL', personalized: true });
      const guest = await ok(send(viewer, 'post', `${path}/preview`, {}));
      expect(guest).toMatchObject({ candidateCount: 0, result: { personalized: false } });
      const active = await ok(send(viewer, 'post', `${path}/preview`, { activity: { viewed: [], wishlisted: [best], purchased: [], notInterested: [third] } }));
      expect(active.candidates.map((c: any) => c.product.id)).not.toContain(third);
      await refused(send(viewer, 'post', `${path}/preview`, { ...body, userId: admin.id }), 422);
      expect(await prisma.recommendationEvent.count()).toBe(count);
    });

    it('answers for a guest, a declined and a new customer without anything personal, and leaves no trace', async () => {
      await reset();
      const seen = await product();
      const tables = async () => Promise.all([prisma.recommendationEvent.count(), prisma.userProfile.count(), prisma.backgroundJob.count(), prisma.skinIntelligenceCounter.count(), prisma.adminAuditLog.count()]);
      await app.locals.counters.flush();
      const before = await tables();
      const made = { ageRange: 'AGE_25_35', skinTypeId: map.type.OILY, sensitivity: 'LOW', concernIds: [map.concern.ACNE] };
      const activity = { viewed: [seen], wishlisted: [], purchased: [], notInterested: [] };
      const attempt = (body: object) => ok(send(viewer, 'post', `${path}/preview`, body));
      const guest = await attempt({ viewer: 'GUEST', profile: made, activity });
      expect(guest).toMatchObject({ synthetic: true, viewer: { state: 'SIGN_IN', profileUsed: false, activityUsed: false }, candidateCount: 0, missing: expect.arrayContaining(['NOT_SIGNED_IN']) });
      expect(guest.result?.personalized ?? false).toBe(false);
      const declined = await attempt({ profile: { ...made, personalization: 'DECLINED' }, activity });
      expect(declined).toMatchObject({ viewer: { state: 'OFF', profileUsed: false, activityUsed: false }, candidateCount: 0, missing: expect.arrayContaining(['PERMISSION_DECLINED']) });
      expect(declined.result?.personalized ?? false).toBe(false);
      for (const ageRange of ['UNDER_18', null]) {
        const young = await attempt({ profile: { ...made, ageRange }, activity });
        expect(young, String(ageRange)).toMatchObject({ viewer: { state: 'ON', profileUsed: false, activityUsed: false }, candidateCount: 0, missing: expect.arrayContaining(['AGE_RESTRICTED']) });
        expect(young.result?.personalized ?? false).toBe(false);
      }
      expect((await attempt({ profile: null })).missing).toEqual(expect.arrayContaining(['NO_PROFILE', 'NO_ACTIVITY']));
      expect((await attempt({ profile: { ...made, allergiesUnknown: true } })).missing).toContain('ALLERGIES_UNKNOWN');
      const saved = await ok(send(viewer, 'get', `${path}/settings`));
      expect((await attempt({ profile: made })).settingsVersion).toBe(saved.version);
      expect((await attempt({ profile: made, config: saved.config })).settingsVersion).toBeNull();
      await app.locals.counters.flush();
      expect(await tables()).toEqual(before);
    });

    it('refreshes on request through one job, which plans its own next run', async () => {
      await Promise.all([refresher.ensureScheduled(), refresher.ensureScheduled()]);
      await ok(send(admin, 'post', `${path}/refresh`));
      await jobs.whenIdle();
      const all = await prisma.backgroundJob.findMany({ where: { type: 'RECOMMENDATION_REFRESH' } });
      expect(all).toHaveLength(1);
      expect(all[0]).toMatchObject({ status: 'PENDING', attempts: 0, lastError: null });
      expect(all[0]!.runAt.getTime()).toBeGreaterThan(Date.now() + 5 * 3_600_000);
      await prisma.backgroundJob.updateMany({ where: { type: 'RECOMMENDATION_REFRESH' }, data: { status: 'PROCESSING', lockedUntil: new Date(Date.now() + 60_000) } });
      await refused(send(admin, 'post', `${path}/refresh`), 409, 'ALREADY_RUNNING');
      await prisma.backgroundJob.updateMany({ where: { type: 'RECOMMENDATION_REFRESH' }, data: { status: 'PENDING', lockedUntil: null } });
    });
  });
});
