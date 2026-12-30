/**
 * What a mobile app relies on, against a REAL MySQL 8 (isolated QA container): the exact shape of every answer, every
 * documented refusal, and the four combinations of the two feature switches. All data is synthetic.
 * CONTRACT_SAMPLES=<folder> also writes one real answer per case, which the mobile documents quote.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';

import { createApp } from '@/app.js';
import { hashPassword } from '@/common/utils/password.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env, type Env } from '@/config/env.js';
import { prisma } from '@/database/prisma.js';
import type { InbucoCatalogSource } from '@/modules/erp/inbuco.client.js';
import { JobQueue } from '@/modules/jobs/job-queue.js';

import { seedBeautyGoals } from '../../prisma/seeds/beautyGoals.seed.js';
import { seedPermissions } from '../../prisma/seeds/permissions.seed.js';
import { seedSkinConcerns } from '../../prisma/seeds/skinConcerns.seed.js';
import { seedSkinTypes } from '../../prisma/seeds/skinTypes.seed.js';
import * as contract from '../helpers/mobile-contract.js';
import { seedStorefront } from './storefront-fixtures.js';

type App = ReturnType<typeof createApp>;
type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';
const PASSWORD = 'Customer@123456';
const ADMIN = { email: 'admin@qa.test', password: 'Admin@123456' };
const samples = process.env.CONTRACT_SAMPLES;

describe('real MySQL: the contract with the mobile app', () => {
  let app: App;
  let jobs: JobQueue;
  let admin: string;
  let passwordHash: string;
  let taxonomy: { type: Record<string, string>; concern: Record<string, string>; goal: Record<string, string> };
  let notice: string;
  let products: Record<string, string>;
  let counter = 0;

  const build = (over: Partial<Env> = {}, queue = new JobQueue(prisma, { paused: () => true })) =>
    createApp({ config: { ...env, ...over }, appInfo, prisma, jobs: queue, orderIntegration: { async confirm() {}, async ensureShipment() {} }, erpSource: {} as InbucoCatalogSource });

  const call = (target: App, token: string | null, method: Method, url: string, body?: object, headers: Record<string, string> = {}) => {
    const req = request(target)[method](`${env.API_PREFIX}${url}`).set({ ...headers, ...(token && { Authorization: `Bearer ${token}` }) });
    return body ? req.send(body) : req;
  };
  const save = (name: string, status: number, body: unknown) => {
    if (!samples) return;
    mkdirSync(samples, { recursive: true });
    writeFileSync(path.join(samples, `${name}.json`), `${JSON.stringify({ status, body }, null, 2)}\n`);
  };
  /** Checks the envelope and the exact shape, and returns the data. */
  async function ok<T extends z.ZodType>(name: string, schema: T, pending: PromiseLike<request.Response>, status = 200): Promise<z.output<T>> {
    const res = await pending;
    expect(res.status, `${name}: ${JSON.stringify(res.body).slice(0, 600)}`).toBe(status);
    const { data } = contract.envelope.parse(res.body);
    const parsed = schema.safeParse(data);
    expect(parsed.success, `${name}: ${parsed.success ? '' : JSON.stringify(parsed.error.issues.slice(0, 5))}`).toBe(true);
    save(name, res.status, res.body);
    return parsed.data as z.output<T>;
  }
  async function refused(name: string, pending: PromiseLike<request.Response>, status: number, reason?: string) {
    const res = await pending;
    expect(res.status, `${name}: ${JSON.stringify(res.body).slice(0, 400)}`).toBe(status);
    const body = contract.failure.parse(res.body);
    expect(body.error.code).toBe(body.code);
    if (reason) expect((body.error.details as { reason?: string } | undefined)?.reason, name).toBe(reason);
    if (status === 422) expect(body.errors?.length, name).toBeGreaterThan(0);
    save(name, res.status, res.body);
    return body;
  }

  async function customer(target = app): Promise<{ id: string; token: string }> {
    counter += 1;
    const id = generateUuidV7();
    const national = `12${String(10000000 + counter)}`;
    await prisma.user.create({ data: { id, fullName: `QA Mobile ${counter}`, phoneCountryCode: '+20', phoneNumber: national, phoneE164: `+20${national}`, passwordHash, role: 'CUSTOMER', status: 'ACTIVE', phoneVerifiedAt: new Date(), profile: { create: { preferredLanguage: 'en' } } } });
    const res = await call(target, null, 'post', '/auth/login', { phone: `+20${national}`, password: PASSWORD });
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
    return { id, token: res.body.data.tokens.accessToken };
  }
  const answersOf = (over: object = {}) => ({ ageRange: 'AGE_25_35', skinType: taxonomy.type.OILY, sensitivity: 'LOW', concerns: [taxonomy.concern.ACNE], goals: [taxonomy.goal.HYDRATION], allergies: { selection: ['NONE'] }, ...over });
  const submission = (version: number, answers: object) => ({ questionnaireVersion: 1, expectedProfileVersion: version, noticeVersion: notice, answers });
  /** A customer with a profile and, unless told otherwise, the permission. */
  async function ready({ answers = {}, granted = true as boolean | null } = {}, target = app) {
    const who = await customer(target);
    expect((await call(target, who.token, 'put', '/skin-profile/answers', submission(0, answersOf(answers)))).status).toBe(200);
    if (granted !== null) expect((await call(target, who.token, 'put', '/skin-profile/privacy', { granted, noticeVersion: notice })).status).toBe(200);
    return who;
  }
  const generate = async (who: { token: string }, target = app) => (await call(target, who.token, 'post', '/routines', {})).body.data.routine;

  beforeAll(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    jobs = new JobQueue(prisma, { paused: () => false });
    app = build({ SKIN_ROUTINE_ENABLED: true, PERSONALIZED_RECOMMENDATIONS_ENABLED: true }, jobs);
    await Promise.all([seedSkinTypes(prisma), seedSkinConcerns(prisma), seedBeautyGoals(prisma), seedPermissions(prisma)]);
    passwordHash = await hashPassword(PASSWORD);
    const person = async (n: number, role: 'SUPER_ADMIN' | 'CUSTOMER', email: string, hash: string) =>
      prisma.user.create({ data: { id: generateUuidV7(), fullName: `QA ${n}`, phoneCountryCode: '+20', phoneNumber: `10000000${n}`, phoneE164: `+2010000000${n}`, email, passwordHash: hash, role, status: 'ACTIVE', phoneVerifiedAt: new Date() } });
    if (!(await prisma.user.findUnique({ where: { email: ADMIN.email } }))) {
      await person(10, 'SUPER_ADMIN', ADMIN.email, await hashPassword(ADMIN.password));
      await person(11, 'CUSTOMER', 'c11@qa.test', passwordHash);
      const id = generateUuidV7();
      await prisma.product.create({ data: { id, erpExternalId: 'qa-erp-0', sku: 'QA-SKU-0', name: 'Hydrating Serum', slug: 'qa-product-0', regularPrice: 50, status: 'ACTIVE', isFeatured: true, inventory: { create: { erpAvailable: 500 } } } });
      await prisma.branch.create({ data: { id: generateUuidV7(), erpExternalId: 'inbuco-qa-1', name: 'QA Branch', slug: 'qa-branch', isDefault: true } });
    }
    const server = app.listen(0);
    await seedStorefront(prisma, { api: `http://127.0.0.1:${(server.address() as AddressInfo).port}${env.API_PREFIX}`, admin: ADMIN, customerPassword: PASSWORD });
    await new Promise((resolve) => server.close(resolve));
    admin = (await call(app, null, 'post', '/auth/admin/login', ADMIN)).body.data.tokens.accessToken;
    const byCode = async (rows: Promise<Array<{ id: string; code: string }>>) => Object.fromEntries((await rows).map((row) => [row.code, row.id]));
    taxonomy = { type: await byCode(prisma.skinType.findMany({ where: { isActive: true } })), concern: await byCode(prisma.skinConcern.findMany()), goal: await byCode(prisma.beautyGoal.findMany()) };
    products = Object.fromEntries((await prisma.product.findMany()).map((p) => [p.slug, p.id]));
    notice = (await call(app, null, 'get', '/skin-profile/questionnaire')).body.data.notice.version;
  }, 120_000);
  afterAll(async () => { await jobs.whenIdle(); await prisma.$disconnect(); });

  // ---------------------------------------------------------------------------
  describe('questionnaire, profile and privacy', () => {
    it('gives guests the features, the questionnaire and the ingredient search', async () => {
      await ok('features', contract.features, call(app, null, 'get', '/features'));
      const definition = await ok('questionnaire', contract.questionnaire, call(app, null, 'get', '/skin-profile/questionnaire'));
      expect(definition.screens.flatMap((s) => s.questions).filter((q) => q.required).map((q) => q.key)).toEqual(expect.arrayContaining(['ageRange', 'skinType', 'sensitivity', 'concerns', 'allergies']));
      await ok('questionnaire-version', contract.questionnaire, call(app, null, 'get', '/skin-profile/questionnaire/versions/1'));
      await refused('questionnaire-version-unknown', call(app, null, 'get', '/skin-profile/questionnaire/versions/99'), 404);
      const { items } = await ok('ingredients', contract.ingredients, call(app, null, 'get', '/skin-profile/ingredients?search=Synthetic'));
      expect(items.length).toBe(2);
      await refused('ingredients-too-short', call(app, null, 'get', '/skin-profile/ingredients?search=a'), 422);
    });

    it('answers without a profile, saves, updates and refuses what is outdated or invalid', async () => {
      const who = await customer();
      for (const url of ['/skin-profile', '/skin-profile/details', '/skin-profile/privacy', '/skin-profile/owned-products', '/recommendations', '/routines/current']) await refused('unauthorized', call(app, null, 'get', url), 401);
      await ok('profile-older-empty', contract.olderProfile, call(app, who.token, 'get', '/skin-profile'));
      expect(await ok('details-empty', contract.details, call(app, who.token, 'get', '/skin-profile/details'))).toMatchObject({ exists: false, version: 0, answers: null, statuses: null });
      expect(await ok('privacy-not-set', contract.privacy, call(app, who.token, 'get', '/skin-profile/privacy'))).toMatchObject({ personalization: { status: 'NOT_SET', noticeVersion: null, decidedAt: null }, activity: 'AGE_RESTRICTED' });

      const put = (version: number, answers: object, over: object = {}) => call(app, who.token, 'put', '/skin-profile/answers', { ...submission(version, answers), ...over });
      const saved = await ok('answers-saved', contract.details, put(0, answersOf({ textures: ['GEL'], budget: 300, morningTime: '07:30', timezone: 'Asia/Riyadh' })));
      expect(saved).toMatchObject({ exists: true, version: 1, completion: { status: 'COMPLETE' }, answers: { budget: { amount: 300, currency: 'SAR' } } });
      await refused('answers-stale', put(0, { sensitivity: 'HIGH' }), 409, 'STALE_VERSION');
      await refused('answers-notice-changed', put(1, { sensitivity: 'HIGH' }, { noticeVersion: 'older' }), 409, 'NOTICE_CHANGED');
      expect((await refused('answers-invalid', put(1, { allergies: { selection: ['NONE', 'KNOWN'] } }), 422)).errors![0]!.path).toMatch(/^answers\.allergies/);
      await refused('answers-unknown-option', put(1, { concerns: [generateUuidV7()] }), 400);
      await refused('answers-unknown-questionnaire', put(1, {}, { questionnaireVersion: 99 }), 404);
      // Left out keeps, null clears.
      expect((await ok('answers-partial', contract.details, put(1, { sensitivity: 'HIGH', textures: null }))).answers).toMatchObject({ sensitivity: 'HIGH', textures: null, morningTime: '07:30' });
    });

    it('sends null where older apps expected a value, and never a score', async () => {
      const who = await ready({ answers: { ageRange: 'UNDER_18', skinType: 'NOT_SURE', concerns: ['NONE'], productPreference: 'NO_PREFERENCE' } });
      expect(await ok('profile-older-nulls', contract.olderProfile, call(app, who.token, 'get', '/skin-profile'))).toMatchObject({ exists: true, skinType: null, concerns: [], questionnaire: { ageRange: null, productPreference: null } });
      const made = await ok('analysis-created', contract.analysis, call(app, who.token, 'post', '/skin-analysis', {}), 201);
      expect(made.result).toMatchObject({ skinType: null, confidenceScore: null, metrics: [], recommendations: [] });
      await ok('analysis', contract.analysis, call(app, who.token, 'get', `/skin-analysis/${made.id}`));
      await refused('analysis-without-profile', call(app, (await customer()).token, 'post', '/skin-analysis', {}), 400);
      await ok('recommendations-older-empty', contract.olderRecommendations, call(app, who.token, 'get', '/recommendations'));
      const adult = await ready();
      await ok('profile-older', contract.olderProfile, call(app, adult.token, 'get', '/skin-profile'));
      const older = await ok('recommendations-older', contract.olderRecommendations, call(app, adult.token, 'get', '/recommendations'));
      expect(older.items.length).toBeGreaterThan(0);
      expect(older.basedOn.skinProfile).toBe(true);
    });

    it('records the choice, refuses an old notice, and keeps owned products', async () => {
      const who = await ready({ granted: null });
      const put = (granted: boolean, noticeVersion = notice) => call(app, who.token, 'put', '/skin-profile/privacy', { granted, noticeVersion });
      expect((await ok('privacy-undecided', contract.privacy, call(app, who.token, 'get', '/skin-profile/privacy'))).activity).toBe('NOT_ALLOWED');
      await refused('privacy-notice-changed', put(true, 'older'), 409, 'NOTICE_CHANGED');
      expect(await ok('privacy-granted', contract.privacy, put(true))).toMatchObject({ personalization: { status: 'GRANTED' }, activity: 'ALLOWED' });
      expect(await ok('privacy-declined', contract.privacy, put(false))).toMatchObject({ personalization: { status: 'DECLINED' }, activity: 'NOT_ALLOWED' });
      await refused('privacy-invalid', call(app, who.token, 'put', '/skin-profile/privacy', { granted: 'yes' }), 422);

      const own = `/skin-profile/owned-products/${products['synthetic-0']}`;
      await ok('owned-added', contract.ownedProducts, call(app, who.token, 'put', own, { usage: 'IN_USE' }));
      expect((await ok('owned', contract.ownedProducts, call(app, who.token, 'get', '/skin-profile/owned-products'))).items).toHaveLength(1);
      await ok('owned-suggestions', contract.ownedSuggestions, call(app, who.token, 'get', '/skin-profile/owned-products/suggestions'));
      expect((await ok('owned-removed', contract.ownedProducts, call(app, who.token, 'delete', own))).items).toHaveLength(0);
      await refused('owned-unknown', call(app, who.token, 'put', `/skin-profile/owned-products/${generateUuidV7()}`, { usage: 'IN_USE' }), 404);
      await ok('skin-data-deleted', contract.message, call(app, who.token, 'delete', '/skin-profile/data'));
      expect((await ok('details-after-delete', contract.details, call(app, who.token, 'get', '/skin-profile/details'))).exists).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  describe('routines', () => {
    it('explains why nothing was made, and makes, repeats and shows a routine', async () => {
      const nobody = await customer();
      expect(await ok('routine-current-none', contract.currentRoutine, call(app, nobody.token, 'get', '/routines/current'))).toMatchObject({ routine: null, readiness: { canGenerate: false, reasons: [{ code: 'NO_PROFILE' }] } });
      expect(await ok('routine-blocked', contract.generated, call(app, nobody.token, 'post', '/routines', {}))).toMatchObject({ outcome: 'BLOCKED', routine: null });
      const allergic = await ready({ answers: { allergies: { selection: ['NOT_SURE'] } } });
      expect((await ok('routine-blocked-allergy', contract.generated, call(app, allergic.token, 'post', '/routines', {}))).reasons[0]!.code).toBe('ALLERGY_INFORMATION_INSUFFICIENT');
      const { id: declared } = await prisma.ingredient.findFirstOrThrow({ where: { nameEn: 'Synthetic Base' } });
      const none = await ready({ answers: { allergies: { selection: ['KNOWN'], ingredientIds: [declared] } } });
      expect((await ok('routine-no-products', contract.generated, call(app, none.token, 'post', '/routines', {}))).outcome).toBe('NO_ELIGIBLE_PRODUCTS');

      const who = await ready();
      const key = { 'Idempotency-Key': generateUuidV7() };
      const { routine } = await ok('routine-created', contract.generated, call(app, who.token, 'post', '/routines', { useOwnedProducts: true }, key), 201);
      const again = await call(app, who.token, 'post', '/routines', { useOwnedProducts: true }, key);
      expect([again.status, again.headers['idempotency-replayed'], again.body.data.routine.id]).toEqual([200, 'true', routine!.id]);
      await refused('routine-key-conflict', call(app, who.token, 'post', '/routines', { useOwnedProducts: false }, key), 409, 'IDEMPOTENCY_KEY_CONFLICT');
      expect((await ok('routine-current', contract.currentRoutine, call(app, who.token, 'get', '/routines/current'))).routine).toMatchObject({ id: routine!.id, isActive: true, state: { status: 'CURRENT' } });
      await ok('routine', contract.routine, call(app, who.token, 'get', `/routines/${routine!.id}`));
      expect((await ok('routine-list', contract.routineList, call(app, who.token, 'get', '/routines?page=1&limit=20'))).items).toHaveLength(1);
      await refused('routine-of-someone-else', call(app, nobody.token, 'get', `/routines/${routine!.id}`), 404);
      await refused('routine-list-invalid', call(app, who.token, 'get', '/routines?limit=500'), 422);
    });

    it('swaps, schedules, fills the cart and keeps the history', async () => {
      const who = await ready({ answers: { routineComplexity: 'COMPLETE' } });
      const first = contract.routine.parse(await generate(who));
      const step = (r: z.output<typeof contract.routine>, code: string, period = 0) => r.periods[period]!.steps.find((s) => s.code === code)!;
      const base = `/routines/${first.id}`;
      const { items } = await ok('routine-alternatives', contract.alternatives, call(app, who.token, 'get', `${base}/steps/${step(first, 'CLEANSER').id}/alternatives`));
      expect(items[0]!.appliesTo.length).toBeGreaterThan(0);
      const swap = { expectedVersion: first.version, productId: items[0]!.product.id, applyTo: 'SAME_PRODUCT' };
      await refused('routine-swap-stale', call(app, who.token, 'patch', `${base}/steps/${step(first, 'CLEANSER').id}`, { ...swap, expectedVersion: 99 }), 409, 'STALE_VERSION');
      await refused('routine-swap-unsuitable', call(app, who.token, 'patch', `${base}/steps/${step(first, 'CLEANSER').id}`, { ...swap, productId: products['synthetic-3'] }), 409, 'ALTERNATIVE_NOT_AVAILABLE');
      const second = await ok('routine-swapped', contract.routine, call(app, who.token, 'patch', `${base}/steps/${step(first, 'CLEANSER').id}`, swap));
      expect(second.id).not.toBe(first.id);
      expect(second.replacedRoutineId).toBe(first.id);
      expect(await ok('routine-archived', contract.routine, call(app, who.token, 'get', base))).toMatchObject({ isActive: false, state: { status: 'ARCHIVED' }, cost: { current: null } });
      await refused('routine-not-active', call(app, who.token, 'post', `${base}/cart`, {}), 409, 'ROUTINE_NOT_ACTIVE');

      const url = `/routines/${second.id}`;
      const plan = { expectedVersion: second.version, morningTime: '07:30', eveningTime: '21:30', timezone: 'Asia/Riyadh', remindersEnabled: true };
      const limited = second.periods[1]!.steps.find((s) => s.canChooseDays);
      await refused('routine-schedule-invalid', call(app, who.token, 'put', `${url}/schedule`, { ...plan, timezone: null }), 422);
      const scheduled = await ok('routine-scheduled', contract.routine, call(app, who.token, 'put', `${url}/schedule`, { ...plan, ...(limited && { steps: [{ stepId: limited.id, days: [1, 4] }] }) }));
      expect(scheduled.schedule).toEqual({ morningTime: '07:30', eveningTime: '21:30', timezone: 'Asia/Riyadh', remindersEnabled: true });

      const cart = await ok('routine-cart', contract.routineCart, call(app, who.token, 'post', `${url}/cart`, {}));
      expect(new Set(cart.items.map((i) => i.outcome))).toEqual(new Set(['ADDED']));
      expect(new Set((await ok('routine-cart-again', contract.routineCart, call(app, who.token, 'post', `${url}/cart`, { scope: 'REQUIRED' }))).items.map((i) => i.outcome))).toEqual(new Set(['ALREADY_IN_CART']));
      await refused('routine-cart-invalid', call(app, who.token, 'post', `${url}/cart`, { includeOwned: true }), 422);

      // The reminder, exactly as the app receives it.
      const job = await prisma.backgroundJob.findFirstOrThrow({ where: { type: 'ROUTINE_REMINDER', dedupeKey: { startsWith: `routine-reminder:${second.id}:MORNING` } } });
      expect(await jobs.runByDedupeKey(job.dedupeKey, new Date(job.runAt.getTime() + 60_000))).toBe('rescheduled');
      const inbox = await call(app, who.token, 'get', '/notifications?type=ROUTINE');
      expect(inbox.body.data.items).toHaveLength(1);
      expect(contract.reminder.parse(inbox.body.data.items[0]).data).toMatchObject({ event: 'ROUTINE_REMINDER', routineId: second.id, period: 'MORNING' });
      save('notifications-routine', inbox.status, inbox.body);

      // New answers make it outdated: still shown, and its products can still be bought, but it is not edited any more.
      const { version } = (await call(app, who.token, 'get', '/skin-profile/details')).body.data;
      await call(app, who.token, 'put', '/skin-profile/answers', submission(version, { concerns: ['NONE'] }));
      expect((await ok('routine-outdated', contract.currentRoutine, call(app, who.token, 'get', '/routines/current'))).routine!.state).toMatchObject({ status: 'OUTDATED', reasons: [{ code: 'PROFILE_CHANGED' }] });
      await refused('routine-outdated-swap', call(app, who.token, 'get', `${url}/steps/${step(second, 'CLEANSER').id}/alternatives`), 409, 'ROUTINE_OUTDATED');
      expect((await call(app, who.token, 'post', `${url}/cart`, {})).status).toBe(200);
      // A declared allergy to something in it does stop everything.
      const { id: declared } = await prisma.ingredient.findFirstOrThrow({ where: { nameEn: 'Synthetic Base' } });
      await call(app, who.token, 'put', '/skin-profile/answers', submission(version + 1, { allergies: { selection: ['KNOWN'], ingredientIds: [declared] } }));
      expect((await ok('routine-needs-review', contract.currentRoutine, call(app, who.token, 'get', '/routines/current'))).routine!.state.status).toBe('NEEDS_REVIEW');
      await refused('routine-needs-review-cart', call(app, who.token, 'post', `${url}/cart`, {}), 409, 'ROUTINE_NEEDS_REVIEW');
      expect((await ok('routine-archive', contract.routine, call(app, who.token, 'post', `${url}/archive`, { expectedVersion: scheduled.version }))).isActive).toBe(false);
      await ok('routine-deleted', contract.message, call(app, who.token, 'delete', url));
      await refused('routine-gone', call(app, who.token, 'get', url), 404);
    });
  });

  // ---------------------------------------------------------------------------
  describe('recommendations', () => {
    it('gives every kind of viewer an answer of the same shape', async () => {
      const product = `/recommendations/products/${products['synthetic-0']}`;
      expect(await ok('home-guest', contract.sections, call(app, null, 'get', '/recommendations/home'))).toMatchObject({ personalization: 'SIGN_IN', activity: null });
      await ok('product-guest', contract.sections, call(app, null, 'get', product));
      const who = await ready();
      await generate(who);
      const mine = await ok('home-customer', contract.sections, call(app, who.token, 'get', '/recommendations/home'));
      expect(mine).toMatchObject({ personalization: 'ON', activity: 'ALLOWED' });
      expect(mine.sections[0]).toMatchObject({ section: 'FOR_YOU', personalized: true, basis: 'PERSONAL', note: { code: 'NOT_MEDICAL_ADVICE' } });
      await ok('product-customer', contract.sections, call(app, who.token, 'get', `${product}?limit=5`));
      expect((await ok('section-routine', contract.sections, call(app, who.token, 'get', '/recommendations/sections/ROUTINE_PRODUCTS'))).sections[0]).toMatchObject({ basis: 'OWN_ROUTINE' });
      const undecided = await ready({ granted: null });
      expect(await ok('home-permission-missing', contract.sections, call(app, undecided.token, 'get', '/recommendations/home'))).toMatchObject({ personalization: 'OFF', activity: 'NOT_ALLOWED' });
      const minor = await ready({ answers: { ageRange: 'UNDER_18', concerns: ['NONE'] } });
      const restricted = await ok('home-age-restricted', contract.sections, call(app, minor.token, 'get', '/recommendations/home'));
      expect(restricted).toMatchObject({ personalization: 'ON', activity: 'AGE_RESTRICTED' });
      expect(restricted.sections.every((s) => !s.personalized)).toBe(true);
      await prisma.skinPersonalizationConsent.updateMany({ where: { userId: undecided.id }, data: { granted: true } });
      await prisma.skinPersonalizationConsent.create({ data: { id: generateUuidV7(), userId: undecided.id, granted: true, noticeVersion: 'draft-2026-12' } });
      expect((await ok('home-notice-outdated', contract.sections, call(app, undecided.token, 'get', '/recommendations/home'))).activity).toBe('NOTICE_OUTDATED');
      await refused('section-unknown', call(app, null, 'get', '/recommendations/sections/BEST'), 422);
      await refused('product-unknown', call(app, null, 'get', `/recommendations/products/${generateUuidV7()}`), 404);
      await refused('invalid-token', call(app, 'not-a-token', 'get', '/recommendations/home'), 401);
    });

    it('accepts events once, "not interested" with undo, and deletes the history', async () => {
      const who = await ready();
      const { sections } = (await call(app, who.token, 'get', '/recommendations/home')).body.data;
      const { contextId, items } = sections[0];
      const list = [{ type: 'PRODUCT_VIEW', productId: products['synthetic-1'], source: 'SEARCH' }, { type: 'IMPRESSION', contextId }, { type: 'CLICK', contextId, productId: items[0].product.id }];
      const post = (events: object[], token: string | null = who.token) => call(app, token, 'post', '/recommendations/events', { events });
      expect((await ok('events', contract.events, post(list), 202)).received).toBe(3);
      expect((await ok('events-again', contract.events, post(list), 202)).stored).toBe(0);
      await refused('events-invalid', post([{ type: 'PURCHASE', productId: products['synthetic-1'] }]), 422);
      expect((await ok('recently-viewed', contract.sections, call(app, who.token, 'get', '/recommendations/sections/RECENTLY_VIEWED'))).sections[0]!.items[0]!.product.id).toBe(products['synthetic-1']);
      const url = `/recommendations/feedback/${items[0].product.id}`;
      expect((await ok('not-interested', contract.feedback, call(app, who.token, 'put', url))).notInterested).toBe(true);
      expect((await ok('not-interested-undone', contract.feedback, call(app, who.token, 'delete', url))).notInterested).toBe(false);
      await refused('not-interested-permission', call(app, (await ready({ granted: false })).token, 'put', url), 409, 'PERSONALIZATION_NOT_ALLOWED');
      await refused('not-interested-age', call(app, (await ready({ answers: { ageRange: 'UNDER_18', concerns: ['NONE'] } })).token, 'put', url), 409, 'AGE_RESTRICTED');
      await ok('history-deleted', contract.message, call(app, who.token, 'delete', '/recommendations/history'));
      expect((await call(app, who.token, 'get', '/recommendations/sections/RECENTLY_VIEWED')).body.data.sections).toEqual([]);
      const busy = await customer();
      for (let i = 0; i < 60; i += 1) await post(list.slice(0, 1), busy.token);
      const limited = await refused('events-too-many', post(list.slice(0, 1), busy.token), 429);
      expect((limited.error.details as { retryAfterSeconds: number }).retryAfterSeconds).toBeGreaterThan(0);
    });
  });

  // ---------------------------------------------------------------------------
  describe.each([[false, false], [true, false], [false, true], [true, true]])('switches: routine %s, personal recommendations %s', (skinRoutine, personal) => {
    let target: App;
    let queue: JobQueue;
    beforeAll(() => {
      queue = new JobQueue(prisma, { paused: () => false });
      target = build({ SKIN_ROUTINE_ENABLED: skinRoutine, PERSONALIZED_RECOMMENDATIONS_ENABLED: personal }, queue);
    });
    const name = (what: string) => `switch-${what}-${skinRoutine ? 'on' : 'off'}-${personal ? 'on' : 'off'}`;

    it('opens exactly what is released to customers', async () => {
      expect(await ok(name('features'), contract.features, call(target, null, 'get', '/features'))).toEqual({ skinRoutine, personalizedRecommendations: personal });
      const who = await ready({}, target);
      // Made while the feature was on, so there is something to read, to delete and to be reminded of.
      const made = await generate(who);
      await call(app, who.token, 'put', `/routines/${made.id}/schedule`, { expectedVersion: 1, morningTime: '07:30', eveningTime: null, timezone: 'Asia/Riyadh', remindersEnabled: true });
      const routineCalls: Array<[Method, string, object?]> = [['get', '/routines/current'], ['get', '/routines'], ['get', `/routines/${made.id}`], ['post', '/routines', {}]];
      for (const [method, url, body] of routineCalls) {
        const res = call(target, who.token, method, url, body);
        if (skinRoutine) expect((await res).status, url).toBeLessThan(300);
        else await refused('feature-not-available', res, 403, 'FEATURE_NOT_AVAILABLE');
      }
      const page = await ok(name('home'), contract.sections, call(target, who.token, 'get', '/recommendations/home'));
      expect(page.personalization).toBe(personal ? 'ON' : 'NOT_AVAILABLE');
      expect(page.activity).toBe(personal ? 'ALLOWED' : null);
      expect(page.sections.some((s) => s.personalized)).toBe(personal);
      const inRoutine = (await call(target, who.token, 'get', '/recommendations/sections/ROUTINE_PRODUCTS')).body.data;
      expect(inRoutine.sections.length > 0).toBe(skinRoutine && personal);
      if (!(skinRoutine && personal)) expect(inRoutine.omitted[0].reason).toBe('FEATURE_NOT_AVAILABLE');

      const view = call(target, who.token, 'post', '/recommendations/events', { events: [{ type: 'PRODUCT_VIEW', productId: products['synthetic-1'] }] });
      const feedback = call(target, who.token, 'put', `/recommendations/feedback/${products['synthetic-1']}`);
      if (personal) {
        expect((await view).body.data.stored).toBe(1);
        expect((await feedback).status).toBe(200);
      } else {
        await refused('events-not-available', view, 403, 'FEATURE_NOT_AVAILABLE');
        await refused('feedback-not-available', feedback, 403, 'FEATURE_NOT_AVAILABLE');
        expect(await prisma.recommendationEvent.count({ where: { userId: who.id } })).toBe(0);
      }
      // The older list, the profile and every way to delete something work in every combination.
      expect((await call(target, who.token, 'get', '/recommendations')).body.data.basedOn.skinProfile).toBe(true);
      for (const [method, url] of [['delete', `/recommendations/feedback/${products['synthetic-1']}`], ['delete', '/recommendations/history'], ['get', '/skin-profile/details'], ['get', '/skin-profile/privacy']] as Array<[Method, string]>) {
        expect((await call(target, who.token, method, url)).status, url).toBe(200);
      }
      const latest = await prisma.routine.findFirstOrThrow({ where: { activeUserId: who.id } });
      expect((await call(target, who.token, 'delete', `/routines/${latest.id}`)).status).toBe(200);
    });

    it('sends reminders only while the routine is released, and keeps the job for later', async () => {
      const who = await ready();
      const made = await generate(who);
      await call(app, who.token, 'put', `/routines/${made.id}/schedule`, { expectedVersion: 1, morningTime: '07:30', eveningTime: null, timezone: 'Asia/Riyadh', remindersEnabled: true });
      const job = await prisma.backgroundJob.findFirstOrThrow({ where: { type: 'ROUTINE_REMINDER', dedupeKey: { startsWith: `routine-reminder:${made.id}:` } } });
      await queue.runByDedupeKey(job.dedupeKey, new Date(job.runAt.getTime() + 60_000));
      expect(await prisma.notification.count({ where: { userId: who.id, type: 'ROUTINE' } })).toBe(skinRoutine ? 1 : 0);
      const after = await prisma.backgroundJob.findUniqueOrThrow({ where: { id: job.id } });
      expect(after).toMatchObject({ status: 'PENDING', lastError: skinRoutine ? 'SENT' : 'FEATURE_OFF' });
      expect(after.runAt.getTime()).toBe(job.runAt.getTime() + 86_400_000);
    });

    it('keeps the shop open to everyone, the totals up to date and the dashboard usable', async () => {
      const guest = await ok(name('home-guest'), contract.sections, call(target, null, 'get', '/recommendations/home'));
      expect(guest.sections.length).toBeGreaterThan(0);
      expect(guest.sections.every((s) => !s.personalized)).toBe(true);
      expect((await call(target, null, 'get', `/recommendations/products/${products['synthetic-0']}`)).body.data.sections.length).toBeGreaterThan(0);
      for (const url of ['/catalog/products', '/catalog/products?sort=popularity', '/skin-profile/questionnaire']) expect((await call(target, null, 'get', url)).status, url).toBe(200);

      await target.locals.recommendationRefresh.runSoon();
      await queue.whenIdle();
      expect((await prisma.backgroundJob.findFirstOrThrow({ where: { type: 'RECOMMENDATION_REFRESH' } })).lastError).toBeNull();

      const overview = (await call(target, admin, 'get', '/admin/skin-intelligence/overview')).body.data;
      expect(JSON.stringify(overview)).toContain(`"skinRoutine":${skinRoutine}`);
      const health = (await call(target, admin, 'get', '/admin/skin-intelligence/health')).body.data;
      expect(health.features).toEqual({ skinRoutine, personalizedRecommendations: personal });
      const profile = { ageRange: 'AGE_25_35', skinTypeId: taxonomy.type.OILY, sensitivity: 'LOW' };
      for (const [method, url, body] of [
        ['get', '/admin/recommendations/settings'], ['get', '/admin/recommendations/status'], ['get', '/admin/skin-routine/template'], ['get', '/admin/skin-routine/coverage'], ['get', '/admin/skin-questionnaire'],
        ['post', '/admin/recommendations/preview', { profile }], ['post', '/admin/skin-routine/preview', { profile }],
      ] as Array<[Method, string, object?]>) {
        const res = await call(target, admin, method, url, body);
        expect(res.status, `${url} ${JSON.stringify(res.body).slice(0, 300)}`).toBe(200);
      }
    });
  });
});
