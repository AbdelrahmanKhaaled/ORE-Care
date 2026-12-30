/** Skin routines against a REAL MySQL 8 (isolated QA container). Every product, ingredient and customer is synthetic. */
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateAccessToken } from '@/common/utils/jwt.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import { prisma } from '@/database/prisma.js';
import type { InbucoCatalogSource } from '@/modules/erp/inbuco.client.js';
import { ErpSyncService } from '@/modules/erp/inbuco.sync.js';
import { JobQueue } from '@/modules/jobs/job-queue.js';
import { NOTICE_VERSION } from '@/modules/skin-questionnaire/questionnaire.catalogue.js';
import { RoutinePlanner } from '@/modules/skin-routine/routine-planner.js';

import { seedBeautyGoals } from '../../prisma/seeds/beautyGoals.seed.js';
import { seedPermissions } from '../../prisma/seeds/permissions.seed.js';
import { seedSkinConcerns } from '../../prisma/seeds/skinConcerns.seed.js';
import { seedSkinTypes } from '../../prisma/seeds/skinTypes.seed.js';

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';
interface Actor { id: string; token: string }
/* eslint-disable @typescript-eslint/no-explicit-any -- response bodies are asserted field by field */

describe('real MySQL: skin routine', () => {
  let app: ReturnType<typeof createApp>;
  let jobs: JobQueue;
  const map: Record<'type' | 'concern' | 'goal' | 'step', Record<string, string>> = { type: {}, concern: {}, goal: {}, step: {} };
  let admin: Actor;
  let viewer: Actor;
  let base: Array<{ ingredientId: string }>;
  let allergen: string;
  const p: Record<string, string> = {};

  const send = (who: Actor | null, method: Method, path: string, body?: object, headers: Record<string, string> = {}) => {
    const req = request(app)[method](`/api${path}`).set(headers);
    if (who) req.set({ Authorization: `Bearer ${who.token}` });
    return body ? req.send(body) : req;
  };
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
  async function approve(id: string) {
    await ok(send(admin, 'post', `${pi}/products/${id}/submit`, { expectedVersion: await reviewOf(id) }));
    await ok(send(admin, 'post', `${pi}/products/${id}/approve`, { expectedVersion: await reviewOf(id) }));
  }
  /** An approved product. All of them contain the same two ingredients, which one approved rule allows together. */
  async function product(step: string, price: number, over: object = {}, stock = 10) {
    const id = generateUuidV7();
    await prisma.product.create({
      data: {
        id, erpExternalId: `sr-${id}`, sku: `SR-${id}`, name: `Synthetic ${step} ${price}`, slug: `sr-${id}`, regularPrice: price, status: 'ACTIVE',
        inventory: { create: { erpAvailable: stock } },
      },
    });
    await change(id, {
      careClass: 'FACE_SKINCARE', routineStepId: map.step[step], useMorning: true, useEvening: step !== 'SUNSCREEN', usageFrequency: 'DAILY',
      instructionsAr: 'نص تجريبي', instructionsEn: `How to use ${step} ${price}`, ingredientsDeclaration: 'COMPLETE', ingredients: base,
      allergenDeclaration: 'NONE_DECLARED', sensitiveSkin: 'SUITABLE', generalCare: 'SUITABLE', restrictionStatus: 'NONE',
      skinTypeIds: Object.values(map.type), skinConcernIds: [], beautyGoalIds: [map.goal.HYDRATION], routineEnabled: true, ...over,
    });
    await approve(id);
    return id;
  }

  const answers = (over: object = {}) => ({ ageRange: 'AGE_25_35', skinType: map.type.OILY, sensitivity: 'LOW', concerns: [map.concern.ACNE], allergies: { selection: ['NONE'] }, routineComplexity: 'BASIC', ...over });
  const profile = async (who: Actor, over: object = {}) => {
    const { version } = await ok(send(who, 'get', '/skin-profile/details'));
    return ok(send(who, 'put', '/skin-profile/answers', { questionnaireVersion: 1, expectedProfileVersion: version, noticeVersion: NOTICE_VERSION, answers: answers(over) }));
  };
  const allow = (who: Actor, granted = true) => ok(send(who, 'put', '/skin-profile/privacy', { granted, noticeVersion: NOTICE_VERSION }));
  async function customer(over: object = {}) {
    const who = await user();
    await profile(who, over);
    await allow(who);
    return who;
  }
  const generate = async (who: Actor, body: object = {}) => (await ok(send(who, 'post', '/routines', body), 201)).routine;
  const current = async (who: Actor) => (await ok(send(who, 'get', '/routines/current'))).routine;
  const steps = (routine: any) => routine.periods.flatMap((x: any) => x.steps.map((s: any) => ({ ...s, period: x.period }))) as any[];
  const stepOf = (routine: any, code: string, period = 'MORNING') => steps(routine).find((s) => s.code === code && s.period === period);
  const productsOf = (routine: any) => steps(routine).map((s) => s.product?.id ?? s.unavailable.code);
  const activeRows = (who: Actor) => prisma.routine.findMany({ where: { userId: who.id, activeUserId: { not: null } } });

  beforeAll(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    jobs = new JobQueue(prisma, { paused: () => false });
    app = createApp({ config: env, appInfo, prisma, jobs, orderIntegration: { async confirm() {}, async ensureShipment() {} }, erpSource: {} as InbucoCatalogSource });
    await seedSkinTypes(prisma);
    await seedSkinConcerns(prisma);
    await seedBeautyGoals(prisma);
    await seedPermissions(prisma);
    for (const row of await prisma.skinType.findMany({ where: { isActive: true } })) map.type[row.code] = row.id;
    for (const row of await prisma.skinConcern.findMany()) map.concern[row.code] = row.id;
    for (const row of await prisma.beautyGoal.findMany()) map.goal[row.code] = row.id;
    for (const row of await prisma.routineStepDefinition.findMany()) map.step[row.code] = row.id;
    admin = await user('ADMIN', ['PRODUCTS_VIEW', 'PRODUCTS_UPDATE', 'PRODUCT_INTELLIGENCE_APPROVE']);
    viewer = await user('ADMIN', ['PRODUCTS_VIEW', 'PRODUCTS_UPDATE']);
    const ingredient = async (nameEn: string) => (await ok(send(admin, 'post', `${pi}/ingredients`, { nameEn: `${nameEn} ${Date.now()}` }), 201)).id;
    base = [{ ingredientId: await ingredient('Synthetic Base') }, { ingredientId: await ingredient('Synthetic Carrier') }];
    allergen = await ingredient('Synthetic Allergen');
    const rule = await ok(send(admin, 'post', `${pi}/compatibility-rules`, { scope: 'SAME_ROUTINE', effect: 'ALLOW', left: { type: 'INGREDIENT', id: base[0]!.ingredientId }, right: { type: 'INGREDIENT', id: base[1]!.ingredientId }, reasonEn: 'Synthetic', reasonAr: 'تجريبي' }), 201);
    await ok(send(admin, 'post', `${pi}/compatibility-rules/${rule.id}/approve`, { expectedVersion: rule.version }));
    p.cleanser = await product('CLEANSER', 40, { adminPriority: 60 });
    p.cleanser2 = await product('CLEANSER', 30);
    p.cream = await product('MOISTURIZER', 60, { adminPriority: 60 });
    p.cream2 = await product('MOISTURIZER', 50, { ingredients: [...base, { ingredientId: allergen }] });
    p.sunscreen = await product('SUNSCREEN', 80);
    p.serum = await product('SERUM', 100, { skinConcernIds: [map.concern.ACNE], usageFrequency: 'WEEKLY_LIMIT', maxUsesPerWeek: 2, useMorning: false });
  }, 60_000);
  beforeEach(async () => { await prisma.backgroundJob.deleteMany({ where: { type: 'ROUTINE_REMINDER' } }); });
  afterAll(async () => { await prisma.$disconnect(); });

  describe('generation', () => {
    it('makes a complete routine, shows approved instructions and never a score', async () => {
      const who = await customer({ budget: 500 });
      const res = await ok(send(who, 'post', '/routines', {}), 201);
      expect(res).toMatchObject({ outcome: 'COMPLETE', reasons: [], routine: { isActive: true, state: { status: 'CURRENT', reasons: [] }, complexity: 'BASIC', cost: { currency: 'SAR', estimated: 180, current: 180, budget: 500, limitedByBudget: false } } });
      expect(productsOf(res.routine)).toEqual([p.cleanser, p.cream, p.sunscreen, p.cleanser, p.cream]);
      expect(stepOf(res.routine, 'SUNSCREEN')).toMatchObject({ order: 3, isRequired: true, usage: { status: 'CURRENT', frequency: 'DAILY', instructionsEn: 'How to use SUNSCREEN 80' }, reasons: [{ code: 'MATCHES_SKIN_TYPE' }] });
      expect(JSON.stringify(res)).not.toMatch(/score|priority|safetyVersion/i);
      expect(await current(who)).toEqual(res.routine);
    });

    it('is the same for customers with the same answers', async () => {
      const made = await Promise.all([customer({ budget: 165 }), customer({ budget: 165 })].map(async (who) => productsOf(await generate(await who))));
      expect(made[0]).toEqual(made[1]);
      expect(made[0]).toEqual([p.cleanser2, p.cream2, p.sunscreen, p.cleanser2, p.cream2]); // only 30 + 50 + 80 fits
    });

    it('says why when nothing may be chosen, saves nothing and keeps the routine the customer has', async () => {
      const nobody = await user();
      expect(await ok(send(nobody, 'post', '/routines', {}))).toMatchObject({ outcome: 'BLOCKED', reasons: [{ code: 'NO_PROFILE' }], routine: null });
      const undecided = await user();
      await profile(undecided);
      expect(await ok(send(undecided, 'post', '/routines', {}))).toMatchObject({ outcome: 'BLOCKED', reasons: [{ code: 'PERSONALIZATION_NOT_ALLOWED' }] });

      const who = await customer();
      const kept = await generate(who);
      await profile(who, { allergies: { selection: ['NOT_SURE'] } });
      expect(await ok(send(who, 'post', '/routines', {}))).toMatchObject({ outcome: 'BLOCKED', reasons: [{ code: 'ALLERGY_INFORMATION_INSUFFICIENT' }] });
      const now = await ok(send(who, 'get', '/routines/current'));
      expect(now).toMatchObject({ routine: { id: kept.id, state: { status: 'NEEDS_REVIEW' } }, readiness: { canGenerate: false } });
      expect(stepOf(now.routine, 'CLEANSER').usage).toMatchObject({ status: 'WITHDRAWN', instructionsEn: null, instructionsAr: null });
      expect(await prisma.routine.count({ where: { userId: { in: [nobody.id, undecided.id] } } })).toBe(0);
    });

    it('leaves out a declared allergen even when the customer owns the product', async () => {
      const who = await customer({ allergies: { selection: ['KNOWN'], ingredientIds: [allergen] } });
      await ok(send(who, 'put', `/skin-profile/owned-products/${p.cream2}`, {}));
      expect(productsOf(await generate(who))).not.toContain(p.cream2);
    });

    it('uses owned products first, without their price or stock, unless asked not to', async () => {
      const who = await customer({ budget: 120 });
      const soldOut = await product('MOISTURIZER', 900, {}, 0);
      await ok(send(who, 'put', `/skin-profile/owned-products/${soldOut}`, {}));
      const made = await generate(who);
      expect(productsOf(made)).toEqual([p.cleanser, soldOut, p.sunscreen, p.cleanser, soldOut]);
      expect(made.cost.estimated).toBe(120);
      expect(productsOf(await generate(who, { useOwnedProducts: false }))).not.toContain(soldOut);
    });

    it('explains the step a budget has no room for and never goes over it', async () => {
      const made = await ok(send(await customer({ budget: 100 }), 'post', '/routines', {}), 201);
      expect(made).toMatchObject({ outcome: 'PARTIAL', routine: { status: 'PARTIAL', cost: { limitedByBudget: true } } });
      expect(made.routine.cost.estimated).toBeLessThanOrEqual(100);
      expect(steps(made.routine).filter((s) => !s.product).every((s) => s.unavailable.code === 'BUDGET_LIMIT')).toBe(true);
    });

    it('adds the serum only to a complete routine, once, with its weekly limit', async () => {
      const made = await generate(await customer({ routineComplexity: 'COMPLETE' }));
      expect(steps(made).filter((s) => s.code === 'SERUM')).toEqual([expect.objectContaining({ period: 'NIGHT', isRequired: false, canChooseDays: true, scheduledDays: null, usage: expect.objectContaining({ maxUsesPerWeek: 2 }) })]);
    });

    it('gives general care only products confirmed for it', async () => {
      const unconfirmed = await product('CLEANSER', 20, { adminPriority: 100, generalCare: 'UNKNOWN' });
      expect(productsOf(await generate(await customer({ budget: 500 })))).toContain(unconfirmed);
      const young = await generate(await customer({ ageRange: 'UNDER_18', budget: 500 }));
      expect(young).toMatchObject({ carePath: 'GENERAL_CARE', notices: expect.arrayContaining([expect.objectContaining({ code: 'GENERAL_CARE_ONLY' })]) });
      expect(productsOf(young)).not.toContain(unconfirmed);
      await prisma.product.update({ where: { id: unconfirmed }, data: { status: 'ARCHIVED' } });
    });
  });

  describe('concurrency', () => {
    it('many customers make their first routine at once without getting in each other\'s way (3 rounds of 20)', async () => {
      const spy = vi.spyOn(RoutinePlanner.prototype, 'plan');
      for (let round = 0; round < 3; round += 1) {
        const people = await Promise.all(Array.from({ length: 20 }, () => customer()));
        spy.mockClear();
        const results = await Promise.all(people.map((who) => send(who, 'post', '/routines', {})));
        expect(results.map((r) => r.status), `round ${round}`).toEqual(Array(20).fill(201));
        // Planned once each: nobody had to start again because of somebody else.
        expect(spy, `round ${round}`).toHaveBeenCalledTimes(20);
      }
      spy.mockRestore();
    });

    it('10 generations at once leave exactly one active routine and an unbroken history', async () => {
      const who = await customer();
      const results = await Promise.all(Array.from({ length: 10 }, () => send(who, 'post', '/routines', {})));
      for (const r of results) expect([201, 409], JSON.stringify(r.body)).toContain(r.status);
      const created = results.filter((r) => r.status === 201).length;
      expect(created).toBeGreaterThan(0);
      expect(await activeRows(who)).toHaveLength(1);
      const all = await prisma.routine.findMany({ where: { userId: who.id } });
      expect(all).toHaveLength(created);
      expect(new Set(all.map((r) => r.replacedRoutineId)).size).toBe(created); // each replaced a different one
    });

    it('10 requests with one key create one routine; the key cannot be used for something else', async () => {
      const who = await customer();
      const key = { 'Idempotency-Key': generateUuidV7() };
      const results = await Promise.all(Array.from({ length: 10 }, () => send(who, 'post', '/routines', {}, key)));
      expect(results.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 200, 200, 200, 200, 200, 201]);
      expect(new Set(results.map((r) => r.body.data.routine.id)).size).toBe(1);
      expect(await prisma.routine.count({ where: { userId: who.id } })).toBe(1);
      await refused(send(who, 'post', '/routines', { useOwnedProducts: false }, key), 409, 'IDEMPOTENCY_KEY_CONFLICT');
      expect(await ok(send(await customer(), 'post', '/routines', {}, key), 201)).toMatchObject({ outcome: 'COMPLETE' }); // another customer's key is their own
    });

    it('a saved routine always belongs to the answers it names, however saving races (15 trials)', async () => {
      const who = await customer();
      for (let trial = 0; trial < 15; trial += 1) {
        const [made] = await Promise.all([send(who, 'post', '/routines', {}), profile(who, { allergies: trial % 2 ? { selection: ['NONE'] } : { selection: ['KNOWN'], ingredientIds: [allergen] } })]);
        if (trial === 7) await prisma.routine.deleteMany({ where: { userId: who.id, activeUserId: null } }); // stay under the daily limit
        expect([201, 409]).toContain(made.status);
        const now = await current(who);
        const { version } = await ok(send(who, 'get', '/skin-profile/details'));
        if (now) expect(now.state.status === 'CURRENT').toBe(now.basedOn.profileVersion === version);
      }
    });

    it('deleting skin data or the account at the same moment leaves nothing behind (15 trials)', async () => {
      for (let trial = 0; trial < 15; trial += 1) {
        const who = await customer();
        await Promise.all([send(who, 'post', '/routines', {}), send(who, 'post', '/routines', {}), ok(send(who, 'delete', '/skin-profile/data'))]);
        expect(await prisma.routine.count({ where: { userId: who.id } }), `trial ${trial}`).toBe(0);
      }
    });

    it('a withdrawn approval is never shown as current, whichever comes first (10 trials)', async () => {
      const mask = await product('CLEANSER', 25, { adminPriority: 100 });
      for (let trial = 0; trial < 10; trial += 1) {
        const who = await customer();
        await Promise.all([send(who, 'post', '/routines', {}), change(mask, { instructionsEn: `Changed ${trial}` })]);
        const now = await current(who);
        if (now && productsOf(now).includes(mask)) expect(now.state.status).toBe('NEEDS_REVIEW');
        await approve(mask);
        const after = await current(who); // approved again, but not what the customer was shown
        if (after && productsOf(after).includes(mask)) expect(after.state).toMatchObject({ status: 'NEEDS_REVIEW', reasons: [{ code: 'PRODUCT_INFORMATION_CHANGED' }] });
      }
      await prisma.product.update({ where: { id: mask }, data: { status: 'ARCHIVED' } });
    });

    it('stops at the daily limit', async () => {
      const who = await customer();
      await generate(who);
      await prisma.routine.createMany({ data: Array.from({ length: 29 }, () => ({ id: generateUuidV7(), userId: who.id, engineVersion: 'rules-v1' })) });
      await refused(send(who, 'post', '/routines', {}), 429);
    });
  });

  describe('alternatives and swaps', () => {
    it('offers only products that pass every check with the rest of the routine, similar ones first', async () => {
      const similar = await product('CLEANSER', 35);
      await ok(send(admin, 'put', `${pi}/products/${p.cleanser}/relations`, { expectedVersion: await reviewOf(p.cleanser!), similar: [{ productId: similar }], complementary: [] }));
      const who = await customer({ budget: 200 });
      const made = await generate(who);
      const step = stepOf(made, 'CLEANSER');
      const { items } = await ok(send(who, 'get', `/routines/${made.id}/steps/${step.id}/alternatives`));
      expect(items.map((i: any) => [i.product.id, i.isSimilar])).toEqual([[similar, true], [p.cleanser2, false]]);
      // 180 is the routine now; one new cleanser next to the old one, or instead of it in both halves of the day.
      expect(items[1].appliesTo).toEqual([{ applyTo: 'SAME_PRODUCT', routineCost: 170 }]);
      expect(JSON.stringify(items)).not.toMatch(/score/i);
      await prisma.product.update({ where: { id: similar }, data: { status: 'ARCHIVED' } });
    });

    it('replaces the product in a new routine and leaves the earlier one as it was', async () => {
      const who = await customer();
      const made = await generate(who);
      const before = await prisma.routineStep.findMany({ where: { routineId: made.id }, orderBy: { id: 'asc' } });
      const swapped = await ok(send(who, 'patch', `/routines/${made.id}/steps/${stepOf(made, 'CLEANSER').id}`, { expectedVersion: made.version, productId: p.cleanser2, applyTo: 'SAME_PRODUCT' }));
      expect(productsOf(swapped)).toEqual([p.cleanser2, p.cream, p.sunscreen, p.cleanser2, p.cream]);
      expect(swapped).toMatchObject({ isActive: true, replacedRoutineId: made.id, state: { status: 'CURRENT' }, cost: { estimated: 170 } });
      expect(await prisma.routineStep.findMany({ where: { routineId: made.id }, orderBy: { id: 'asc' } })).toEqual(before);
      expect(await ok(send(who, 'get', `/routines/${made.id}`))).toMatchObject({ isActive: false, state: { status: 'ARCHIVED' } });
      await refused(send(who, 'patch', `/routines/${made.id}/steps/${stepOf(made, 'CLEANSER').id}`, { expectedVersion: made.version, productId: p.cleanser2 }), 409, 'ROUTINE_NOT_ACTIVE');
    });

    it('refuses what was not offered: another step’s product, an allergen, an unapproved product, over budget', async () => {
      const draft = await product('MOISTURIZER', 10);
      await change(draft, { instructionsEn: 'Changed and not approved' });
      const dear = await product('MOISTURIZER', 400);
      const who = await customer({ allergies: { selection: ['KNOWN'], ingredientIds: [allergen] }, budget: 200 });
      const made = await generate(who);
      const path = `/routines/${made.id}/steps/${stepOf(made, 'MOISTURIZER').id}`;
      for (const productId of [p.sunscreen, p.cream2, draft, dear, generateUuidV7()]) {
        await refused(send(who, 'patch', path, { expectedVersion: made.version, productId, applyTo: 'SAME_PRODUCT' }), 409, 'ALTERNATIVE_NOT_AVAILABLE');
      }
      await prisma.product.updateMany({ where: { id: { in: [draft, dear] } }, data: { status: 'ARCHIVED' } });
    });

    it('of two swaps at once exactly one happens; the other is told to reload (10 trials)', async () => {
      const who = await customer();
      let made = await generate(who);
      for (let trial = 0; trial < 10; trial += 1) {
        const now = stepOf(made, 'CLEANSER');
        const productId = now.product.id === p.cleanser ? p.cleanser2 : p.cleanser;
        const swap = () => send(who, 'patch', `/routines/${made.id}/steps/${now.id}`, { expectedVersion: made.version, productId, applyTo: 'SAME_PRODUCT' });
        const results = await Promise.all([swap(), swap()]);
        expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
        expect(await activeRows(who)).toHaveLength(1);
        made = await current(who);
      }
    });

    it('asks for a new routine when the answers have changed, and can repair a routine under review', async () => {
      const temporary = await product('CLEANSER', 20, { adminPriority: 100 });
      const who = await customer();
      const made = await generate(who);
      expect(stepOf(made, 'CLEANSER').product.id).toBe(temporary);
      await prisma.product.update({ where: { id: temporary }, data: { status: 'ARCHIVED' } });
      const broken = await current(who);
      expect(broken.state).toMatchObject({ status: 'NEEDS_REVIEW', reasons: [{ code: 'NO_LONGER_OFFERED' }] });
      expect(stepOf(broken, 'CLEANSER')).toMatchObject({ review: [{ code: 'NO_LONGER_OFFERED' }], usage: { status: 'WITHDRAWN', instructionsEn: null } });
      expect(stepOf(broken, 'MOISTURIZER').usage.status).toBe('CURRENT');
      const fixed = await ok(send(who, 'patch', `/routines/${made.id}/steps/${stepOf(made, 'CLEANSER').id}`, { expectedVersion: made.version, productId: p.cleanser, applyTo: 'SAME_PRODUCT' }));
      expect(fixed.state.status).toBe('CURRENT');
      await profile(who, { sensitivity: 'HIGH' });
      expect((await current(who)).state).toMatchObject({ status: 'OUTDATED', reasons: [{ code: 'PROFILE_CHANGED' }] });
      await refused(send(who, 'get', `/routines/${fixed.id}/steps/${stepOf(fixed, 'CLEANSER').id}/alternatives`), 409, 'ROUTINE_OUTDATED');
    });
  });

  describe('lifecycle and ownership', () => {
    it('archives, lists, activates and deletes', async () => {
      const who = await customer();
      const [first, second] = [await generate(who), await generate(who)];
      const list = await ok(send(who, 'get', '/routines'));
      expect(list.items.map((r: any) => [r.id, r.isActive])).toEqual([[second.id, true], [first.id, false]]);
      const archivedFirst = await ok(send(who, 'get', `/routines/${first.id}`));
      expect(stepOf(archivedFirst, 'CLEANSER').usage).toMatchObject({ status: 'HISTORICAL', instructionsEn: 'How to use CLEANSER 40' });
      expect(await ok(send(who, 'post', `/routines/${first.id}/activate`, { expectedVersion: archivedFirst.version }))).toMatchObject({ isActive: true, state: { status: 'CURRENT' } });
      expect(await activeRows(who)).toMatchObject([{ id: first.id }]);
      await refused(send(who, 'post', `/routines/${first.id}/archive`, { expectedVersion: 1 }), 409, 'STALE_VERSION');
      await ok(send(who, 'post', `/routines/${first.id}/archive`, { expectedVersion: (await current(who)).version }));
      expect(await current(who)).toBeNull();
      await ok(send(who, 'delete', `/routines/${first.id}`));
      expect(await prisma.routine.findMany({ where: { userId: who.id } })).toMatchObject([{ id: second.id, replacedRoutineId: null }]);
    });

    it('does not bring back a routine that no longer matches', async () => {
      const who = await customer();
      const first = await generate(who);
      await profile(who, { sensitivity: 'HIGH' });
      const second = await generate(who);
      await refused(send(who, 'post', `/routines/${first.id}/activate`, { expectedVersion: 2 }), 409, 'ROUTINE_OUTDATED');
      expect(await activeRows(who)).toMatchObject([{ id: second.id }]);
    });

    it('hides other customers’ routines on every path and needs a signed-in customer', async () => {
      const [owner, stranger] = [await customer(), await customer()];
      const made = await generate(owner);
      const step = stepOf(made, 'CLEANSER').id;
      const schedule = { expectedVersion: 1, morningTime: null, eveningTime: null, timezone: null, remindersEnabled: false };
      const calls: Array<[Method, string, object?]> = [
        ['get', ''], ['delete', ''], ['put', '/schedule', schedule], ['post', '/activate', { expectedVersion: 1 }], ['post', '/archive', { expectedVersion: 1 }], ['post', '/cart', {}],
        ['get', `/steps/${step}/alternatives`], ['patch', `/steps/${step}`, { expectedVersion: 1, productId: p.cleanser2 }],
      ];
      for (const [method, path, body] of calls) {
        await refused(send(stranger, method, `/routines/${made.id}${path}`, body), 404);
        await refused(send(null, method, `/routines/${made.id}${path}`, body), 401);
      }
      expect(await current(owner)).toEqual(made);
      // Rows of the old seed file are not routines of the engine.
      const old = await prisma.routine.create({ data: { id: generateUuidV7(), userId: owner.id, name: 'My AI Routine' } });
      await refused(send(owner, 'get', `/routines/${old.id}`), 404);
      expect((await ok(send(owner, 'get', '/routines'))).pagination.total).toBe(1);
    });

    it('is erased with the skin data, including its notifications, and leaves orders and other customers alone', async () => {
      const [who, other] = [await customer(), await customer()];
      await Promise.all([generate(who), generate(other)]);
      for (const { id } of [who, other]) await prisma.notification.create({ data: { id: generateUuidV7(), userId: id, type: 'ROUTINE', title: 'x', body: 'x' } });
      await prisma.notification.create({ data: { id: generateUuidV7(), userId: who.id, type: 'PROMOTION', title: 'x', body: 'x' } });
      await ok(send(who, 'delete', '/skin-profile/data'));
      expect(await prisma.routine.count({ where: { userId: who.id } })).toBe(0);
      expect((await prisma.notification.findMany({ where: { userId: who.id } })).map((n) => n.type)).toEqual(['PROMOTION']);
      expect([await prisma.routine.count({ where: { userId: other.id } }), await prisma.notification.count({ where: { userId: other.id, type: 'ROUTINE' } })]).toEqual([1, 1]);
    });
  });

  describe('schedule and reminders', () => {
    const at = { morningTime: '08:00', eveningTime: '21:30', timezone: 'Asia/Riyadh', remindersEnabled: true };
    const HOUR = 3_600_000;
    const reminders = (id: string) => prisma.backgroundJob.findMany({ where: { type: 'ROUTINE_REMINDER', dedupeKey: { startsWith: `routine-reminder:${id}:` } }, orderBy: { runAt: 'asc' } });
    const inbox = (who: Actor) => prisma.notification.findMany({ where: { userId: who.id, type: 'ROUTINE' } });

    it('are off until the customer turns them on, and never chooses days for a limited product', async () => {
      const who = await customer({ routineComplexity: 'COMPLETE', morningTime: '07:00', timezone: 'Asia/Riyadh' });
      const made = await generate(who);
      expect(made.schedule).toEqual({ morningTime: '07:00', eveningTime: null, timezone: 'Asia/Riyadh', remindersEnabled: false });
      expect(await reminders(made.id)).toHaveLength(0);
      const serum = stepOf(made, 'SERUM', 'NIGHT');
      const save = (body: object) => send(who, 'put', `/routines/${made.id}/schedule`, { ...at, expectedVersion: made.version, ...body });
      expect((await refused(save({ steps: [{ stepId: serum.id, days: [1, 3, 5] }] }), 422)).errors).toEqual([{ path: 'steps.0.days', message: 'This product may be used up to 2 times a week' }]);
      await refused(save({ steps: [{ stepId: stepOf(made, 'CLEANSER').id, days: [1] }] }), 422);
      await refused(save({ steps: [{ stepId: generateUuidV7(), days: [1] }] }), 422);
      await refused(save({ timezone: null }), 422);
      await refused(save({ morningTime: null, eveningTime: null }), 422);
      const saved = await ok(save({ steps: [{ stepId: serum.id, days: [4, 1] }] }));
      expect(saved).toMatchObject({ version: 2, schedule: at });
      expect(stepOf(saved, 'SERUM', 'NIGHT').scheduledDays).toEqual([1, 4]);
      await refused(save({}), 409, 'STALE_VERSION');
      // The choices stay with the product in the next routine.
      const next = await generate(who);
      expect(next.schedule).toEqual(at);
      expect(stepOf(next, 'SERUM', 'NIGHT').scheduledDays).toEqual([1, 4]);
      expect(await reminders(next.id)).toHaveLength(2);
    });

    it('sends one neutral notification a day, also when two workers run the job, and then waits for the next day', async () => {
      const who = await customer();
      const made = await generate(who);
      await ok(send(who, 'put', `/routines/${made.id}/schedule`, { ...at, expectedVersion: 1, eveningTime: null }));
      const [job] = await reminders(made.id);
      expect(job!.runAt.toISOString()).toMatch(/T05:00:00.000Z$/);
      const due = new Date(job!.runAt.getTime() + 60_000);
      const second = new JobQueue(prisma, { workerId: 'second', paused: () => false });
      createApp({ config: env, appInfo, prisma, jobs: second, orderIntegration: { async confirm() {}, async ensureShipment() {} }, erpSource: {} as InbucoCatalogSource });
      await Promise.all([jobs.runDue(20, due), second.runDue(20, due)]);
      const sent = await inbox(who);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ title: 'Morning routine', data: expect.objectContaining({ event: 'ROUTINE_REMINDER', routineId: made.id }) });
      // Shown on a locked screen: no product, skin type, concern or allergy.
      expect(`${sent[0]!.title} ${sent[0]!.body}`).not.toMatch(/Synthetic|oily|acne|allerg/i);
      expect((await reminders(made.id))[0]!.runAt.getTime()).toBe(job!.runAt.getTime() + 24 * HOUR);
    });

    it('stays silent when it is late, under review, turned off, replaced or erased', async () => {
      const temporary = await product('CLEANSER', 20, { adminPriority: 100 });
      const start = async () => {
        const who = await customer();
        const made = await generate(who);
        const saved = await ok(send(who, 'put', `/routines/${made.id}/schedule`, { ...at, expectedVersion: 1, eveningTime: null }));
        const [job] = await reminders(made.id);
        return { who, made, saved, key: job!.dedupeKey, due: new Date(job!.runAt.getTime() + 60_000) };
      };
      const [late, off, replaced, erased, blocked, review] = [await start(), await start(), await start(), await start(), await start(), await start()];
      await ok(send(off.who, 'put', `/routines/${off.made.id}/schedule`, { ...at, expectedVersion: off.saved.version, remindersEnabled: false }));
      await generate(replaced.who);
      await ok(send(erased.who, 'delete', '/skin-profile/data'));
      await allow(blocked.who, false);
      await prisma.product.update({ where: { id: temporary }, data: { status: 'ARCHIVED' } });
      await jobs.runByDedupeKey(late.key, new Date(late.due.getTime() + 2 * HOUR));
      for (const x of [off, replaced, erased, blocked, review]) await jobs.runByDedupeKey(x.key, x.due);
      for (const [name, x] of Object.entries({ late, off, replaced, erased, blocked, review })) expect(await inbox(x.who), name).toHaveLength(0);
      // Erasing also removes the waiting job itself.
      const state = async (key: string) => (await prisma.backgroundJob.findUnique({ where: { dedupeKey: key } }))?.status ?? 'GONE';
      expect(await Promise.all([late, off, replaced, erased, blocked, review].map((x) => state(x.key)))).toEqual(['PENDING', 'SUCCEEDED', 'SUCCEEDED', 'GONE', 'PENDING', 'PENDING']);
    });

    it('keeps reminding a customer for months although single runs fail now and then', async () => {
      const who = await customer();
      const made = await generate(who);
      await ok(send(who, 'put', `/routines/${made.id}/schedule`, { ...at, expectedVersion: 1, eveningTime: null }));
      const { id } = (await reminders(made.id))[0]!;
      // More separate failures than one run has attempts. Each is followed by a run that worked.
      for (let i = 0; i < 6; i += 1) {
        await prisma.backgroundJob.update({ where: { id }, data: { runAt: new Date(Date.now() - 1000), attempts: 1, lastError: 'Synthetic failure' } });
        await jobs.runDue(50);
        expect(await prisma.backgroundJob.findUniqueOrThrow({ where: { id } }), `run ${i}`).toMatchObject({ status: 'PENDING', attempts: 0 });
      }
    });

    it('never leaves a reminder behind when the routine is erased, deleted or no longer allowed at the moment it is sent (15 trials)', async () => {
      for (let trial = 0; trial < 15; trial += 1) {
        const who = await customer();
        const made = await generate(who);
        await ok(send(who, 'put', `/routines/${made.id}/schedule`, { ...at, expectedVersion: 1, eveningTime: null }));
        const [job] = await reminders(made.id);
        const due = new Date(job!.runAt.getTime() + 60_000);
        const end = [() => send(who, 'delete', '/skin-profile/data'), () => send(who, 'delete', `/routines/${made.id}`), () => allow(who, false)][trial % 3]!;
        await Promise.all([jobs.runByDedupeKey(job!.dedupeKey, due), end()]);
        if (trial % 3 === 0) {
          expect(await inbox(who), `trial ${trial}`).toHaveLength(0);
          await jobs.runByDedupeKey(job!.dedupeKey, new Date(due.getTime() + 24 * HOUR));
        }
        // Whatever won the race, nothing is sent the next day.
        const sent = (await inbox(who)).length;
        await jobs.runDue(50, new Date(due.getTime() + 24 * HOUR));
        expect((await inbox(who)).length, `trial ${trial}`).toBe(sent);
        await prisma.backgroundJob.deleteMany({ where: { type: 'ROUTINE_REMINDER' } });
      }
    });
  });

  describe('cart', () => {
    const quantities = async (who: Actor) => Object.fromEntries((await ok(send(who, 'get', '/cart'))).items.map((i: any) => [i.productId, i.quantity]));

    it('adds every product once, skips owned ones, and repeating it changes nothing', async () => {
      const who = await customer();
      await ok(send(who, 'put', `/skin-profile/owned-products/${p.cream}`, {}));
      const made = await generate(who);
      const add = (body: object = {}) => send(who, 'post', `/routines/${made.id}/cart`, body);
      const first = await ok(add());
      expect(Object.fromEntries(first.items.map((i: any) => [i.productId, i.outcome]))).toEqual({ [p.cleanser!]: 'ADDED', [p.cream!]: 'ALREADY_OWNED', [p.sunscreen!]: 'ADDED' });
      await Promise.all([ok(add()), ok(add())]);
      expect(await quantities(who)).toEqual({ [p.cleanser!]: 1, [p.sunscreen!]: 1 });
      await refused(add({ stepIds: [generateUuidV7()] }), 400);
    });

    it('adds only the required products, or an owned one the customer chose to buy again', async () => {
      const who = await customer({ routineComplexity: 'COMPLETE' });
      await ok(send(who, 'put', `/skin-profile/owned-products/${p.cream}`, {}));
      const made = await generate(who);
      expect(stepOf(made, 'SERUM', 'NIGHT')).toMatchObject({ isRequired: false });
      const add = (body: object) => send(who, 'post', `/routines/${made.id}/cart`, body);
      await ok(add({ scope: 'REQUIRED' }));
      expect(await quantities(who)).toEqual({ [p.cleanser!]: 1, [p.sunscreen!]: 1 });
      expect((await refused(add({ includeOwned: true }), 422)).errors[0].path).toBe('includeOwned');
      expect((await ok(add({ stepIds: [stepOf(made, 'MOISTURIZER').id], includeOwned: true }))).items).toEqual([{ productId: p.cream, outcome: 'ADDED' }]);
      expect(await quantities(who)).toEqual({ [p.cleanser!]: 1, [p.sunscreen!]: 1, [p.cream!]: 1 });
    });

    it('two first taps at the same time still put one of each in the cart (10 trials)', async () => {
      for (let trial = 0; trial < 10; trial += 1) {
        const who = await customer();
        const made = await generate(who);
        await Promise.all([1, 2].map(() => ok(send(who, 'post', `/routines/${made.id}/cart`, { stepIds: [stepOf(made, 'CLEANSER').id] }))));
        expect(await quantities(who), `trial ${trial}`).toEqual({ [p.cleanser!]: 1 });
      }
    });

    it('reports a sold-out product and refuses a routine under review', async () => {
      const last = await product('CLEANSER', 20, { adminPriority: 100 }, 1);
      const who = await customer();
      const made = await generate(who);
      await prisma.inventory.updateMany({ where: { productId: last }, data: { erpAvailable: 0 } });
      expect(await current(who)).toMatchObject({ state: { status: 'CURRENT' } });
      expect((await ok(send(who, 'post', `/routines/${made.id}/cart`, { stepIds: [stepOf(made, 'CLEANSER').id] }))).items).toEqual([{ productId: last, outcome: 'OUT_OF_STOCK' }]);
      await prisma.product.update({ where: { id: last }, data: { status: 'ARCHIVED' } });
      await refused(send(who, 'post', `/routines/${made.id}/cart`, {}), 409, 'ROUTINE_NEEDS_REVIEW');
    });
  });

  describe('changes from INBUCO', () => {
    const sync = new ErpSyncService({ prisma, source: {} as InbucoCatalogSource });
    let clock = 0;
    /** A product that INBUCO knows, approved, and a routine of a customer that contains it. */
    async function sold() {
      const id = await product('CLEANSER', 35, { adminPriority: 95 });
      const remote = {
        id: `sr-${id}`, sku: `SR-${id}`, barcode: `628${Date.now()}${(clock += 1)}`.slice(0, 18), nameAr: 'غسول', nameEn: 'Synthetic from INBUCO', descriptionAr: null, descriptionEn: null, brand: 'Synthetic Brand A', categoryId: null,
        imageUrl: null, price: 35, currency: 'SAR', pricesIncludeVat: true, vatRate: 15, available: 10, branches: [], active: true, updatedAt: '',
      };
      const receive = async (changes: Partial<Record<keyof typeof remote, unknown>> = {}) => {
        clock += 1;
        Object.assign(remote, changes, { updatedAt: new Date(Date.UTC(2027, 0, 1) + clock * 60_000).toISOString() });
        await sync.applyProductNotification([{ ...remote }] as Parameters<ErpSyncService['applyProductNotification']>[0]);
      };
      await receive();
      const who = await customer();
      const made = await generate(who);
      expect(stepOf(made, 'CLEANSER').product.id).toBe(id);
      const review = async () => ok(send(admin, 'get', `${pi}/products/${id}`));
      return { id, who, made, receive, review };
    }

    it('price, name, picture, stock and visibility reach the saved routine at once and never touch the approval', async () => {
      const { id, who, made, receive, review } = await sold();
      const approved = (await review()).review;
      expect(approved).toMatchObject({ status: 'APPROVED', approvalCurrent: true });

      await receive({ price: 25, nameEn: 'Synthetic renamed', imageUrl: 'https://img.invalid/new.webp' });
      let now = await current(who);
      expect(stepOf(now, 'CLEANSER').product).toMatchObject({ id, name: 'Synthetic renamed', price: 25, imageUrl: 'https://img.invalid/new.webp' });
      expect(now.cost).toMatchObject({ estimated: made.cost.estimated, current: made.cost.current - 10 });
      expect(now.state.status).toBe('CURRENT');

      await receive({ available: 0 });
      now = await current(who);
      expect([now.state.status, stepOf(now, 'CLEANSER').product.availability]).toEqual(['CURRENT', 'OUT_OF_STOCK']);
      expect(productsOf(await generate(await customer()))).not.toContain(id);
      await sync.applyStockNotification([{ id: `sr-${id}`, sku: `SR-${id}`, price: 25, available: 4, branches: [], active: true }] as unknown as Parameters<ErpSyncService['applyStockNotification']>[0], new Date(Date.now() + 86_400_000));
      expect(stepOf(await current(who), 'CLEANSER').product.availability).toBe('IN_STOCK');

      await receive({ active: false });
      now = await current(who);
      expect([now.state.status, stepOf(now, 'CLEANSER').product.availability]).toEqual(['NEEDS_REVIEW', 'NOT_SOLD']);
      await refused(send(who, 'post', `/routines/${made.id}/cart`, {}), 409, 'ROUTINE_NEEDS_REVIEW');
      await receive({ active: true, available: 4 });
      expect((await current(who)).state.status).toBe('CURRENT');

      await receive();
      await receive();
      expect((await review()).review).toEqual(approved);
      await receive({ active: false });
    });

    it.each([
      ['SKU', { sku: 'SR-REPLACED' }],
      ['barcode', { barcode: '6289999999999' }],
      ['brand', { brand: 'Synthetic Brand B' }],
    ])('a different %s withdraws the approval, and routines with the product stop until somebody has checked it', async (name, change) => {
      const { id, who, made, receive, review } = await sold();
      await receive(change);
      const { review: withdrawn } = await review();
      expect(withdrawn).toMatchObject({ status: 'PENDING_REVIEW', approvalCurrent: false });
      expect(withdrawn.note).toContain(name);
      const now = await current(who);
      expect(now.state.status).toBe('NEEDS_REVIEW');
      expect(stepOf(now, 'CLEANSER').usage.status).toBe('WITHDRAWN');
      await refused(send(who, 'post', `/routines/${made.id}/cart`, {}), 409, 'ROUTINE_NEEDS_REVIEW');
      expect(productsOf(await generate(await customer()))).not.toContain(id);
      // The same data again does not withdraw anything a second time.
      await receive();
      expect((await review()).review.version).toBe(withdrawn.version);
      await receive({ active: false });
    });
  });

  describe('release switch', () => {
    it('refuses every customer endpoint except deletion and sends nothing while the feature is off', async () => {
      const who = await customer();
      const made = await generate(who);
      await ok(send(who, 'put', `/routines/${made.id}/schedule`, { morningTime: '08:00', eveningTime: null, timezone: 'Asia/Riyadh', remindersEnabled: true, expectedVersion: 1 }));
      const job = await prisma.backgroundJob.findFirstOrThrow({ where: { type: 'ROUTINE_REMINDER', dedupeKey: { startsWith: `routine-reminder:${made.id}:` } } });

      const offJobs = new JobQueue(prisma, { workerId: 'off', paused: () => false });
      const off = createApp({ config: { ...env, SKIN_ROUTINE_ENABLED: false }, appInfo, prisma, jobs: offJobs, orderIntegration: { async confirm() {}, async ensureShipment() {} }, erpSource: {} as InbucoCatalogSource });
      const call = (method: Method, path: string) => request(off)[method](`/api/v1${path}`).set({ Authorization: `Bearer ${who.token}` });
      expect((await request(off).get('/api/v1/features')).body.data).toEqual({ skinRoutine: false, personalizedRecommendations: true });
      const step = steps(made)[0].id;
      for (const [method, path] of [
        ['post', ''], ['get', ''], ['get', '/current'], ['get', `/${made.id}`], ['get', `/${made.id}/steps/${step}/alternatives`], ['patch', `/${made.id}/steps/${step}`], ['put', `/${made.id}/schedule`],
        ['post', `/${made.id}/activate`], ['post', `/${made.id}/archive`], ['post', `/${made.id}/cart`],
      ] as Array<[Method, string]>) {
        const res = await call(method, `/routines${path}`);
        expect([res.status, res.body.error?.details?.reason], `${method} ${path}`).toEqual([403, 'FEATURE_NOT_AVAILABLE']);
      }
      expect((await request(off).get('/api/v1/routines/current')).status).toBe(401);
      await offJobs.runByDedupeKey(job.dedupeKey, new Date(job.runAt.getTime() + 60_000));
      expect(await prisma.notification.count({ where: { userId: who.id, type: 'ROUTINE' } })).toBe(0);
      expect((await call('delete', `/routines/${made.id}`)).status).toBe(200);
      expect(await prisma.routine.count({ where: { userId: who.id } })).toBe(0);
    });
  });

  describe('administration', () => {
    it('shows how far the approved data reaches, without any customer data', async () => {
      const coverage = await ok(send(viewer, 'get', '/admin/skin-routine/coverage'));
      const cleanser = coverage.steps.find((s: any) => s.code === 'CLEANSER');
      expect(cleanser).toMatchObject({ isCore: true, classified: expect.any(Number), ready: expect.any(Number), readyInStock: expect.any(Number) });
      expect(cleanser.classified).toBeGreaterThanOrEqual(cleanser.ready);
      expect(cleanser.ready).toBeGreaterThan(0);
      expect(cleanser.skinTypes).toHaveLength(Object.keys(map.type).length);
      expect(coverage.skinTypes.every((t: any) => t.missingCoreSteps.length === 0)).toBe(true);
      const { checked, confirmed, withWarning, blocked, noRule } = coverage.combinations;
      expect(checked).toBeGreaterThan(0);
      expect(confirmed + withWarning + blocked + noRule).toBe(checked);
      expect(confirmed).toBe(checked);
      await refused(send(await user('ADMIN'), 'get', '/admin/skin-routine/coverage'), 403);
    });

    it('checks every structure customers can get, and counts why products are not ready', async () => {
      const { structures, steps: all, templateVersion } = await ok(send(viewer, 'get', '/admin/skin-routine/coverage'));
      expect(templateVersion).toBe((await ok(send(viewer, 'get', '/admin/skin-routine/template'))).current.version);
      expect(structures.map((s: any) => `${s.complexity} ${s.carePath}`)).toEqual(expect.arrayContaining(['BASIC STANDARD', 'COMPLETE STANDARD', 'BASIC GENERAL_CARE']));
      for (const { slots, gaps } of structures) expect(gaps).toEqual(slots.filter((s: any) => s.required && s.ready === 0).map((s: any) => ({ period: s.period, code: s.code })));
      expect(structures.flatMap((s: any) => s.slots.map((slot: any) => slot.period))).toContain('NIGHT');
      expect(all.find((s: any) => s.code === 'SUNSCREEN')).toMatchObject({ morning: expect.any(Number), evening: 0 });

      const draft = await product('CLEANSER', 14);
      const before = (await ok(send(viewer, 'get', '/admin/skin-routine/coverage'))).steps.find((s: any) => s.code === 'CLEANSER');
      await change(draft, { usageFrequency: 'EVERY_OTHER_DAY' });
      const after = (await ok(send(viewer, 'get', '/admin/skin-routine/coverage'))).steps.find((s: any) => s.code === 'CLEANSER');
      expect(after.ready).toBe(before.ready - 1);
      expect(after.needsRevision + after.draft + after.pendingReview).toBe(before.needsRevision + before.draft + before.pendingReview + 1);
      await prisma.product.update({ where: { id: draft }, data: { status: 'ARCHIVED' } });
    });

    const admins = '/admin/skin-routine';
    const profileOf = (over: object = {}) => ({ ageRange: 'AGE_25_35', skinTypeId: map.type.OILY, sensitivity: 'LOW', ...over });

    it('previews with a made-up customer, explains exclusions, and stores nothing', async () => {
      const draft = await product('CLEANSER', 15, { sensitiveSkin: 'NOT_SUITABLE' });
      const before = await prisma.routine.count();
      const preview = await ok(send(viewer, 'post', `${admins}/preview`, { profile: profileOf({ sensitivity: 'HIGH', budget: 400 }) }));
      expect(preview).toMatchObject({ outcome: 'COMPLETE', complexity: 'BASIC', estimatedCost: 180 });
      expect(preview.steps[0]).toMatchObject({ code: 'CLEANSER', selected: { product: { id: p.cleanser } }, gap: null });
      expect(preview.steps[0].candidates[0]).toMatchObject({ product: { id: p.cleanser }, score: expect.any(Number), signals: { priority: 0.6 } });
      expect(preview.steps[0].excluded).toEqual([{ product: expect.objectContaining({ id: draft }), reasons: ['NOT_FOR_SENSITIVE_SKIN'] }]);
      expect(await prisma.routine.count()).toBe(before);
      await refused(send(viewer, 'post', `${admins}/preview`, { profile: { ...profileOf(), userId: admin.id } }), 422);
      expect(preview).toMatchObject({ synthetic: true, blockedBy: [], limits: { candidatesPerStep: expect.any(Number) } });
      await prisma.product.update({ where: { id: draft }, data: { status: 'ARCHIVED' } });
    });

    it('refuses a made-up customer for the same reasons as a real one, and leaves no trace of having been tried', async () => {
      const tables = async () => Promise.all([prisma.routine.count(), prisma.userProfile.count(), prisma.recommendationEvent.count(), prisma.notification.count(), prisma.backgroundJob.count(), prisma.skinIntelligenceCounter.count(), prisma.adminAuditLog.count()]);
      await app.locals.counters.flush();
      const before = await tables();
      const blocked = async (over: object) => {
        const { outcome, blockedBy, steps: shown } = await ok(send(viewer, 'post', `${admins}/preview`, { profile: profileOf(over) }));
        return { outcome, reasons: blockedBy.map((r: any) => r.code), steps: shown.length };
      };
      expect(await blocked({ allergiesUnknown: true })).toEqual({ outcome: 'BLOCKED', reasons: ['ALLERGY_INFORMATION_INSUFFICIENT'], steps: 0 });
      expect(await blocked({ personalization: 'DECLINED' })).toEqual({ outcome: 'BLOCKED', reasons: ['PERSONALIZATION_NOT_ALLOWED'], steps: 0 });
      const young = await ok(send(viewer, 'post', `${admins}/preview`, { profile: profileOf({ ageRange: 'UNDER_18' }) }));
      expect(young).toMatchObject({ carePath: 'GENERAL_CARE', blockedBy: [] });
      const allergic = await ok(send(viewer, 'post', `${admins}/preview`, { profile: profileOf({ allergyIngredientIds: [allergen] }) }));
      expect(allergic.steps.flatMap((s: any) => s.candidates).map((c: any) => c.product.id)).not.toContain(p.cream2);
      await app.locals.counters.flush();
      expect(await tables()).toEqual(before);
    });

    it('changes the limits with their own permission and a record; of two at once one wins', async () => {
      const [reader, editor] = [await user('ADMIN', ['SETTINGS_VIEW']), await user('ADMIN', ['SETTINGS_UPDATE'])];
      const state = await ok(send(reader, 'get', `${admins}/settings`));
      expect(state).toMatchObject({ version: 0, config: { changesPerDay: 30, reminderMaxDelayMinutes: 60 }, updatedBy: null });
      const save = (who: Actor, expectedVersion: number, config: object) => send(who, 'put', `${admins}/settings`, { expectedVersion, config });
      for (const config of [{ changesPerDay: 4, reminderMaxDelayMinutes: 60 }, { changesPerDay: 201, reminderMaxDelayMinutes: 60 }, { changesPerDay: 30.5, reminderMaxDelayMinutes: 60 }, { changesPerDay: 30, reminderMaxDelayMinutes: 14 }, { changesPerDay: 30 }, { ...state.config, requireApproval: false }]) {
        await refused(save(editor, 0, config), 422);
      }
      await refused(save(reader, 0, state.config), 403);
      await refused(save(viewer, 0, state.config), 403);
      await refused(send(viewer, 'get', `${admins}/settings`), 403);
      const results = await Promise.all(Array.from({ length: 5 }, () => save(editor, 0, { changesPerDay: 5, reminderMaxDelayMinutes: 30 })));
      expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409, 409, 409]);
      await refused(save(editor, 0, state.config), 409, 'STALE_VERSION');
      expect(await prisma.adminAuditLog.count({ where: { action: 'ROUTINE_SETTINGS_UPDATED', adminId: editor.id } })).toBe(1);

      const who = await customer();
      for (let i = 0; i < 5; i += 1) await generate(who);
      const limited = await refused(send(who, 'post', '/routines', {}), 429, 'ROUTINE_LIMIT');
      expect(limited.error.details.limit).toBe(5);
      await ok(save(editor, 1, state.config));
      await generate(who);
    });

    it('publishes with the permission of its own, also without the right to approve products', async () => {
      const publisher = await user('ADMIN', ['PRODUCTS_VIEW', 'ROUTINE_TEMPLATE_PUBLISH']);
      const { current: template } = await ok(send(publisher, 'get', `${admins}/template`));
      await refused(send(publisher, 'put', `${admins}/template`, { expectedVersion: template.version + 7, config: template.config }), 409, 'STALE_VERSION');
      await refused(send(publisher, 'post', `${pi}/products/${p.cleanser}/approve`, { expectedVersion: 1 }), 403);
    });

    it('needs permission; a customer is refused', async () => {
      const { current: template } = await ok(send(viewer, 'get', `${admins}/template`));
      await refused(send(viewer, 'put', `${admins}/template`, { expectedVersion: template.version, config: template.config }), 403);
      await refused(send(await user('ADMIN'), 'get', `${admins}/template`), 403);
      await refused(send(await customer(), 'get', `${admins}/template`), 403);
    });

    it('publishes a new version for new routines only; of two at once one wins; an invalid one is refused', async () => {
      const who = await customer();
      const made = await generate(who);
      const { current: template } = await ok(send(admin, 'get', `${admins}/template`));
      const config = structuredClone(template.config);
      config.morning.steps.pop();
      expect((await refused(send(admin, 'put', `${admins}/template`, { expectedVersion: template.version, config }), 422)).errors[0].message).toMatch(/must stay a required step/);
      const next = structuredClone(template.config);
      next.morning.titleEn = 'Start of the day';
      const results = await Promise.all(Array.from({ length: 5 }, () => send(admin, 'put', `${admins}/template`, { expectedVersion: template.version, config: next, note: 'QA' })));
      expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409, 409, 409]);
      expect(await prisma.adminAuditLog.count({ where: { action: 'ROUTINE_TEMPLATE_SAVED' } })).toBe(1);

      const kept = await current(who);
      expect(kept).toMatchObject({ state: { status: 'OUTDATED', reasons: [{ code: 'TEMPLATE_CHANGED' }] }, basedOn: { templateVersion: template.version } });
      expect(kept.periods).toEqual(made.periods);
      expect((await generate(who)).periods[0].titleEn).toBe('Start of the day');
      expect((await ok(send(viewer, 'get', `${admins}/template/versions`))).items.map((v: any) => v.version)).toEqual([template.version + 1, template.version]);
      expect((await ok(send(viewer, 'get', `${admins}/template/versions/${template.version}`))).config).toEqual(template.config);
    });
  });
});
