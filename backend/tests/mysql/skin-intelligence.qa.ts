/** Dashboard analytics and operations against a REAL MySQL 8 (isolated QA container). Everything here is synthetic. */
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateAccessToken } from '@/common/utils/jwt.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env, type Env } from '@/config/env.js';
import { prisma } from '@/database/prisma.js';
import type { InbucoCatalogSource } from '@/modules/erp/inbuco.client.js';
import { JobQueue, JobType } from '@/modules/jobs/job-queue.js';
import type { RecommendationRefreshService } from '@/modules/recommendations/refresh.service.js';
import { OperationalCounters } from '@/modules/skin-intelligence/counters.js';
import { NOTICE_VERSION } from '@/modules/skin-questionnaire/questionnaire.catalogue.js';

import { seedBeautyGoals } from '../../prisma/seeds/beautyGoals.seed.js';
import { seedPermissions } from '../../prisma/seeds/permissions.seed.js';
import { seedSkinConcerns } from '../../prisma/seeds/skinConcerns.seed.js';
import { seedSkinTypes } from '../../prisma/seeds/skinTypes.seed.js';

type Method = 'get' | 'post' | 'patch' | 'put';
interface Actor { id: string; token: string }
/* eslint-disable @typescript-eslint/no-explicit-any -- response bodies are asserted field by field */

const DAY = 86_400_000;
const today = new Date().toISOString().slice(0, 10);
const dayBefore = (days: number) => new Date(Date.parse(today) - days * DAY).toISOString().slice(0, 10);
/** Noon (UTC) some days ago, so that no test depends on the hour it runs. */
const noon = (days: number, minutes = 0) => new Date(Date.parse(`${dayBefore(days)}T12:00:00Z`) + minutes * 60_000);
const base = '/admin/skin-intelligence';
const pi = '/admin/product-intelligence';

