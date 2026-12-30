/** Skin questionnaire, profile, privacy and assessment against a REAL MySQL 8 (isolated QA container). All data is synthetic. */
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateAccessToken } from '@/common/utils/jwt.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import { prisma } from '@/database/prisma.js';
import type { InbucoCatalogSource } from '@/modules/erp/inbuco.client.js';
import { SkinProfileContextService } from '@/modules/skin-profile/skin-profile-context.service.js';
import { SkinProfileRepository } from '@/modules/skin-profile/skin-profile.repository.js';
import { NOTICE_VERSION } from '@/modules/skin-questionnaire/questionnaire.catalogue.js';
import type { QuestionnaireConfig } from '@/modules/skin-questionnaire/questionnaire.types.js';

import { seedBeautyGoals } from '../../prisma/seeds/beautyGoals.seed.js';
import { seedPermissions } from '../../prisma/seeds/permissions.seed.js';
import { seedSkinConcerns } from '../../prisma/seeds/skinConcerns.seed.js';
import { seedSkinTypes } from '../../prisma/seeds/skinTypes.seed.js';

const run = Date.now().toString(36);
type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';
interface Actor { id: string; token: string }

describe('real MySQL: skin profile', () => {
  let app: ReturnType<typeof createApp>;
  const type: Record<string, string> = {};
  const concern: Record<string, string> = {};
  const goal: Record<string, string> = {};
  let allergen: string;
  let other: string;
  const context = new SkinProfileContextService(prisma, new SkinProfileRepository(prisma));

  const send = (who: Actor | null, method: Method, path: string, body?: object) => {
    const req = request(app)[method](`/api${path}`);
    if (who) req.set({ Authorization: `Bearer ${who.token}` });
    return body ? req.send(body) : req;
  };
  const ok = async (pending: PromiseLike<request.Response>, status = 200) => {
    const res = await pending;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body.data;
  };
  async function user(role: 'CUSTOMER' | 'ADMIN' = 'CUSTOMER', permissions: string[] = [], dateOfBirth?: string): Promise<Actor> {
    const id = generateUuidV7();
    const n = Math.floor(10000000 + Math.random() * 89999999);
    const phoneE164 = `+2012${n}`;
    await prisma.user.create({
      data: {
        id, fullName: `QA ${role} ${n}`, phoneCountryCode: '+20', phoneNumber: `12${n}`, phoneE164, passwordHash: 'x', role, status: 'ACTIVE',
        ...(dateOfBirth && { profile: { create: { dateOfBirth: new Date(dateOfBirth) } } }),
      },
    });
    for (const code of permissions) {
      const permission = await prisma.permission.findUniqueOrThrow({ where: { code } });
      await prisma.adminPermission.create({ data: { id: generateUuidV7(), userId: id, permissionId: permission.id } });
    }
    return { id, token: generateAccessToken({ userId: id, phoneE164, email: null, role }) };
  }
  async function product(over: object = {}) {
    const id = generateUuidV7();
    await prisma.product.create({ data: { id, erpExternalId: `sp-${id}`, sku: `SP-${id}`, name: `Synthetic ${id}`, slug: `sp-${id}`, regularPrice: '50.00', status: 'ACTIVE', ...over } });
    return id;
  }
  const ingredient = async (name: string) => {
    const id = generateUuidV7();
    await prisma.ingredient.create({ data: { id, nameEn: `${name} ${run}`, nameAr: `مكوّن ${name} ${run}`, normalizedName: `${name} ${run}`.toLowerCase(), isAllergen: true } });
    return id;
  };

  const basic = () => ({ ageRange: 'AGE_25_35', skinType: type.OILY, sensitivity: 'LOW', concerns: [concern.ACNE], allergies: { selection: ['NONE'] } });
  const submit = (who: Actor, expectedProfileVersion: number, answers: object, questionnaireVersion = 1) =>
    send(who, 'put', '/skin-profile/answers', { questionnaireVersion, expectedProfileVersion, noticeVersion: NOTICE_VERSION, answers });
  const legacy = () => ({ skinTypeId: type.DRY, concernIds: [concern.ACNE], beautyGoalIds: [goal.HYDRATION], ageRange: 'AGE_18_25', productPreference: 'NATURAL' });
  const details = (who: Actor) => ok(send(who, 'get', '/skin-profile/details'));

  /** Every table that holds something about this customer's skin. */
  const skinRows = async (userId: string) => ({
    profiles: await prisma.skinProfile.count({ where: { userId } }),
    answers: await prisma.skinQuestionnaireResponse.count({ where: { userId } }),
    allergies: await prisma.questionnaireResponseAllergy.count({ where: { response: { userId } } }),
    analyses: await prisma.aiAnalysisSession.count({ where: { userId } }),
    metrics: await prisma.aiAnalysisMetric.count({ where: { session: { userId } } }),
    suggestions: await prisma.aiRecommendation.count({ where: { session: { userId } } }),
    routines: await prisma.routine.count({ where: { userId } }),
    owned: await prisma.customerOwnedProduct.count({ where: { userId } }),
  });
  const NOTHING = { profiles: 0, answers: 0, allergies: 0, analyses: 0, metrics: 0, suggestions: 0, routines: 0, owned: 0 };

  beforeAll(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    app = createApp({ config: env, appInfo, prisma, orderIntegration: { async confirm() {}, async ensureShipment() {} }, erpSource: {} as InbucoCatalogSource });
    await seedSkinTypes(prisma);
    await seedSkinConcerns(prisma);
    await seedBeautyGoals(prisma);
    await seedPermissions(prisma);
    for (const row of await prisma.skinType.findMany()) type[row.code] = row.id;
    for (const row of await prisma.skinConcern.findMany()) concern[row.code] = row.id;
    for (const row of await prisma.beautyGoal.findMany()) goal[row.code] = row.id;
    allergen = await ingredient('Synthetic Allergen');
    other = await ingredient('Synthetic Other');
  });
  afterAll(async () => { await prisma.$disconnect(); });

  describe('questionnaire', () => {
    it('is public, bilingual and offers only canonical concerns', async () => {
      const definition = await ok(send(null, 'get', '/skin-profile/questionnaire'));
      expect(definition).toMatchObject({ version: 1, notice: { version: NOTICE_VERSION } });
      expect(definition.screens.map((s: { key: string }) => s.key)).toEqual(['skinType', 'sensitivity', 'concerns', 'goals', 'allergies', 'currentRoutine', 'preferences', 'schedule']);
      const concerns = definition.screens[2].questions[0].options;
      expect(concerns.map((o: { code: string }) => o.code)).toEqual(expect.arrayContaining(['ACNE', 'WRINKLES', 'NONE']));
      expect(concerns.map((o: { code: string }) => o.code)).not.toContain('AGING');
      for (const option of concerns) expect(option.labelAr).toMatch(/[\u0600-\u06ff]/);
      expect(concerns.filter((o: { adultsOnly: boolean }) => o.adultsOnly).map((o: { code: string }) => o.code)).toEqual(['WRINKLES']);
      expect((await send(null, 'get', '/skin-profile/questionnaire/versions/99')).status).toBe(404);
      const found = await ok(send(null, 'get', `/skin-profile/ingredients?search=${encodeURIComponent(`مكوّن Synthetic Allergen ${run}`)}`));
      expect(found.items).toEqual([{ id: allergen, nameEn: `Synthetic Allergen ${run}`, nameAr: expect.any(String) }]);
    });

    it('is not open to guests beyond reading it', async () => {
      for (const [method, path] of [['get', '/details'], ['put', '/answers'], ['delete', '/data'], ['get', '/owned-products'], ['get', '/privacy'], ['put', '/privacy']] as Array<[Method, string]>) {
        expect((await send(null, method, `/skin-profile${path}`, {})).status, path).toBe(401);
      }
    });
  });

  describe('answers', () => {
    it('saves a profile, keeps earlier answers as history and never loses allergies on a partial update', async () => {
      const who = await user();
      expect(await details(who)).toMatchObject({ exists: false, version: 0, completion: { status: 'NOT_STARTED' }, carePath: 'GENERAL_CARE', answers: null });
      const first = await ok(submit(who, 0, { ...basic(), allergies: { selection: ['KNOWN', 'OTHER'], ingredientIds: [allergen] }, budget: 250.5, textures: ['GEL'], morningTime: '07:15', timezone: 'Asia/Riyadh' }));
      expect(first).toMatchObject({ version: 1, questionnaireVersion: 1, provenance: 'QUESTIONNAIRE', completion: { status: 'COMPLETE' }, carePath: 'STANDARD' });
      const second = await ok(submit(who, 1, { sensitivity: 'HIGH' }));
      expect(second).toMatchObject({
        version: 2,
        answers: { sensitivity: 'HIGH', allergies: { selection: ['KNOWN', 'OTHER'], ingredients: [{ id: allergen }] }, budget: { amount: 250.5, currency: 'SAR' }, textures: ['GEL'], morningTime: '07:15', timezone: 'Asia/Riyadh' },
        statuses: { goals: 'NOT_ANSWERED', allergies: 'SELECTED' },
      });
      expect(await prisma.skinQuestionnaireResponse.count({ where: { userId: who.id } })).toBe(2);
    });

    it('refuses unknown, inactive and missing answers without saving anything', async () => {
      const who = await user();
      const missing = await submit(who, 0, { skinType: 'NOT_SURE' });
      expect(missing.status).toBe(422);
      expect(missing.body.errors.map((e: { path: string }) => e.path)).toContain('answers.allergies');
      expect((await submit(who, 0, { ...basic(), skinType: generateUuidV7() })).status).toBe(400);
      expect((await submit(who, 0, { ...basic(), allergies: { selection: ['KNOWN'], ingredientIds: [generateUuidV7()] } })).status).toBe(400);
      expect((await submit(who, 0, basic(), 99)).status).toBe(404);
      expect((await send(who, 'put', '/skin-profile/answers', { questionnaireVersion: 1, expectedProfileVersion: 0, noticeVersion: 'old', answers: basic() })).body.error.details).toEqual({ reason: 'NOTICE_CHANGED' });
      expect(await skinRows(who.id)).toEqual(NOTHING);
    });

    it('keeps a declared allergy whose ingredient was switched off later, but nobody can newly select it', async () => {
      const [who, someoneElse] = [await user(), await user()];
      const retired = await ingredient('Synthetic Retired');
      const allergies = { selection: ['KNOWN'], ingredientIds: [retired] };
      await ok(submit(who, 0, { ...basic(), allergies }));
      await prisma.ingredient.update({ where: { id: retired }, data: { isActive: false } });

      const saved = await ok(submit(who, 1, { sensitivity: 'HIGH', allergies }));
      expect(saved.answers.allergies.ingredients.map((i: { id: string }) => i.id)).toEqual([retired]);
      const refused = await submit(someoneElse, 0, { ...basic(), allergies });
      expect(refused.status).toBe(400);
      expect(refused.body.error.details).toEqual({ invalidIds: [retired] });
      expect(await skinRows(someoneElse.id)).toEqual(NOTHING);
    });

    it('10 simultaneous first saves and 10 saves of one version: exactly one wins, the rest are stale', async () => {
      const who = await user();
      for (const version of [0, 1]) {
        const results = await Promise.all(Array.from({ length: 10 }, () => submit(who, version, basic())));
        expect(results.filter((r) => r.status === 200)).toHaveLength(1);
        for (const res of results.filter((r) => r.status !== 200)) {
          expect(res.status).toBe(409);
          expect(res.body.error.details).toEqual({ reason: 'STALE_VERSION' });
        }
      }
      expect((await details(who)).version).toBe(2);
    });

    it('two older-client updates at the same time both survive (15 trials)', async () => {
      const who = await user();
      await ok(send(who, 'post', '/skin-profile', legacy()), 201);
      for (let trial = 0; trial < 15; trial++) {
        const age = trial % 2 ? 'AGE_18_25' : 'AGE_35_PLUS';
        const preference = trial % 2 ? 'NATURAL' : 'PREMIUM';
        await Promise.all([ok(send(who, 'patch', '/skin-profile', { ageRange: age })), ok(send(who, 'patch', '/skin-profile', { productPreference: preference }))]);
        expect((await ok(send(who, 'get', '/skin-profile'))).questionnaire).toMatchObject({ ageRange: age, productPreference: preference });
      }
    });

    it('older clients keep their contract, cannot erase newer answers, and see values they do not know as null', async () => {
      const who = await user();
      const created = await ok(send(who, 'post', '/skin-profile', legacy()), 201);
      expect(Object.keys(created).sort()).toEqual(['concerns', 'createdAt', 'exists', 'goals', 'questionnaire', 'skinType', 'updatedAt']);
      expect(await details(who)).toMatchObject({ provenance: 'EARLIER_FORM', completion: { status: 'INCOMPLETE', missing: ['sensitivity', 'allergies'] } });
      await ok(submit(who, 1, { sensitivity: 'HIGH', allergies: { selection: ['KNOWN'], ingredientIds: [allergen] }, productPreference: 'NO_PREFERENCE', skinType: 'NOT_SURE' }));
      expect(await ok(send(who, 'get', '/skin-profile'))).toMatchObject({ exists: true, skinType: null, questionnaire: { ageRange: 'AGE_18_25', productPreference: null } });
      await ok(send(who, 'patch', '/skin-profile', { skinTypeId: type.DRY }));
      expect((await details(who)).answers).toMatchObject({ skinType: type.DRY, sensitivity: 'HIGH', allergies: { selection: ['KNOWN'], ingredients: [{ id: allergen }] } });
      expect((await send(who, 'patch', '/skin-profile', { productPreference: 'NO_PREFERENCE' })).status).toBe(422);
      expect((await send(who, 'post', '/skin-profile', { ...legacy(), ageRange: 'UNDER_18' })).status).toBe(422);
    });

    it('takes the age from the account when it is known, and uses general care for a minor', async () => {
      const who = await user('CUSTOMER', [], '2012-05-05');
      const { ageRange: _age, ...answers } = basic();
      expect((await submit(who, 0, { ...answers, concerns: [concern.WRINKLES] })).status).toBe(422);
      expect(await ok(submit(who, 0, { ...answers, ageRange: 'AGE_35_PLUS' }))).toMatchObject({ age: { range: 'UNDER_18', source: 'DATE_OF_BIRTH' }, carePath: 'GENERAL_CARE' });
      expect(await context.getContext(who.id)).toMatchObject({ ageRange: 'UNDER_18', carePath: 'GENERAL_CARE' });
    });
  });

  describe('assessment', () => {
    it('is identical for identical answers of different customers, and old made-up scores are never shown or changed', async () => {
      const [a, b] = [await user(), await user()];
      const results = [];
      for (const [who, imageUrl] of [[a, 'https://img.test/1.jpg'], [b, 'https://img.test/2.jpg'], [b, undefined]] as Array<[Actor, string | undefined]>) {
        if (!(await details(who)).exists) await ok(submit(who, 0, basic()));
        const created = await ok(send(who, 'post', '/skin-analysis', imageUrl ? { imageUrl } : {}), 201);
        expect(created).toMatchObject({ status: 'COMPLETED', imageUrl: imageUrl ?? null });
        results.push(JSON.stringify(created.result));
      }
      expect(new Set(results).size).toBe(1);

      const session = await prisma.aiAnalysisSession.findFirstOrThrow({ where: { userId: a.id } });
      const fabricated = { imageUrl: null, result: { skinType: { id: 'x', code: 'DRY', name: 'Dry' }, concerns: [], confidenceScore: 0.93 } };
      await prisma.aiAnalysisSession.update({ where: { id: session.id }, data: { provider: 'mock', modelVersion: 'mock-v1', rawOutput: fabricated, reportSummary: 'We detected dryness' } });
      await prisma.aiAnalysisMetric.create({ data: { sessionId: session.id, metric: 'HYDRATION', score: 83 } });
      const shown = await ok(send(a, 'get', `/skin-analysis/${session.id}`));
      expect(JSON.stringify(shown.result)).toBe(results[0]);
      expect((await prisma.aiAnalysisSession.findUniqueOrThrow({ where: { id: session.id } })).rawOutput).toEqual(fabricated);
      expect(await prisma.aiAnalysisMetric.count({ where: { sessionId: session.id } })).toBe(1);
    });

    it('keeps the answers it was made with, including the new ones', async () => {
      const who = await user();
      await ok(submit(who, 0, { ...basic(), allergies: { selection: ['KNOWN'], ingredientIds: [allergen] } }));
      const first = await ok(send(who, 'post', '/skin-analysis', {}), 201);
      const again = await ok(send(who, 'post', '/skin-analysis', {}), 201);
      expect(again.result).toEqual(first.result);
      await ok(submit(who, 1, { skinType: 'NOT_SURE', allergies: { selection: ['NONE'] } }));
      expect((await ok(send(who, 'get', `/skin-analysis/${first.id}`))).result).toEqual(first.result);
      expect(first.result.assessment.allergies.ingredients).toHaveLength(1);
    });

    it('8 assessments started at once all succeed with their own answers', async () => {
      const who = await user();
      await ok(submit(who, 0, basic()));
      await Promise.all(Array.from({ length: 8 }, () => ok(send(who, 'post', '/skin-analysis', {}), 201)));
      const sessions = await prisma.aiAnalysisSession.findMany({ where: { userId: who.id } });
      expect(new Set(sessions.map((s) => s.questionnaireResponseId)).size).toBe(8);
    });
  });

  describe('owned products', () => {
    it('adds, changes and removes only what the customer says; purchases are only suggested', async () => {
      const who = await user();
      const [mine, archived] = [await product(), await product({ status: 'ARCHIVED' })];
      expect(await ok(send(who, 'put', `/skin-profile/owned-products/${mine}`, {}))).toMatchObject({ items: [{ usage: 'IN_USE', product: { id: mine, isAvailable: true } }], limit: 50 });
      expect((await ok(send(who, 'put', `/skin-profile/owned-products/${mine}`, { usage: 'NOT_IN_USE' }))).items).toMatchObject([{ usage: 'NOT_IN_USE' }]);
      expect((await send(who, 'put', `/skin-profile/owned-products/${archived}`, {})).status).toBe(404);
      await prisma.product.update({ where: { id: mine }, data: { status: 'ARCHIVED' } });
      expect((await ok(send(who, 'get', '/skin-profile/owned-products'))).items[0].product.isAvailable).toBe(false);
      expect((await ok(send(who, 'delete', `/skin-profile/owned-products/${mine}`))).items).toEqual([]);
      await ok(send(who, 'delete', `/skin-profile/owned-products/${mine}`));
      expect((await ok(send(who, 'get', '/skin-profile/owned-products/suggestions'))).items).toEqual([]);
    });

    it('cannot see or change another customer’s products, and holds the limit under simultaneous adds', async () => {
      const [a, b] = [await user(), await user()];
      const ids = await Promise.all(Array.from({ length: 52 }, () => product()));
      await prisma.customerOwnedProduct.createMany({ data: ids.slice(0, 48).map((productId) => ({ id: generateUuidV7(), userId: a.id, productId })) });
      const results = await Promise.all(ids.slice(48).map((id) => send(a, 'put', `/skin-profile/owned-products/${id}`, {})));
      expect(results.filter((r) => r.status === 200)).toHaveLength(2);
      expect(await prisma.customerOwnedProduct.count({ where: { userId: a.id } })).toBe(50);
      expect((await ok(send(b, 'delete', `/skin-profile/owned-products/${ids[0]}`))).items).toEqual([]);
      expect(await prisma.customerOwnedProduct.count({ where: { userId: a.id } })).toBe(50);
    });
  });

  describe('privacy', () => {
    const allow = (who: Actor, granted: boolean) => send(who, 'put', '/skin-profile/privacy', { granted, noticeVersion: NOTICE_VERSION });
    const recommended = async (who: Actor) => (await ok(send(who, 'get', '/recommendations?limit=50'))) as { items: Array<{ product: { id: string } }>; basedOn: { skinProfile: boolean } };

    it('uses questionnaire answers for suggestions only while allowed, and leaves out a declared allergen', async () => {
      const who = await user();
      const [clean, contains, unchecked] = [await product(), await product(), await product()];
      for (const productId of [clean, contains, unchecked]) {
        await prisma.productSkinType.create({ data: { productId, skinTypeId: type.OILY! } });
        await prisma.productSkinConcern.create({ data: { productId, skinConcernId: concern.ACNE! } });
        await prisma.product.update({ where: { id: productId }, data: { isFeatured: true } });
      }
      // Only approved data allows a personal suggestion: the third product fits just as well, but nobody has checked it.
      const { id: routineStepId } = await prisma.routineStepDefinition.findUniqueOrThrow({ where: { code: 'SERUM' } });
      for (const productId of [clean, contains]) {
        await prisma.productIngredient.create({ data: { productId, ingredientId: productId === contains ? allergen : other } });
        await prisma.productIntelligence.create({
          data: {
            productId, careClass: 'FACE_SKINCARE', routineStepId, useMorning: true, useEvening: true, usageFrequency: 'DAILY', instructionsAr: 'نص تجريبي', instructionsEn: 'Synthetic', ingredientsDeclaration: 'COMPLETE',
            allergenDeclaration: 'NONE_DECLARED', sensitiveSkin: 'SUITABLE', generalCare: 'SUITABLE', restrictionStatus: 'NONE', recommendationEnabled: true, reviewStatus: 'APPROVED', version: 1, safetyVersion: 1, approvedVersion: 1, approvedSafetyVersion: 1,
          },
        });
      }
      await ok(submit(who, 0, basic()));
      expect((await recommended(who)).items).toEqual([]);
      expect((await ok(allow(who, true))).personalization).toMatchObject({ status: 'GRANTED', noticeVersion: NOTICE_VERSION });
      const ids = async () => (await recommended(who)).items.map((i) => i.product.id);
      expect(await ids()).toEqual(expect.arrayContaining([clean, contains]));
      expect(await ids()).not.toContain(unchecked);
      await ok(submit(who, 1, { allergies: { selection: ['KNOWN'], ingredientIds: [allergen] } }));
      expect(await ids()).toContain(clean);
      expect(await ids()).not.toContain(contains);
      await ok(allow(who, false));
      expect(await recommended(who)).toMatchObject({ items: [], basedOn: { skinProfile: false } });
      expect(await prisma.skinPersonalizationConsent.count({ where: { userId: who.id } })).toBe(2);
      expect((await send(who, 'put', '/skin-profile/privacy', { granted: true, noticeVersion: 'old' })).status).toBe(409);
    });

    it('never takes silence of a customer of the older form for permission', async () => {
      const who = await user();
      await ok(send(who, 'post', '/skin-profile', legacy()), 201);
      expect(await context.getContext(who.id)).toMatchObject({ personalization: { status: 'NOT_SET', allowed: false, neverAsked: true }, allergies: { status: 'NOT_ANSWERED', blocksAutomaticSelection: true } });
      await ok(allow(who, false));
      expect((await context.getContext(who.id))!.personalization).toEqual({ status: 'DECLINED', allowed: false, neverAsked: false });
      await ok(allow(who, true));
      expect((await context.getContext(who.id))!.personalization).toEqual({ status: 'GRANTED', allowed: true, neverAsked: false });
    });

    async function everything(who: Actor) {
      await ok(submit(who, (await details(who)).version, { ...basic(), allergies: { selection: ['KNOWN'], ingredientIds: [allergen, other] } }));
      const { id: sessionId } = await ok(send(who, 'post', '/skin-analysis', {}), 201);
      const productId = await product();
      await ok(send(who, 'put', `/skin-profile/owned-products/${productId}`, {}));
      await prisma.aiAnalysisMetric.create({ data: { sessionId, metric: 'PORES', score: 50 } });
      await prisma.aiRecommendation.create({ data: { id: generateUuidV7(), sessionId, productId, rank: 1, reason: 'Synthetic' } });
      await prisma.routine.create({ data: { id: generateUuidV7(), userId: who.id, sessionId, name: 'Synthetic' } });
      for (const [table, count] of Object.entries(await skinRows(who.id))) expect(count, table).toBeGreaterThan(0);
    }

    it('deletes all skin data and nothing else, for that customer only', async () => {
      const [who, neighbour] = [await user(), await user()];
      await everything(who);
      await everything(neighbour);
      await ok(allow(who, true));
      const before = await skinRows(neighbour.id);
      await ok(send(who, 'delete', '/skin-profile/data'));
      expect(await skinRows(who.id)).toEqual(NOTHING);
      expect(await skinRows(neighbour.id)).toEqual(before);
      expect(await context.getContext(who.id)).toBeNull();
      expect((await recommended(who)).items).toEqual([]);
      expect((await ok(send(who, 'get', '/skin-profile'))).exists).toBe(false);
      expect((await ok(send(who, 'get', '/skin-profile/privacy'))).personalization.status).toBe('GRANTED');
      expect((await prisma.user.findUniqueOrThrow({ where: { id: who.id } })).deletedAt).toBeNull();
    });

    it('an older client’s delete keeps past analyses but not allergies or owned products', async () => {
      const who = await user();
      await everything(who);
      await ok(send(who, 'delete', '/skin-profile'));
      expect(await skinRows(who.id)).toMatchObject({ profiles: 0, answers: 1, analyses: 1, allergies: 0, owned: 0 });
      expect(await prisma.skinQuestionnaireResponse.findFirst({ where: { userId: who.id } })).toMatchObject({ allergyStatus: null, sensitivity: null });
    });

    it('a save racing a deletion (20 trials) leaves a complete profile or nothing, never leftovers', async () => {
      for (let trial = 0; trial < 20; trial++) {
        const who = await user();
        await ok(submit(who, 0, basic()));
        const [save, , erase] = await Promise.all([
          submit(who, 1, { sensitivity: 'HIGH', allergies: { selection: ['KNOWN'], ingredientIds: [allergen] } }),
          send(who, 'post', '/skin-analysis', {}),
          send(who, 'delete', '/skin-profile/data'),
        ]);
        expect(erase.status).toBe(200);
        expect([200, 409]).toContain(save.status);
        expect(await skinRows(who.id)).toEqual(NOTHING);
      }
    });

    it('nothing can be saved for an account that is being deleted (15 trials)', async () => {
      for (let trial = 0; trial < 15; trial++) {
        const who = await user();
        await everything(who);
        await ok(allow(who, true));
        const [deletion, ...writes] = await Promise.all([
          send(who, 'delete', '/users/me'),
          submit(who, 1, { sensitivity: 'HIGH' }),
          send(who, 'post', '/skin-analysis', {}),
          send(who, 'patch', '/skin-profile', { ageRange: 'AGE_35_PLUS' }),
          allow(who, false),
        ]);
        expect(deletion.status, JSON.stringify(deletion.body)).toBe(200);
        for (const res of writes) expect(res.status, JSON.stringify(res.body)).toBeLessThan(500);
        expect(await skinRows(who.id)).toEqual(NOTHING);
        expect(await prisma.skinPersonalizationConsent.count({ where: { userId: who.id } })).toBe(0);
      }
    });
  });

  describe('administration', () => {
    const Q = '/admin/skin-questionnaire';
    let manager: Actor;
    let viewer: Actor;
    beforeAll(async () => {
      manager = await user('ADMIN', ['PRODUCTS_VIEW', 'SKIN_QUESTIONNAIRE_MANAGE']);
      viewer = await user('ADMIN', ['PRODUCTS_VIEW', 'USERS_VIEW']);
    });
    const draftOf = async (): Promise<QuestionnaireConfig> => {
      const state = await ok(send(manager, 'get', Q));
      return structuredClone((state.draft ?? state.current).config);
    };

    it('edits a draft, previews it, publishes a new version, and keeps the old one for old answers', async () => {
      const who = await user();
      await ok(submit(who, 0, { ...basic(), fragrance: 'FRAGRANCE_FREE' }));
      const config = await draftOf();
      config.screens[3]!.titleEn = 'What are you aiming for?';
      config.screens[6]!.questions[2]!.isActive = false; // fragrance
      const saved = await ok(send(manager, 'put', `${Q}/draft`, { expectedRevision: 0, config }));
      expect(saved).toMatchObject({ current: { version: 1 }, draft: { revision: 1, updatedBy: { id: manager.id } } });
      expect((await ok(send(null, 'get', '/skin-profile/questionnaire'))).version).toBe(1);
      expect(await ok(send(viewer, 'get', `${Q}/preview`))).toMatchObject({ isDraft: true, version: 2 });
      expect(await ok(send(manager, 'post', `${Q}/publish`, { expectedRevision: 1 }))).toMatchObject({ current: { version: 2 }, draft: null });

      const current = await ok(send(null, 'get', '/skin-profile/questionnaire'));
      expect(current.screens[3].titleEn).toBe('What are you aiming for?');
      expect(JSON.stringify(current)).not.toContain('FRAGRANCE_FREE');
      const old = await ok(send(null, 'get', '/skin-profile/questionnaire/versions/1'));
      expect(old.screens[3].titleEn).toBe('Your skincare goals');
      expect(await details(who)).toMatchObject({ questionnaireVersion: 1, currentQuestionnaireVersion: 2, answers: { fragrance: 'FRAGRANCE_FREE' } });
      expect((await submit(who, 1, { fragrance: 'NO_PREFERENCE' }, 2)).status).toBe(422);
      expect(await ok(submit(who, 1, { sensitivity: 'LOW' }, 2))).toMatchObject({ questionnaireVersion: 2, answers: { fragrance: 'FRAGRANCE_FREE' } });
    });

    it('6 simultaneous draft creations, saves and publications: one wins each time', async () => {
      const config = await draftOf();
      const one = async (requests: Array<PromiseLike<request.Response>>) => {
        const results = await Promise.all(requests);
        for (const res of results.filter((r) => r.status !== 200)) expect(res.body.error.details, JSON.stringify(res.body)).toEqual({ reason: 'STALE_VERSION' });
        expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      };
      await one(Array.from({ length: 6 }, () => send(manager, 'put', `${Q}/draft`, { expectedRevision: 0, config })));
      await one(Array.from({ length: 6 }, () => send(manager, 'put', `${Q}/draft`, { expectedRevision: 1, config })));
      const { version } = (await ok(send(manager, 'get', Q))).current;
      await one(Array.from({ length: 6 }, () => send(manager, 'post', `${Q}/publish`, { expectedRevision: 2 })));
      expect((await ok(send(manager, 'get', Q))).current.version).toBe(version + 1);
    });

    it('never saves a questionnaire that hides a safety question, and only managers can change it', async () => {
      const config = await draftOf();
      config.screens[4]!.questions[0]!.isActive = false; // allergies
      const refused = await send(manager, 'put', `${Q}/draft`, { expectedRevision: 0, config });
      expect(refused.status).toBe(422);
      expect(refused.body.errors[0].path).toBe('questions.allergies');
      expect((await ok(send(manager, 'get', Q))).draft).toBeNull();
      for (const [method, path] of [['put', '/draft'], ['delete', '/draft'], ['post', '/publish']] as Array<[Method, string]>) {
        expect((await send(viewer, method, `${Q}${path}`, { expectedRevision: 0 })).status).toBe(403);
      }
      await ok(send(viewer, 'get', Q));
    });

    it('shows a customer’s answers only with the dedicated permission and audits without values', async () => {
      const who = await user();
      await ok(submit(who, 0, { ...basic(), allergies: { selection: ['KNOWN'], ingredientIds: [allergen] } }));
      const reader = await user('ADMIN', ['SKIN_PROFILES_VIEW']);
      const path = `/admin/users/${who.id}`;
      expect((await send(viewer, 'get', `${path}/skin-profile`)).status).toBe(403);
      expect(await ok(send(viewer, 'get', path))).toMatchObject({ hasSkinProfile: true, skinProfile: null });
      expect(await ok(send(reader, 'get', `${path}/skin-profile`))).toMatchObject({ profile: { allergies: { ingredients: [{ id: allergen }] } } });
      const logs = await prisma.adminAuditLog.findMany({ where: { adminId: reader.id } });
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({ action: 'SKIN_PROFILE_VIEWED', entityId: who.id, oldValue: null, newValue: null });
      expect((await send(reader, 'get', `/admin/users/${viewer.id}/skin-profile`)).status).toBe(404);
    });
  });
});