describe('real MySQL: skin intelligence dashboard', () => {
  let app: ReturnType<typeof createApp>;
  let jobs: JobQueue;
  let refresher: RecommendationRefreshService;
  const map: Record<'type' | 'concern' | 'step', Record<string, string>> = { type: {}, concern: {}, step: {} };
  let owner: Actor;
  let ingredient: string;

  /** A second app needs its own queue: it would replace the job handlers of the first. */
  const build = (over: Partial<Env> = {}, queue = jobs) => createApp({ config: { ...env, ...over }, appInfo, prisma, jobs: queue, orderIntegration: { async confirm() {}, async ensureShipment() {} }, erpSource: {} as InbucoCatalogSource });
  const send = (who: Actor | null, method: Method, path: string, body?: object, target = app) => {
    const req = request(target)[method](`/api/v1${path}`);
    if (who) req.set({ Authorization: `Bearer ${who.token}` });
    return body ? req.send(body) : req;
  };
  const ok = async (pending: PromiseLike<request.Response>, status = 200) => {
    const res = await pending;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body.data;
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

  let counter = 0;
  async function product(name = 'Synthetic', status: 'ACTIVE' | 'ARCHIVED' = 'ACTIVE') {
    const id = generateUuidV7();
    counter += 1;
    await prisma.product.create({ data: { id, erpExternalId: `si-${id}`, sku: `SI-${counter}`, name, nameEn: name, slug: `si-${id}`, regularPrice: 50, status, inventory: { create: { erpAvailable: 10 } } } });
    return id;
  }
  const versionOf = async (id: string) => (await ok(send(owner, 'get', `${pi}/products/${id}`))).review.version as number;
  const edit = async (id: string, changes: object) => ok(send(owner, 'patch', `${pi}/products/${id}`, { expectedVersion: await versionOf(id), changes }));
  const move = async (id: string, action: string, body: object = {}) => ok(send(owner, 'post', `${pi}/products/${id}/${action}`, { expectedVersion: await versionOf(id), ...body }));
  const complete = () => ({
    careClass: 'FACE_SKINCARE', routineStepId: map.step.SERUM, useMorning: true, useEvening: true, usageFrequency: 'DAILY', instructionsAr: 'نص تجريبي', instructionsEn: 'How to use',
    ingredientsDeclaration: 'COMPLETE', ingredients: [{ ingredientId: ingredient }], allergenDeclaration: 'NONE_DECLARED', sensitiveSkin: 'SUITABLE', generalCare: 'SUITABLE', restrictionStatus: 'NONE',
    skinTypeIds: [map.type.OILY], skinConcernIds: [map.concern.ACNE], beautyGoalIds: [], routineEnabled: true,
  });
  async function approved(name?: string) {
    const id = await product(name);
    await edit(id, complete());
    await move(id, 'submit');
    await move(id, 'approve');
    return id;
  }

  type EventType = 'IMPRESSION' | 'CLICK' | 'CART_ADD' | 'NOT_INTERESTED';
  const event = (type: EventType, at: Date, over: { userId?: string; productId?: string; productIds?: string[]; section?: string; contextId?: string; personal?: boolean | null } = {}) =>
    prisma.recommendationEvent.create({ data: { id: generateUuidV7(), type, occurredAt: at, ...over } as never });
  async function order(userId: string, lines: Array<{ productId: string; quantity: number; price: number }>, at: Date, status = 'DELIVERED') {
    const id = generateUuidV7();
    const items = lines.map(({ productId, quantity, price }) => ({ id: generateUuidV7(), productId, productName: 'Synthetic', brandName: 'QA', sku: 'QA', unitPrice: price, quantity, lineTotal: price * quantity }));
    await prisma.order.create({
      data: { id, orderNumber: `SI-${id.slice(-12)}`, userId, status: status as never, fulfillmentType: 'PICKUP', currency: 'SAR', subtotalAmount: 10, totalAmount: 10, customerName: 'QA', customerPhone: 'QA', placedAt: at, completedAt: at, items: { create: items } },
    });
    return { id, items };
  }
  const report = (path: string, query = '') => ok(send(owner, 'get', `${base}/analytics/${path}${query}`));

  beforeAll(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    jobs = new JobQueue(prisma, { paused: () => false });
    app = build();
    refresher = app.locals.recommendationRefresh as RecommendationRefreshService;
    await Promise.all([seedSkinTypes(prisma), seedSkinConcerns(prisma), seedBeautyGoals(prisma), seedPermissions(prisma)]);
    for (const row of await prisma.skinType.findMany({ where: { isActive: true } })) map.type[row.code] = row.id;
    for (const row of await prisma.skinConcern.findMany()) map.concern[row.code] = row.id;
    for (const row of await prisma.routineStepDefinition.findMany()) map.step[row.code] = row.id;
    owner = await user('ADMIN', ['PRODUCTS_VIEW', 'PRODUCTS_UPDATE', 'PRODUCT_INTELLIGENCE_APPROVE', 'SETTINGS_VIEW', 'SETTINGS_UPDATE', 'ANALYTICS_VIEW']);
    ingredient = (await ok(send(owner, 'post', `${pi}/ingredients`, { nameEn: `SI Base ${Date.now()}` }), 201)).id;
  }, 60_000);
  afterAll(async () => { await prisma.$disconnect(); });
  beforeEach(async () => {
    await prisma.product.updateMany({ data: { deletedAt: new Date() } });
    await prisma.recommendationEvent.deleteMany();
    await prisma.recommendationSectionDaily.deleteMany();
    await prisma.recommendationMetricDaily.deleteMany();
    await prisma.skinIntelligenceCounter.deleteMany();
  });

  describe('overview', () => {
    it('is honest about an empty catalogue', async () => {
      const { catalogue, release } = await ok(send(owner, 'get', `${base}/overview`));
      expect(catalogue).toMatchObject({ total: 0, classified: 0, approved: 0, routineEligible: 0, missingIngredients: 0, missingCompatibility: 0 });
      expect(release.gates.measured.find((g: any) => g.code === 'APPROVED_ROUTINE_PRODUCTS')).toEqual({ code: 'APPROVED_ROUTINE_PRODUCTS', met: false, value: 0 });
      // An owner's decision can never look done.
      expect(release.gates.owner).toHaveLength(10);
      expect(release.gates.owner.every((gate: object) => Object.keys(gate).join() === 'code')).toBe(true);
    });

    it('counts exactly what the filter behind each number lists', async () => {
      await product('Untouched');
      await product('Archived', 'ARCHIVED');
      await approved('Approved');
      const waiting = await product('Waiting');
      await edit(waiting, complete());
      await move(waiting, 'submit');
      const sentBack = await product('Sent back');
      await edit(sentBack, complete());
      await move(sentBack, 'submit');
      await move(sentBack, 'request-revision', { note: 'Check the ingredients' });
      const outdated = await approved('Outdated');
      await edit(outdated, { usageFrequency: 'EVERY_OTHER_DAY' });
      const partly = await product('Partly');
      await edit(partly, { careClass: 'FACE_SKINCARE' });

      const { catalogue } = await ok(send(owner, 'get', `${base}/overview`));
      expect(catalogue).toMatchObject({ total: 7, active: 6, classified: 5, complete: 4, approved: 1, pendingReview: 1, needsRevision: 1, routineEligible: 1, withdrawn: 1, withdrawnByErp: 0, withdrawnBySharedData: 0, missingIngredients: 3 });
      const listed = async (query: string) => (await send(owner, 'get', `/admin/products?limit=1&${query}`)).body.data.pagination.total;
      expect(await listed('')).toBe(catalogue.total);
      expect(await listed('reviewStatus=PENDING_REVIEW')).toBe(catalogue.pendingReview);
      expect(await listed('reviewStatus=APPROVED')).toBe(catalogue.approved);
      expect(await listed('reviewStatus=NEEDS_REVISION')).toBe(catalogue.needsRevision);
      expect(await listed('withdrawnBy=ANY')).toBe(catalogue.withdrawn);
      expect(await listed('completeness=COMPLETE')).toBe(catalogue.complete);
      expect(await listed('missingField=INGREDIENTS')).toBe(catalogue.missingIngredients);
    });

    it('knows which face products no approved rule covers', async () => {
      await approved();
      const other = (await ok(send(owner, 'post', `${pi}/ingredients`, { nameEn: `SI Other ${Date.now()}` }), 201)).id;
      expect((await ok(send(owner, 'get', `${base}/overview`))).catalogue).toMatchObject({ missingCompatibility: 1 });
      const rule = await ok(send(owner, 'post', `${pi}/compatibility-rules`, { scope: 'SAME_ROUTINE', effect: 'ALLOW', left: { type: 'INGREDIENT', id: ingredient }, right: { type: 'INGREDIENT', id: other }, reasonEn: 'Synthetic', reasonAr: 'تجريبي' }), 201);
      // A draft rule covers nothing.
      expect((await ok(send(owner, 'get', `${base}/overview`))).catalogue).toMatchObject({ missingCompatibility: 1, approvedRules: 0 });
      await ok(send(owner, 'post', `${pi}/compatibility-rules/${rule.id}/approve`, { expectedVersion: rule.version }));
      expect((await ok(send(owner, 'get', `${base}/overview`))).catalogue).toMatchObject({ missingCompatibility: 0, approvedRules: 1 });
    });

    it('shows the switches of the server and what works without them', async () => {
      const off = build({ SKIN_ROUTINE_ENABLED: false, PERSONALIZED_RECOMMENDATIONS_ENABLED: false } as Partial<Env>, new JobQueue(prisma, { paused: () => true }));
      const { release } = await ok(send(owner, 'get', `${base}/overview`, undefined, off));
      expect(release).toMatchObject({ skinRoutine: false, personalizedRecommendations: false });
      expect(release.alwaysOn).toContain('GENERAL_SECTIONS');
      // There is no way to change them here.
      for (const method of ['post', 'put', 'patch'] as const) expect((await send(owner, method, `${base}/overview`, { skinRoutine: true }, off)).status).toBe(404);
    });
  });

  describe('recommendation analytics', () => {
    /** Two sections, two audiences, one order with three lines on the day before yesterday. */
    async function story() {
      const [a, b, c] = [await product('=Formula'), await product('B'), await product('C')];
      const [buyer, other] = [await user(), await user()];
      const [popular, forYou, seen] = [generateUuidV7(), generateUuidV7(), generateUuidV7()];
      await event('IMPRESSION', noon(3), { section: 'POPULAR', contextId: popular, productIds: [a, b, c], personal: false });
      await event('IMPRESSION', noon(3), { section: 'POPULAR', contextId: seen, productIds: [a, b], personal: false });
      await event('IMPRESSION', noon(3), { userId: buyer.id, section: 'FOR_YOU', contextId: forYou, productIds: [a, c], personal: true });
      // Two products opened in one seen section: two clicks, one clicked view.
      await event('CLICK', noon(3, 1), { userId: buyer.id, section: 'POPULAR', contextId: popular, productId: a, personal: false });
      await event('CLICK', noon(3, 2), { userId: buyer.id, section: 'POPULAR', contextId: popular, productId: b, personal: false });
      // The later click of the same product in another section takes the order line.
      await event('CLICK', noon(3, 3), { userId: buyer.id, section: 'FOR_YOU', contextId: forYou, productId: a, personal: true });
      await event('CART_ADD', noon(3, 4), { userId: buyer.id, section: 'FOR_YOU', contextId: forYou, productId: a, personal: true });
      // Older than personal sections were marked.
      await event('CLICK', noon(3, 5), { userId: other.id, section: 'SIMILAR', contextId: generateUuidV7(), productId: c, personal: null });
      const bought = await order(buyer.id, [{ productId: a, quantity: 2, price: 10.5 }, { productId: b, quantity: 1, price: 30 }, { productId: c, quantity: 1, price: 99 }], noon(2));
      return { a, b, c, buyer, other, bought };
    }
    const section = (data: any, name: string) => data.sections.find((s: any) => s.section === name);

    it('counts views, clicks and orders with exact denominators, and every order line once', async () => {
      await story();
      await refresher.refresh();
      const data = await report('recommendations');
      expect(data.totals).toEqual({ views: 3, clickedViews: 3, clicks: 4, productImpressions: 7, cartAdds: 1, orders: 1, items: 2, units: 3, revenue: 51, viewClickRate: 1, productClickRate: 0.5714, cartAddRate: 0.25 });
      expect(section(data, 'POPULAR')).toMatchObject({ views: 2, clickedViews: 1, clicks: 2, productImpressions: 5, viewClickRate: 0.5, productClickRate: 0.4, orders: 1, items: 1, units: 1, revenue: 30 });
      expect(section(data, 'FOR_YOU')).toMatchObject({ views: 1, clicks: 1, cartAdds: 1, orders: 1, items: 1, units: 2, revenue: 21, personal: { views: 1 }, general: { views: 0, viewClickRate: null } });
      // The order appears under two sections and once in the total. The lines add up.
      expect(data.sections.reduce((sum: number, s: any) => sum + s.orders, 0)).toBe(2);
      expect(data.sections.reduce((sum: number, s: any) => sum + s.items, 0)).toBe(data.totals.items);
      expect(data.sections).toHaveLength(10);
      expect(data.audiences.find((a: any) => a.audience === 'UNKNOWN')).toMatchObject({ clicks: 1, views: 0, viewClickRate: null });
      expect(data).toMatchObject({ currency: 'SAR', availableFrom: dayBefore(3), attribution: { cartHours: 24, orderDays: 7, rule: 'LAST_CLICK_SAME_PRODUCT' }, freshness: { stale: false } });
      const at = (days: number) => data.series.find((p: any) => p.start === dayBefore(days));
      // Unknown before the first day, zero on a quiet day.
      expect([at(4).views, at(3).views, at(2).views, at(2).orders, at(1).views]).toEqual([null, 3, 0, 1, 0]);
    });

    it('takes back what was returned and what was cancelled, and leaves out clicks that came too late or too early', async () => {
      const { a, b, buyer, other, bought } = await story();
      const requestId = generateUuidV7();
      await prisma.refundRequest.create({ data: { id: requestId, orderId: bought.id, userId: buyer.id, status: 'REFUNDED', reason: 'Synthetic', isFullRefund: false, requestedAmount: 10.5, currency: 'SAR', method: 'CASH_ON_DELIVERY', items: { create: { id: generateUuidV7(), orderItemId: bought.items[0]!.id, quantity: 1, unitPrice: 10.5, amount: 10.5 } } } });
      await order(buyer.id, [{ productId: b, quantity: 5, price: 30 }], noon(1), 'CANCELLED');
      // Nine days after the click, and before a click.
      await event('CLICK', noon(12), { userId: other.id, section: 'POPULAR', contextId: generateUuidV7(), productId: a, personal: false });
      await order(other.id, [{ productId: a, quantity: 1, price: 10 }], noon(3, -5));
      await order(other.id, [{ productId: b, quantity: 1, price: 10 }], noon(3, -5));
      await refresher.refresh();
      expect((await report('recommendations')).totals).toMatchObject({ orders: 1, items: 2, units: 2, revenue: 40.5 });
      await prisma.order.update({ where: { id: bought.id }, data: { status: 'CANCELLED' } });
      await refresher.refresh();
      expect((await report('recommendations')).totals).toMatchObject({ orders: 0, items: 0, units: 0, revenue: 0, views: 3 });
    });

    it('gives the same numbers again, also when two servers calculate at once, and keeps days it no longer recalculates', async () => {
      await story();
      const old = { day: new Date(dayBefore(45)), section: 'ALL', audience: 'ALL', views: 7, computedAt: noon(45) };
      await prisma.recommendationSectionDaily.create({ data: old });
      await refresher.refresh();
      const all = () => prisma.recommendationSectionDaily.findMany({ orderBy: [{ day: 'asc' }, { section: 'asc' }, { audience: 'asc' }], omit: { computedAt: true } });
      const before = await all();
      expect(before[0]).toMatchObject({ section: 'ALL', views: 7 });
      await refresher.refresh();
      expect(await all()).toEqual(before);
      await Promise.all([refresher.refresh(), refresher.refresh()]);
      expect(await all()).toEqual(before);
      // Lost totals come back from the events that are still there.
      await prisma.recommendationSectionDaily.deleteMany({ where: { views: { not: 7 } } });
      await prisma.recommendationSectionDaily.deleteMany({ where: { day: { gte: new Date(dayBefore(20)) } } });
      await refresher.refresh();
      expect(await all()).toEqual(before);
    });

    it('lists products by what followed, with names a spreadsheet cannot run', async () => {
      const { a, b, c } = await story();
      await refresher.refresh();
      const { items, pagination } = await report('recommendations/products', '?sort=purchases&limit=2');
      expect(pagination).toMatchObject({ total: 3, totalPages: 2 });
      expect(items.map((i: any) => i.product.id).sort()).toEqual([a, b].sort());
      expect(items.find((i: any) => i.product.id === a)).toMatchObject({ impressions: 3, clicks: 2, clickRate: 0.6667, cartAdds: 1 });
      expect((await report('recommendations/products', '?section=SIMILAR')).items.map((i: any) => i.product.id)).toEqual([c]);
      const csv = await send(owner, 'get', `${base}/exports/recommended-products.csv`);
      expect(csv.headers['content-type']).toContain('text/csv');
      expect(csv.text).toContain("'=Formula");
      expect(csv.text).not.toMatch(/(^|,)=Formula/m);
      const daily = (await send(owner, 'get', `${base}/exports/recommendations.csv`)).text.trim().split('\r\n');
      expect(daily.find((line) => line.startsWith(`${dayBefore(3)},POPULAR,GENERAL,`))).toBe(`${dayBefore(3)},POPULAR,GENERAL,2,1,5,2,0,0,0,0,0,SAR`);
      expect(daily.find((line) => line.startsWith(`${dayBefore(2)},ALL,ALL,`))).toBe(`${dayBefore(2)},ALL,ALL,0,0,0,0,0,1,2,3,51,SAR`);
    });

    it('works with whole UTC days and refuses impossible ranges', async () => {
      const id = await product();
      await event('IMPRESSION', new Date(`${dayBefore(5)}T23:59:59.500Z`), { section: 'POPULAR', contextId: generateUuidV7(), productIds: [id], personal: false });
      await event('IMPRESSION', new Date(`${dayBefore(4)}T00:00:00.000Z`), { section: 'POPULAR', contextId: generateUuidV7(), productIds: [id], personal: false });
      await refresher.refresh();
      for (const days of [5, 4]) expect((await report('recommendations', `?from=${dayBefore(days)}&to=${dayBefore(days)}`)).totals.views, String(days)).toBe(1);
      expect((await report('recommendations', `?from=${dayBefore(5)}&to=${dayBefore(4)}`)).totals.views).toBe(2);
      expect((await report('recommendations', `?from=${dayBefore(200)}&to=${today}`)).period.interval).toBe('week');
      for (const bad of ['from=2027-02-30&to=2027-03-01', `from=${today}`, `from=${today}&to=${dayBefore(1)}`, `from=${dayBefore(366)}&to=${today}`, 'from=x&to=y', 'interval=hour']) {
        expect((await send(owner, 'get', `${base}/analytics/recommendations?${bad}`)).status, bad).toBe(422);
      }
      expect((await report('recommendations', `?from=${dayBefore(365)}&to=${today}`)).totals.views).toBe(2);
    });

    it('says that nothing is known before anything was recorded', async () => {
      const data = await report('recommendations');
      expect(data).toMatchObject({ availableFrom: null, totals: { views: 0, viewClickRate: null } });
      expect(data.series.every((p: any) => p.views === null)).toBe(true);
    });

    it('counts what the API answered, together from several servers', async () => {
      const servers = [new OperationalCounters(prisma), new OperationalCounters(prisma), new OperationalCounters(prisma)];
      for (const server of servers) {
        server.add('SECTION_SHOWN', 'FOR_YOU:PERSONAL', 20);
        server.add('SECTION_SHOWN', 'FOR_YOU:POPULAR', 10);
        server.add('SECTION_OMITTED', 'FOR_YOU:NOTHING_SUITABLE', 5);
        server.add('PERSONAL_EXCLUSION', 'ALLERGEN', 2);
        server.add('PERSONAL_EXCLUSION', 'OUT_OF_STOCK', 40);
      }
      await Promise.all(servers.map((server) => server.flush()));
      const { answers } = await report('recommendations');
      expect(answers.forYou).toEqual({ requests: 105, personal: 60, general: 30, omitted: 15, generalShare: 0.3333 });
      expect(answers.exclusions).toEqual([{ reason: 'OUT_OF_STOCK', count: null }, { reason: 'ALLERGEN', count: null }]);
    });
  });

  describe('questionnaire and routine analytics', () => {
    const answers = (over: object = {}) => ({ ageRange: 'AGE_25_35', skinType: map.type.OILY, sensitivity: 'LOW', concerns: [map.concern.ACNE], allergies: { selection: ['NONE'] }, ...over });
    const submit = async (who: Actor, over: object = {}) => {
      const { version } = await ok(send(who, 'get', '/skin-profile/details'));
      return ok(send(who, 'put', '/skin-profile/answers', { questionnaireVersion: 1, expectedProfileVersion: version, noticeVersion: NOTICE_VERSION, answers: answers(over) }));
    };

    it('separates first and later questionnaires, hides small groups, and never invents what was not recorded', async () => {
      const people = await Promise.all(Array.from({ length: 3 }, () => user()));
      for (const who of people) await submit(who);
      await submit(people[0]!, { sensitivity: 'HIGH' });
      const few = await report('questionnaire');
      expect(few.submitted).toMatchObject({ submissions: 4, customers: 3, firstTime: 3, updates: 1, availableFrom: today });
      expect(few.unavailable.map((u: any) => u.metric)).toEqual(['STARTED', 'COMPLETION_RATE', 'ABANDONMENT_BY_STEP']);
      expect(few.current).toMatchObject({ profiles: 3, complete: null, completeShare: null });
      for (const list of [few.current.permission, few.current.missing, few.current.versions]) expect(list.every((row: any) => row.count === null)).toBe(true);

      for (let i = 0; i < 21; i += 1) {
        const who = await user();
        await submit(who);
        if (i < 11) await ok(send(who, 'put', '/skin-profile/privacy', { granted: true, noticeVersion: NOTICE_VERSION }));
      }
      const many = await report('questionnaire');
      expect(many.current).toMatchObject({ profiles: 24, complete: 24, completeShare: 1 });
      expect(Object.fromEntries(many.current.permission.map((p: any) => [p.status, p.count]))).toEqual({ GRANTED: 11, DECLINED: 0, NOT_ASKED: 13 });
      // Answers and people never leave the server.
      expect(JSON.stringify(many)).not.toMatch(/OILY|ACNE|userId|allergen/);
    }, 120_000);

    it('counts routine requests, refusals and saved routines', async () => {
      const who = await user();
      await submit(who);
      // Nothing is approved, so there is nothing to make a routine from.
      expect((await send(who, 'post', '/routines', {})).body.data?.routine ?? null).toBeNull();
      await (app.locals.counters as OperationalCounters).flush();
      const data = await report('routines');
      expect(data.requests).toMatchObject({ attempts: 1, succeeded: 0, successRate: 0, availableFrom: today });
      expect(data.requests.outcomes).toHaveLength(1);
      expect(data.saved).toMatchObject({ total: 0, customers: 0, availableFrom: null });
      expect(data.series.every((p: any) => p.made === null)).toBe(true);
      expect(data.current).toMatchObject({ active: 0, stale: 0 });

      // Two saved steps in the morning, of which one is empty, and one in the evening.
      const id = generateUuidV7();
      const productId = await product('Synthetic');
      const steps = [['MORNING', 'CLEANSER', productId], ['MORNING', 'SUNSCREEN', null], ['NIGHT', 'CLEANSER', productId]] as const;
      await prisma.routine.create({
        data: {
          id, userId: who.id, activeUserId: who.id, engineVersion: '1', status: 'PARTIAL', complexity: 'BASIC', profileVersion: 1, templateVersion: 1,
          steps: { create: steps.map(([period, code, chosen], index) => ({ id: generateUuidV7(), period, stepCode: code, stepOrder: index + 1, stepType: 'CLEANSER' as const, productId: chosen, isRequired: true })) },
        },
      });
      expect((await report('routines')).saved.periods).toEqual([
        { period: 'MORNING', routines: 1, withProducts: 1, requiredSteps: 2, filledSteps: 1, filledShare: 0.5 },
        { period: 'NIGHT', routines: 1, withProducts: 1, requiredSteps: 1, filledSteps: 1, filledShare: 1 },
      ]);
      await prisma.routine.delete({ where: { id } });
      const csv = await send(owner, 'get', `${base}/exports/routines.csv`);
      expect(csv.status).toBe(200);
      expect(csv.text).toContain('saved,total,,0,');
    });
  });

  describe('health and jobs', () => {
    const SECRET = 'customer-secret-id';
    beforeEach(async () => { await prisma.backgroundJob.deleteMany(); });
    const dead = (type: string, over: object = {}) =>
      prisma.backgroundJob.create({ data: { id: generateUuidV7(), type, dedupeKey: `si:${SECRET}:${generateUuidV7()}`, payload: { routineId: SECRET }, status: 'DEAD', runAt: noon(1), attempts: 5, maxAttempts: 5, lastError: `Failed for ${SECRET}`, ...over } });

    it('reports failures, delays and freshness without anything about a customer', async () => {
      const failed = await dead(JobType.ROUTINE_REMINDER);
      await dead(JobType.ROUTINE_REMINDER, { status: 'PENDING', attempts: 0, lastError: null, runAt: new Date(Date.now() - 20 * 60_000) });
      await dead(JobType.ROUTINE_REMINDER, { status: 'PROCESSING', lockedUntil: new Date(Date.now() - 60_000), lastError: 'SKIPPED_LATE' });
      await dead('ORDER_SUBMIT');
      await refresher.refresh();
      const res = await send(owner, 'get', `${base}/health`);
      const health = await ok(Promise.resolve(res));
      expect(health.queues.find((q: any) => q.type === 'ROUTINE_REMINDER')).toMatchObject({ failed: 1, overdue: 1, interrupted: 1, waiting: 1, running: 1 });
      expect(health.attention).toEqual(expect.arrayContaining(['JOBS_FAILED', 'JOBS_OVERDUE']));
      expect(health.refresh.stale).toBeTypeOf('boolean');
      const list = await send(owner, 'get', `${base}/jobs`);
      expect(list.body.data.pagination.total).toBe(3);
      expect(list.body.data.items.find((j: any) => j.id === failed.id)).toMatchObject({ note: 'ERROR', retryable: true, status: 'DEAD' });
      expect(list.body.data.items.map((j: any) => j.note).sort()).toEqual(['ERROR', 'SKIPPED_LATE', null].sort());
      expect(res.text + list.text).not.toContain(SECRET);
      expect((await send(owner, 'get', `${base}/jobs?type=ORDER_SUBMIT`)).status).toBe(422);
    });

    it('retries only its own failed jobs, once, with a record of who did it', async () => {
      const [mine, orderJob, waiting] = [await dead(JobType.ROUTINE_REMINDER), await dead('ORDER_SUBMIT'), await dead(JobType.ROUTINE_REMINDER, { status: 'PENDING', runAt: new Date(Date.now() + DAY) })];
      const retry = (who: Actor, id: string) => send(who, 'post', `${base}/jobs/${id}/retry`);
      expect((await retry(owner, orderJob.id)).status).toBe(404);
      expect((await retry(owner, generateUuidV7())).status).toBe(404);
      expect((await retry(owner, waiting.id)).body.error.details.reason).toBe('JOB_NOT_RETRYABLE');
      const statuses = (await Promise.all([retry(owner, mine.id), retry(owner, mine.id)])).map((r) => r.status).sort();
      expect(statuses).toEqual([200, 409]);
      const log = await prisma.adminAuditLog.findMany({ where: { action: 'INTELLIGENCE_JOB_RETRIED', entityId: mine.id } });
      expect(log).toHaveLength(1);
      expect(log[0]).toMatchObject({ adminId: owner.id });
      expect(await prisma.backgroundJob.findUniqueOrThrow({ where: { id: orderJob.id } })).toMatchObject({ status: 'DEAD' });
      await jobs.whenIdle();
    });
  });

  describe('totals refresh as a job', () => {
    beforeEach(async () => { await prisma.backgroundJob.deleteMany(); });
    const job = () => prisma.backgroundJob.findFirstOrThrow({ where: { type: JobType.RECOMMENDATION_REFRESH } });

    it('leaves a report, keeps the last good numbers when it fails, and recovers by itself', async () => {
      await refresher.ensureScheduled();
      await refresher.ensureScheduled();
      expect(await prisma.backgroundJob.count()).toBe(1);
      await jobs.runDue(5, new Date());
      const first = await refresher.status();
      expect(first).toMatchObject({ stale: false, failuresSince: 0, running: false });
      expect(Object.keys(first.steps!).sort()).toEqual(['boughtTogether', 'metrics', 'popularity', 'salesCounter', 'sections']);
      expect(first.nextRunAt!.getTime()).toBeGreaterThan(Date.now());

      const spy = vi.spyOn(refresher, 'refresh').mockRejectedValueOnce(new Error('lost connection'));
      await prisma.backgroundJob.updateMany({ data: { runAt: new Date() } });
      await jobs.runDue(5, new Date());
      expect(await refresher.status()).toMatchObject({ failuresSince: 1, lastRefreshAt: first.lastRefreshAt });
      const health = await ok(send(owner, 'get', `${base}/health`));
      expect(health.attention).toContain('REFRESH_FAILING');
      expect(JSON.stringify(health)).not.toContain('lost connection');
      expect((await job()).status).toBe('PENDING');
      spy.mockRestore();
      await prisma.backgroundJob.updateMany({ data: { runAt: new Date() } });
      await jobs.runDue(5, new Date());
      expect(await refresher.status()).toMatchObject({ failuresSince: 0 });
    });

    it('takes over a run whose server is gone, and the old run can no longer write', async () => {
      const id = await product();
      await event('IMPRESSION', noon(1), { section: 'POPULAR', contextId: generateUuidV7(), productIds: [id], personal: false });
      await refresher.ensureScheduled();
      const gone = { status: 'PROCESSING' as const, lockedBy: 'gone#1', attempts: 1 };
      await prisma.backgroundJob.updateMany({ data: { ...gone, lockedUntil: new Date(Date.now() + 60_000) } });
      expect((await send(owner, 'post', '/admin/recommendations/refresh')).body.error.details.reason).toBe('ALREADY_RUNNING');
      await prisma.backgroundJob.updateMany({ data: { ...gone, lockedUntil: new Date(Date.now() - 1000) } });
      expect(await refresher.status()).toMatchObject({ running: true, interrupted: true });

      let release = () => {};
      const waiting = new Promise<void>((resolve) => { release = resolve; });
      let reached = () => {};
      const started = new Promise<void>((resolve) => { reached = resolve; });
      const slow = new JobQueue(prisma, { workerId: 'slow', paused: () => false });
      let late: unknown;
      slow.register(JobType.RECOMMENDATION_REFRESH, async (_job, context) => {
        reached();
        await waiting;
        late = await refresher.refresh({ renewClaim: async () => undefined, holdClaim: context.holdClaim }).catch((error: unknown) => error);
        throw late;
      });
      const old = slow.runDue(1, new Date());
      await started;
      await prisma.backgroundJob.updateMany({ data: { lockedUntil: new Date(Date.now() - 1000) } });
      await jobs.runDue(1, new Date());
      const after = await job();
      expect(after.status).toBe('PENDING');
      await prisma.recommendationSectionDaily.deleteMany();
      release();
      await old;
      expect((late as Error).name).toBe('ClaimLostError');
      expect(await prisma.recommendationSectionDaily.count()).toBe(0);
      expect(await job()).toMatchObject({ status: 'PENDING', lastError: after.lastError, runAt: after.runAt });
    });
  });

  describe('permissions and exports', () => {
    it('opens each part only with its own permission', async () => {
      const [products, analytics, settings, operator, nobody, customer] = [await user('ADMIN', ['PRODUCTS_VIEW']), await user('ADMIN', ['ANALYTICS_VIEW']), await user('ADMIN', ['SETTINGS_VIEW']), await user('ADMIN', ['SKIN_OPERATIONS_MANAGE']), await user('ADMIN'), await user()];
      const id = generateUuidV7();
      const table: Array<[Method, string, Actor[]]> = [
        ['get', 'overview', [products]], ['get', 'exports/catalogue.csv', [products]],
        ...['analytics/recommendations', 'analytics/recommendations/products', 'analytics/routines', 'analytics/questionnaire', 'exports/recommendations.csv', 'exports/recommended-products.csv', 'exports/routines.csv'].map((p): [Method, string, Actor[]] => ['get', p, [analytics]]),
        ['get', 'health', [settings, operator]], ['get', 'jobs', [settings, operator]], ['post', `jobs/${id}/retry`, [operator]],
      ];
      for (const [method, path, allowed] of table) {
        for (const who of [products, analytics, settings, operator, nobody, customer]) {
          const { status } = await send(who, method, `${base}/${path}`);
          if (allowed.includes(who)) expect([200, 404], `${path} allowed`).toContain(status);
          else expect(status, `${path} refused`).toBe(403);
        }
        expect((await send(null, method, `${base}/${path}`)).status, path).toBe(401);
      }
    });

    it('lists what was changed here, and nothing from other parts of the dashboard', async () => {
      const auditor = await user('ADMIN', ['AUDIT_VIEW']);
      const add = (action: string, module: string) => prisma.adminAuditLog.create({ data: { id: generateUuidV7(), adminId: owner.id, action, module } });
      await add('INTELLIGENCE_APPROVED', 'PRODUCT_INTELLIGENCE');
      await add('SKIN_QUESTIONNAIRE_PUBLISHED', 'SKIN_PROFILES');
      await add('ROUTINE_SETTINGS_UPDATED', 'SETTINGS');
      await add('SHIPPING_SETTINGS_UPDATED', 'SETTINGS');
      await add('COUPON_CREATED', 'COUPONS');
      const list = async (query: string) => (await send(auditor, 'get', `/admin/audit-logs?limit=100&${query}`)).body.data.items.map((row: any) => row.action) as string[];
      const all = await list('area=SKIN_INTELLIGENCE');
      expect(all).toEqual(expect.arrayContaining(['INTELLIGENCE_APPROVED', 'SKIN_QUESTIONNAIRE_PUBLISHED', 'ROUTINE_SETTINGS_UPDATED']));
      expect(all).not.toContain('SHIPPING_SETTINGS_UPDATED');
      expect(all).not.toContain('COUPON_CREATED');
      // Together with another filter it narrows, and never widens.
      const settings = await list('area=SKIN_INTELLIGENCE&module=SETTINGS');
      expect(settings).toContain('ROUTINE_SETTINGS_UPDATED');
      expect(settings.filter((action) => !['ROUTINE_SETTINGS_UPDATED', 'INTELLIGENCE_JOB_RETRIED'].includes(action))).toEqual([]);
      expect(await list('area=SKIN_INTELLIGENCE&module=COUPONS')).toEqual([]);
      expect(await list('area=SKIN_INTELLIGENCE&search=SHIPPING')).toEqual([]);
      expect((await send(auditor, 'get', '/admin/audit-logs?area=OTHER')).status).toBe(422);
    });

    it('exports the filtered catalogue with reasons, safely, and records it', async () => {
      const good = await approved('كريم, "تجريبي"');
      const risky = await product('+cmd|calc');
      const res = await send(owner, 'get', `${base}/exports/catalogue.csv`);
      const lines = res.text.replace('\uFEFF', '').trim().split('\r\n');
      expect(res.text.startsWith('\uFEFF')).toBe(true);
      expect(res.headers['content-disposition']).toBe(`attachment; filename="skin-catalogue-${today}.csv"`);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(lines).toHaveLength(3);
      expect(lines.find((l) => l.startsWith(good))).toMatch(/"كريم, ""تجريبي""".*FACE_SKINCARE,SERUM,APPROVED,.*,true,,true,/);
      expect(lines.find((l) => l.startsWith(risky))).toMatch(/'\+cmd\|calc.*UNCLASSIFIED,,DRAFT,,NOT_STARTED,.*,false,/);
      const filtered = (await send(owner, 'get', `${base}/exports/catalogue.csv?reviewStatus=APPROVED`)).text.trim().split('\r\n');
      expect(filtered).toHaveLength(2);
      const [log] = await prisma.adminAuditLog.findMany({ where: { action: 'INTELLIGENCE_REPORT_EXPORTED', adminId: owner.id }, orderBy: { createdAt: 'desc' }, take: 1 });
      expect(log).toMatchObject({ entityId: 'skin-catalogue', newValue: { rows: 1, filters: { reviewStatus: 'APPROVED' } } });
    });
  });
});
