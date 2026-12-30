/**
 * Product intelligence against a REAL MySQL 8 (isolated QA container). All ingredients, rules and products are synthetic:
 * nothing here is a statement about a real product.
 */
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateAccessToken } from '@/common/utils/jwt.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import { prisma } from '@/database/prisma.js';
import type { AuditService } from '@/modules/audit/audit.service.js';
import type { InbucoCatalogSource } from '@/modules/erp/inbuco.client.js';
import { NOTICE_VERSION } from '@/modules/skin-questionnaire/questionnaire.catalogue.js';
import { ErpSyncService } from '@/modules/erp/inbuco.sync.js';
import { ProductIntelligenceRepository } from '@/modules/product-intelligence/product-intelligence.repository.js';
import { ProductIntelligenceService } from '@/modules/product-intelligence/product-intelligence.service.js';

import { seedBeautyGoals } from '../../prisma/seeds/beautyGoals.seed.js';
import { seedPermissions } from '../../prisma/seeds/permissions.seed.js';
import { seedSkinConcerns } from '../../prisma/seeds/skinConcerns.seed.js';
import { seedSkinTypes } from '../../prisma/seeds/skinTypes.seed.js';

const PI = '/api/admin/product-intelligence';
const run = Date.now().toString(36);
let counter = 0;

type Method = 'get' | 'post' | 'patch' | 'put';

describe('real MySQL: product intelligence', () => {
  let app: ReturnType<typeof createApp>;
  let editor: { id: string; token: string };
  let approver: { id: string; token: string };
  let customer: { id: string; token: string };
  const type: Record<string, string> = {};
  const concern: Record<string, string> = {};
  const goal: Record<string, string> = {};
  const step: Record<string, string> = {};
  let ingA: string;
  let ingB: string;
  let ingC: string;

  const send = (method: Method, path: string, body?: object, token = editor.token) => {
    const req = request(app)[method](path.startsWith('/api') ? path : `${PI}${path}`).set({ Authorization: `Bearer ${token}` });
    return body ? req.send(body) : req;
  };
  const ok = async (pending: request.Test | Promise<request.Response> | request.Response, status = 200) => {
    const res = await pending;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body.data;
  };

  async function user(role: 'CUSTOMER' | 'ADMIN', permissions: string[] = []) {
    const id = generateUuidV7();
    const n = Math.floor(10000000 + Math.random() * 89999999);
    const phoneE164 = `+2011${n}`;
    await prisma.user.create({ data: { id, fullName: `QA ${role} ${n}`, phoneCountryCode: '+20', phoneNumber: `11${n}`, phoneE164, passwordHash: 'x', role, status: 'ACTIVE' } });
    for (const code of permissions) {
      const permission = await prisma.permission.findUniqueOrThrow({ where: { code } });
      await prisma.adminPermission.create({ data: { id: generateUuidV7(), userId: id, permissionId: permission.id } });
    }
    return { id, token: generateAccessToken({ userId: id, phoneE164, email: null, role }) };
  }
  async function product(over: object = {}) {
    const id = generateUuidV7();
    const n = `${run}-${counter++}`;
    await prisma.product.create({ data: { id, erpExternalId: `pi-${n}`, sku: `PI-${n}`, name: `Synthetic ${n}`, slug: `pi-${n}`, regularPrice: '50.00', status: 'ACTIVE', ...over } });
    return id;
  }
  const ingredient = async (name: string, over: object = {}) => (await ok(send('post', '/ingredients', { nameEn: `${name} ${run}`, ...over }), 201)).id as string;
  /** Edits a shared record as a client that has just loaded it. */
  const edit = async (path: string, body: object) => {
    const id = path.split('/').at(-1)!;
    const rows = await Promise.all([
      prisma.ingredient.findUnique({ where: { id } }), prisma.ingredientGroup.findUnique({ where: { id } }), prisma.routineStepDefinition.findUnique({ where: { id } }),
      prisma.skinType.findUnique({ where: { id } }), prisma.skinConcern.findUnique({ where: { id } }), prisma.beautyGoal.findUnique({ where: { id } }),
    ]);
    return send('patch', path, { expectedVersion: rows.find(Boolean)!.version, ...body });
  };
  const get = (id: string) => ok(send('get', `/products/${id}`));
  const save = async (id: string, changes: object) => ok(send('patch', `/products/${id}`, { expectedVersion: (await get(id)).review.version, changes }));
  const act = async (id: string, action: string, body: object = {}, token = approver.token) =>
    ok(send('post', `/products/${id}/${action}`, { expectedVersion: (await get(id)).review.version, ...body }, token));
  const full = (over: object = {}) => ({
    careClass: 'FACE_SKINCARE', routineStepId: step.SERUM, useMorning: true, useEvening: true, usageFrequency: 'DAILY', instructionsAr: 'نص تجريبي', instructionsEn: 'Synthetic text',
    ingredientsDeclaration: 'COMPLETE', ingredients: [{ ingredientId: ingA, isKey: true }], allergenDeclaration: 'NONE_DECLARED', sensitiveSkin: 'SUITABLE', restrictionStatus: 'NONE',
    skinTypeIds: [type.OILY, type.DRY], beautyGoalIds: [goal.HYDRATION], routineEnabled: true, ...over,
  });
  async function approved(over: object = {}) {
    const id = await product();
    await save(id, full(over));
    await act(id, 'submit', {}, editor.token);
    const data = await act(id, 'approve');
    expect(data.review.status).toBe('APPROVED');
    return id;
  }
  const statusOf = async (id: string) => (await get(id)).review.status as string;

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
    for (const row of await prisma.routineStepDefinition.findMany()) step[row.code] = row.id;
    editor = await user('ADMIN', ['PRODUCTS_VIEW', 'PRODUCTS_UPDATE']);
    approver = await user('ADMIN', ['PRODUCTS_VIEW', 'PRODUCTS_UPDATE', 'PRODUCT_INTELLIGENCE_APPROVE']);
    customer = await user('CUSTOMER');
    ingA = await ingredient('Synthetic A');
    ingB = await ingredient('Synthetic B');
    ingC = await ingredient('Synthetic C');
  });
  afterAll(async () => { await prisma.$disconnect(); });

  // ---------------------------------------------------------------------------
  describe('taxonomy', () => {
    it('seeds link merged concerns, are safe to repeat, and never undo admin edits', async () => {
      const rows = await prisma.skinConcern.findMany({ where: { code: { in: ['AGING', 'PIGMENTATION'] } }, include: { canonical: true } });
      expect(Object.fromEntries(rows.map((r) => [r.code, r.canonical?.code]))).toEqual({ AGING: 'WRINKLES', PIGMENTATION: 'DARK_SPOTS' });
      const original = await prisma.beautyGoal.findUniqueOrThrow({ where: { code: 'SOOTHING' } });
      await ok(edit(`/taxonomies/beauty-goals/${original.id}`, { nameAr: 'اسم معدل' }));
      expect(await seedBeautyGoals(prisma)).toMatchObject({ created: 0, updated: 0 });
      expect((await prisma.beautyGoal.findUniqueOrThrow({ where: { code: 'SOOTHING' } })).nameAr).toBe('اسم معدل');
      await prisma.beautyGoal.update({ where: { id: original.id }, data: { nameAr: original.nameAr } });
    });

    it('lists only canonical concerns publicly and in the dashboard, with the unchanged public shape', async () => {
      const res = await request(app).get('/api/skin-profile/concerns');
      expect(res.status).toBe(200);
      const codes = res.body.data.map((c: { code: string }) => c.code);
      expect(codes).toEqual(expect.arrayContaining(['WRINKLES', 'DARK_SPOTS', 'UNEVEN_TONE']));
      expect(codes).not.toEqual(expect.arrayContaining(['AGING']));
      expect(codes).not.toContain('PIGMENTATION');
      expect(Object.keys(res.body.data[0]).sort()).toEqual(['code', 'description', 'iconUrl', 'id', 'name']);
      const managed = (await ok(send('get', '/taxonomies/skin-concerns'))).items;
      expect(managed.find((c: { code: string }) => c.code === 'WRINKLES').mergedOptions).toMatchObject([{ code: 'AGING' }]);
      expect((await edit(`/taxonomies/skin-concerns/${concern.AGING}`, { nameEn: 'X' })).status).toBe(404);
    });

    it('still accepts old concern ids, stores them as sent, and shows the canonical option once', async () => {
      const shopper = await user('CUSTOMER');
      const body = { skinTypeId: type.DRY, concernIds: [concern.AGING, concern.WRINKLES, concern.PIGMENTATION], beautyGoalIds: [goal.HYDRATION], ageRange: 'AGE_25_35', productPreference: 'NATURAL' };
      const created = await ok(send('post', '/api/skin-profile', body, shopper.token), 201);
      expect(created.concerns.map((c: { code: string }) => c.code).sort()).toEqual(['DARK_SPOTS', 'WRINKLES']);
      const stored = () => prisma.questionnaireResponseConcern.findMany({ where: { response: { skinProfiles: { some: { userId: shopper.id } } } } });
      expect((await stored()).map((r) => r.skinConcernId).sort()).toEqual([...body.concernIds].sort());
      await ok(send('patch', '/api/skin-profile', { productPreference: 'PREMIUM' }, shopper.token));
      expect((await stored()).map((r) => r.skinConcernId).sort()).toEqual([...body.concernIds].sort());
    });

    it('stores old concern ids on products as the canonical option, on both product screens', async () => {
      const id = await product();
      expect((await save(id, { skinConcernIds: [concern.AGING] })).intelligence.skinConcernIds).toEqual([concern.WRINKLES]);
      const detail = await ok(send('patch', `/api/admin/products/${id}`, { skinConcernIds: [concern.PIGMENTATION, concern.DARK_SPOTS] }));
      expect(detail.skinConcerns.map((c: { code: string }) => c.code)).toEqual(['DARK_SPOTS']);
    });

    it('keeps an old merged tag while its canonical option stays, so the merge can be undone', async () => {
      const id = await product();
      await prisma.productSkinConcern.createMany({ data: [concern.AGING, concern.WRINKLES].map((skinConcernId) => ({ productId: id, skinConcernId: skinConcernId! })) });
      const tags = async () => (await prisma.productSkinConcern.findMany({ where: { productId: id } })).map((t) => t.skinConcernId).sort();
      await save(id, { skinConcernIds: [concern.WRINKLES, concern.ACNE] });
      expect(await tags()).toEqual([concern.AGING, concern.WRINKLES, concern.ACNE].sort());
      await save(id, { skinConcernIds: [concern.ACNE] });
      expect(await tags()).toEqual([concern.ACNE]);
    });
  });

  // ---------------------------------------------------------------------------
  describe('ingredient library', () => {
    it('rejects duplicates by name, alias, case and spacing, and finds ingredients by alias and Arabic name', async () => {
      const id = await ingredient('Lib One', { aliases: [`Alias ${run}`], nameAr: `مكون ${run}` });
      for (const body of [{ nameEn: `lib  ONE ${run}` }, { nameEn: `alias ${run}` }, { nameEn: `Lib Two ${run}`, aliases: [`LIB ONE ${run}`] }]) {
        expect((await send('post', '/ingredients', body)).status, JSON.stringify(body)).toBe(409);
      }
      expect((await send('post', '/ingredients', { nameEn: `Self ${run}`, aliases: [`self ${run}`] })).status).toBe(422);
      for (const search of [`Alias ${run}`, `مكون ${run}`]) {
        const { items } = await ok(send('get', `/ingredients?search=${encodeURIComponent(search)}`));
        expect(items.map((i: { id: string }) => i.id)).toEqual([id]);
      }
      const race = await Promise.all(Array.from({ length: 5 }, () => send('post', '/ingredients', { nameEn: `Race ${run}` })));
      expect(race.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
    });

    it('keeps an inactive ingredient on existing products but refuses it for new ones and for approval', async () => {
      const old = await ingredient('Retired');
      const id = await product();
      await save(id, full({ ingredients: [{ ingredientId: old }] }));
      await ok(edit(`/ingredients/${old}`, { isActive: false }));
      await save(id, { adminPriority: 3 });
      await act(id, 'submit', {}, editor.token);
      const { review } = await get(id);
      expect((await send('post', `/products/${id}/approve`, { expectedVersion: review.version }, approver.token)).status).toBe(422);
      expect((await send('patch', `/products/${await product()}`, { expectedVersion: 0, changes: { ingredientsDeclaration: 'PARTIAL', ingredients: [{ ingredientId: old }] } })).status).toBe(422);
    });
  });

  // ---------------------------------------------------------------------------
  describe('editing and review', () => {
    it('shows an untouched product as an empty draft without creating a row', async () => {
      const id = await product();
      const data = await get(id);
      expect(data).toMatchObject({ review: { status: 'DRAFT', version: 0 }, ingredientsReview: 'NOT_PROVIDED', completeness: { routine: { percent: 0 } }, eligibility: { recommendation: { eligible: true, reasons: [] } } });
      expect(data.eligibility.routine.reasons).toEqual(['NOT_CLASSIFIED', 'ROUTINE_DISABLED', 'NOT_APPROVED']);
      expect(await prisma.productIntelligence.count({ where: { productId: id } })).toBe(0);
    });

    it('goes draft -> review -> approved, and completeness alone never makes a product eligible', async () => {
      const id = await product();
      const draft = await save(id, full());
      expect(draft.completeness.routine.percent).toBe(100);
      expect(draft.ingredientsReview).toBe('PROVIDED_NOT_REVIEWED');
      expect(draft.eligibility.routine).toMatchObject({ eligible: false, reasons: ['NOT_APPROVED'] });
      expect((await send('post', `/products/${id}/approve`, { expectedVersion: 1 }, approver.token)).status).toBe(409);
      expect((await act(id, 'submit', { note: 'Ready' }, editor.token)).review.status).toBe('PENDING_REVIEW');
      expect((await send('post', `/products/${id}/approve`, { expectedVersion: 2 }, editor.token)).status).toBe(403);
      const done = await act(id, 'approve');
      expect(done).toMatchObject({ ingredientsReview: 'REVIEWED_APPROVED', review: { status: 'APPROVED', approvedVersion: 3, version: 3, reviewedBy: { id: approver.id }, createdBy: { id: editor.id } } });
      expect(done.eligibility.routine).toEqual({ productId: id, eligible: true, reasons: [], blockedSkinTypeIds: [] });
      const history = await ok(send('get', `/products/${id}/history`));
      expect(history.items.map((e: { type: string }) => e.type)).toEqual(['APPROVED', 'SUBMITTED', 'UPDATED']);
      expect(history.items[0].snapshot).toMatchObject({ careClass: 'FACE_SKINCARE', ingredients: [{ ingredientId: ingA }] });
      const audit = await prisma.adminAuditLog.findMany({ where: { entityId: id, module: 'PRODUCT_INTELLIGENCE' } });
      expect(audit.map((a) => a.action).sort()).toEqual(['INTELLIGENCE_APPROVED', 'INTELLIGENCE_SUBMITTED', 'INTELLIGENCE_UPDATED']);
    });

    it('lets one admin with the permission enter and approve (no mandatory separation)', async () => {
      const id = await product();
      await ok(send('patch', `/products/${id}`, { expectedVersion: 0, changes: full() }, approver.token));
      await act(id, 'submit');
      expect((await act(id, 'approve')).review.status).toBe('APPROVED');
    });

    it('refuses to submit incomplete data and names what is missing', async () => {
      const id = await product();
      await save(id, full({ instructionsAr: null, sensitiveSkin: 'UNKNOWN' }));
      const res = await send('post', `/products/${id}/submit`, { expectedVersion: 1 });
      expect(res.status).toBe(422);
      expect(res.body.error.details.missingFields).toEqual(['INSTRUCTIONS_AR', 'SENSITIVE_SKIN']);
    });

    it('needs a new review after a safety change, not after other changes', async () => {
      const id = await approved();
      expect((await save(id, { adminPriority: 50, skinConcernIds: [concern.ACNE] })).review).toMatchObject({ status: 'APPROVED', approvalCurrent: true });
      expect((await save(id, { instructionsEn: 'Changed' })).review.status).toBe('DRAFT');
      const history = await ok(send('get', `/products/${id}/history?limit=1`));
      expect(history.items[0]).toMatchObject({ type: 'INVALIDATED', fromStatus: 'APPROVED', toStatus: 'DRAFT', changedFields: ['instructionsEn'] });
    });

    it('keeps "needs revision" until it is submitted again', async () => {
      const id = await approved();
      expect((await act(id, 'request-revision', { note: 'Check the source' })).review).toMatchObject({ status: 'NEEDS_REVISION', note: 'Check the source' });
      expect((await save(id, { instructionsEn: 'Fixed' })).review.status).toBe('NEEDS_REVISION');
      expect((await act(id, 'submit', {}, editor.token)).review.status).toBe('PENDING_REVIEW');
    });

    it('changing skin types or free-text ingredients on the catalogue screen also withdraws the approval; a tag does not', async () => {
      const id = await approved();
      await ok(send('patch', `/api/admin/products/${id}`, { isFeatured: true, tags: ['qa'], skinTypeIds: [type.DRY, type.OILY] }));
      expect(await statusOf(id)).toBe('APPROVED');
      await ok(send('patch', `/api/admin/products/${id}`, { skinTypeIds: [type.DRY] }));
      expect(await statusOf(id)).toBe('DRAFT');
      const second = await approved();
      await ok(send('patch', `/api/admin/products/${second}`, { ingredients: 'Synthetic label text' }));
      expect(await statusOf(second)).toBe('DRAFT');
    });

    it('refuses contradictory data and unknown references, and saves nothing', async () => {
      const id = await product();
      for (const changes of [{ usageFrequency: 'WEEKLY_LIMIT' }, { routineEnabled: true }, { routineStepId: generateUuidV7() }, { skinTypeIds: [generateUuidV7()] }, { ingredientsDeclaration: 'COMPLETE' }]) {
        expect((await send('patch', `/products/${id}`, { expectedVersion: 0, changes })).status, JSON.stringify(changes)).toBe(422);
      }
      expect((await get(id)).review.version).toBe(0);
      expect((await send('patch', `/products/${generateUuidV7()}`, { expectedVersion: 0, changes: { adminPriority: 1 } })).status).toBe(404);
    });
  });

  // ---------------------------------------------------------------------------
  describe('concurrency', () => {
    it('10 simultaneous first saves, and 10 saves of one version: exactly one wins each time', async () => {
      const id = await product();
      for (const expectedVersion of [0, 1]) {
        const results = await Promise.all(Array.from({ length: 10 }, (_, i) => send('patch', `/products/${id}`, { expectedVersion, changes: { adminPriority: expectedVersion * 20 + i + 1 } })));
        expect(results.filter((r) => r.status === 200)).toHaveLength(1);
        expect(results.filter((r) => r.status === 409)).toHaveLength(9);
      }
      expect(await prisma.productIntelligenceEvent.count({ where: { productId: id } })).toBe(2);
    });

    it('an approval of a version that was edited meanwhile is refused', async () => {
      const id = await product();
      await save(id, full());
      const { review } = await act(id, 'submit', {}, editor.token);
      await save(id, { instructionsEn: 'Edited while the reviewer was reading' });
      const res = await send('post', `/products/${id}/approve`, { expectedVersion: review.version }, approver.token);
      expect(res.status).toBe(409);
      expect(res.body.error.details).toMatchObject({ reason: 'STALE_VERSION' });
      expect(await statusOf(id)).toBe('DRAFT');
    });

    it('approval racing a shared ingredient change (15 trials): never left approved on outdated data', async () => {
      for (let trial = 0; trial < 15; trial++) {
        const shared = await ingredient(`Race ${trial}`);
        const id = await product();
        await save(id, full({ ingredients: [{ ingredientId: shared }] }));
        const { review } = await act(id, 'submit', {}, editor.token);
        const [approval, change] = await Promise.all([
          send('post', `/products/${id}/approve`, { expectedVersion: review.version }, approver.token),
          edit(`/ingredients/${shared}`, { warningEn: 'Synthetic warning' }),
        ]);
        expect(change.status, JSON.stringify(change.body)).toBe(200);
        expect([200, 409]).toContain(approval.status);
        expect(await statusOf(id)).toBe('PENDING_REVIEW');
      }
    });
  });

  describe('shared records: two people editing the same copy', () => {
    const stale = { reason: 'STALE_VERSION' };
    const race = async (requests: Array<PromiseLike<request.Response>>) => {
      const results = await Promise.all(requests);
      for (const res of results.filter((r) => r.status !== 200)) {
        expect(res.status, JSON.stringify(res.body)).toBe(409);
        expect(res.body.error.details).toEqual(stale);
      }
      return results.filter((r) => r.status === 200).length;
    };

    it('8 simultaneous edits of one version: exactly one is saved, for every kind of record', async () => {
      const id = await ingredient('Contended');
      const group = await ok(send('post', '/ingredient-groups', { code: `RACE_${run.toUpperCase()}`, nameEn: 'Race', nameAr: 'مجموعة' }), 201);
      const own = await ok(send('post', '/routine-steps', { code: `RACE_${run.toUpperCase()}`, nameEn: 'Race', nameAr: 'خطوة', sortOrder: 90 }), 201);
      const kind = await ok(send('post', '/taxonomies/skin-types', { code: `RACE_${run.toUpperCase()}`, nameEn: 'Race' }), 201);
      for (const path of [`/ingredients/${id}`, `/ingredient-groups/${group.id}`, `/routine-steps/${own.id}`, `/taxonomies/skin-types/${kind.id}`]) {
        const saved = await race(Array.from({ length: 8 }, (_, i) => send('patch', path, { expectedVersion: 1, nameAr: `اسم ${i}` })));
        expect(saved, path).toBe(1);
        expect(await race([send('patch', path, { expectedVersion: 1, nameAr: 'قديم' })]), path).toBe(0);
        expect(await race([send('patch', path, { expectedVersion: 2, nameAr: 'جديد' })]), path).toBe(1);
      }
      await prisma.skinType.delete({ where: { id: kind.id } });
      await prisma.routineStepDefinition.delete({ where: { id: own.id } });
    });

    it('a change of members makes an open edit of the other side stale', async () => {
      const id = await ingredient('Member');
      const group = await ok(send('post', '/ingredient-groups', { code: `BOTH_${run.toUpperCase()}`, nameEn: 'Both', nameAr: 'مجموعة' }), 201);
      await ok(send('patch', `/ingredients/${id}`, { expectedVersion: 1, groupIds: [group.id] }));
      expect(await race([send('patch', `/ingredient-groups/${group.id}`, { expectedVersion: 1, ingredientIds: [] })])).toBe(0);
      await ok(send('patch', `/ingredient-groups/${group.id}`, { expectedVersion: 2, ingredientIds: [] }));
      expect(await race([send('patch', `/ingredients/${id}`, { expectedVersion: 2, groupIds: [group.id] })])).toBe(0);
    });

    it('opposite edits of a group and its ingredient (20 trials) end in one saved state, never an error or a lost change', async () => {
      const id = await ingredient('Crossed');
      const group = await ok(send('post', '/ingredient-groups', { code: `CROSS_${run.toUpperCase()}`, nameEn: 'Cross', nameAr: 'مجموعة' }), 201);
      for (let trial = 0; trial < 20; trial++) {
        const [i, g] = await Promise.all([prisma.ingredient.findUniqueOrThrow({ where: { id } }), prisma.ingredientGroup.findUniqueOrThrow({ where: { id: group.id } })]);
        const member = (await prisma.ingredientGroupMember.count({ where: { groupId: group.id, ingredientId: id } })) > 0;
        const saved = await race([
          send('patch', `/ingredients/${id}`, { expectedVersion: i.version, groupIds: member ? [] : [group.id] }),
          send('patch', `/ingredient-groups/${group.id}`, { expectedVersion: g.version, ingredientIds: member ? [] : [id] }),
        ]);
        expect(saved).toBe(1);
        expect((await prisma.ingredientGroupMember.count({ where: { groupId: group.id, ingredientId: id } })) > 0).toBe(!member);
      }
    });
  });

  // ---------------------------------------------------------------------------
  describe('compatibility rules', () => {
    const rule = (body: object) => send('post', '/compatibility-rules', { scope: 'SAME_ROUTINE', effect: 'BLOCK', reasonEn: 'Synthetic rule', ...body });
    const side = (id: string, kind = 'INGREDIENT') => ({ type: kind, id });
    const decide = (id: string, action: string, expectedVersion: number, token = approver.token) => send('post', `/compatibility-rules/${id}/${action}`, { expectedVersion }, token);

    it('refuses duplicates in either direction and contradictions between scopes', async () => {
      const [x, y] = [await ingredient('Rule X'), await ingredient('Rule Y')];
      await ok(rule({ left: side(x), right: side(y) }), 201);
      expect((await rule({ left: side(y), right: side(x), effect: 'ALLOW' })).status).toBe(409);
      expect((await rule({ scope: 'SAME_PERIOD', left: side(y), right: side(x), effect: 'ALLOW' })).status).toBe(409);
      await ok(rule({ scope: 'SAME_PERIOD', left: side(y), right: side(x), effect: 'BLOCK' }), 201);
      expect((await rule({ left: side(x), right: side(generateUuidV7()) })).status).toBe(422);
    });

    it('has no effect as a draft; approving it re-opens affected reviews; approved rules cannot be edited', async () => {
      const x = await ingredient('Force X');
      const y = await ingredient('Force Y');
      const [withX, without] = [await approved({ ingredients: [{ ingredientId: x }] }), await approved()];
      const draft = await ok(rule({ left: side(x), right: side(y) }), 201);
      expect(await statusOf(withX)).toBe('APPROVED');
      expect((await decide(draft.id, 'approve', draft.version, editor.token)).status).toBe(403);
      const inForce = await ok(decide(draft.id, 'approve', draft.version));
      expect(inForce).toMatchObject({ status: 'APPROVED', impact: { affected: 1, approvalsWithdrawn: 1 } });
      expect(await statusOf(withX)).toBe('PENDING_REVIEW');
      expect(await statusOf(without)).toBe('APPROVED');
      expect((await send('patch', `/compatibility-rules/${draft.id}`, { expectedVersion: inForce.version, effect: 'ALLOW' })).status).toBe(409);
      expect((await decide(draft.id, 'withdraw', draft.version)).status).toBe(409);
      const withdrawn = await ok(decide(draft.id, 'withdraw', inForce.version));
      await ok(send('patch', `/compatibility-rules/${draft.id}`, { expectedVersion: withdrawn.version, effect: 'WARN' }));
    });

    it('blocks a product for a skin type through a group, and refuses approval when every skin type is blocked', async () => {
      const member = await ingredient('Group member');
      const group = await ok(send('post', '/ingredient-groups', { code: `G_${run}`, nameAr: 'مجموعة', nameEn: 'Synthetic group', ingredientIds: [member] }), 201);
      const id = await product();
      await save(id, full({ ingredients: [{ ingredientId: member }], adminPriority: 100 }));
      const forType = async (skinTypeId: string) => {
        const created = await ok(rule({ scope: 'SKIN_TYPE', left: side(group.id, 'GROUP'), skinTypeId }), 201);
        await ok(decide(created.id, 'approve', created.version));
      };
      await forType(type.DRY!);
      await act(id, 'submit', {}, editor.token);
      expect((await act(id, 'approve')).eligibility.routine).toMatchObject({ eligible: true, blockedSkinTypeIds: [type.DRY] });
      await forType(type.OILY!);
      const data = await get(id);
      expect(data.review.status).toBe('PENDING_REVIEW');
      expect(data.eligibility.routine.reasons).toEqual(['NOT_APPROVED', 'BLOCKED_FOR_ALL_SKIN_TYPES']);
      expect(data.applicableRules.map((r: { scope: string; effect: string; left: { nameEn: string }; skinType: { id: string } }) => [r.scope, r.effect, r.left.nameEn, r.skinType.id])).toEqual([
        ['SKIN_TYPE', 'BLOCK', 'Synthetic group', type.DRY],
        ['SKIN_TYPE', 'BLOCK', 'Synthetic group', type.OILY],
      ]);
      expect((await send('post', `/products/${id}/approve`, { expectedVersion: data.review.version }, approver.token)).status).toBe(422);
      await ok(edit(`/ingredient-groups/${group.id}`, { isActive: false }));
      const unblocked = await get(id);
      expect(unblocked.eligibility.routine.blockedSkinTypeIds).toEqual([]);
      expect(unblocked.applicableRules).toEqual([]);
    });

    it('a change of group members re-opens reviews only while an approved rule uses the group', async () => {
      const [m, n] = [await ingredient('Member M'), await ingredient('Member N')];
      const group = await ok(send('post', '/ingredient-groups', { code: `H_${run}`, nameAr: 'مجموعة', nameEn: 'Synthetic group 2', ingredientIds: [] }), 201);
      const id = await approved({ ingredients: [{ ingredientId: m }] });
      await ok(edit(`/ingredient-groups/${group.id}`, { ingredientIds: [m] }));
      expect(await statusOf(id)).toBe('APPROVED');
      const created = await ok(rule({ left: side(group.id, 'GROUP'), right: side(n) }), 201);
      await ok(decide(created.id, 'approve', created.version));
      await act(id, 'approve');
      await ok(edit(`/ingredients/${m}`, { groupIds: [] }));
      expect(await statusOf(id)).toBe('PENDING_REVIEW');
    });

    it('marks an ingredient as an allergen: approvals are withdrawn and "none declared" can no longer be approved', async () => {
      const x = await ingredient('Later allergen');
      const id = await approved({ ingredients: [{ ingredientId: x }] });
      await ok(edit(`/ingredients/${x}`, { nameAr: 'اسم فقط' }));
      expect(await statusOf(id)).toBe('APPROVED');
      await ok(edit(`/ingredients/${x}`, { isAllergen: true }));
      const { review } = await get(id);
      expect(review.status).toBe('PENDING_REVIEW');
      expect((await send('post', `/products/${id}/approve`, { expectedVersion: review.version }, approver.token)).status).toBe(422);
      await save(id, { allergenDeclaration: 'DECLARED', allergens: [{ ingredientId: x }] });
      await act(id, 'submit', {}, editor.token);
      expect((await act(id, 'approve')).review.status).toBe('APPROVED');
    });
  });

  // ---------------------------------------------------------------------------
  describe('relations', () => {
    const put = async (id: string, similar: object[], complementary: object[] = []) =>
      send('put', `/products/${id}/relations`, { expectedVersion: (await get(id)).review.version, similar, complementary });

    it('similar is mutual, complementary is one-way, and compatibility without a rule is unknown', async () => {
      const [a, b, c] = [await product(), await product(), await product()];
      await ok(await put(a, [{ productId: b, priority: 7 }], [{ productId: c }]));
      expect((await get(b)).relations.similar).toMatchObject([{ product: { id: a }, priority: 7, compatibility: { sameRoutine: 'UNKNOWN' } }]);
      expect((await get(c)).relations).toEqual({ similar: [], complementary: [] });
      expect((await get(a)).relations.complementary).toMatchObject([{ product: { id: c }, isActive: true }]);
      await ok(await put(b, []));
      expect((await get(a)).relations.similar).toEqual([]);
    });

    it('refuses self, duplicates, both kinds at once, unknown products and pairs an approved rule blocks', async () => {
      const [a, b] = [await product(), await product()];
      expect((await put(a, [{ productId: a }])).status).toBe(422);
      expect((await put(a, [{ productId: b }, { productId: b }])).status).toBe(422);
      expect((await put(a, [{ productId: b }], [{ productId: b }])).status).toBe(422);
      expect((await put(a, [{ productId: generateUuidV7() }])).status).toBe(422);
      expect((await put(a, [], [{ productId: b }])).status).toBe(200);
      expect((await put(b, [{ productId: a }])).status).toBe(422);
      const [x, y] = [await ingredient('Rel X'), await ingredient('Rel Y')];
      const created = await ok(send('post', '/compatibility-rules', { scope: 'SAME_ROUTINE', effect: 'BLOCK', reasonEn: 'Synthetic', left: { type: 'INGREDIENT', id: x }, right: { type: 'INGREDIENT', id: y } }), 201);
      await ok(send('post', `/compatibility-rules/${created.id}/approve`, { expectedVersion: 1 }, approver.token));
      const [p, q] = [await product(), await product()];
      await save(p, { ingredientsDeclaration: 'PARTIAL', ingredients: [{ ingredientId: x }] });
      await save(q, { ingredientsDeclaration: 'PARTIAL', ingredients: [{ ingredientId: y }] });
      expect((await put(p, [], [{ productId: q }])).status).toBe(422);
    });

    it('does not lose a pair added from the other side, and keeps the approval', async () => {
      const [a, b] = [await approved(), await approved()];
      const openedB = (await get(b)).review.version;
      expect((await put(a, [{ productId: b }])).status).toBe(200);
      expect((await send('put', `/products/${b}/relations`, { expectedVersion: openedB, similar: [], complementary: [] })).status).toBe(409);
      expect([await statusOf(a), await statusOf(b)]).toEqual(['APPROVED', 'APPROVED']);
    });
  });

  // ---------------------------------------------------------------------------
  describe('templates, copying and bulk changes', () => {
    const preview = (productIds: string[], source: object) => ok(send('post', '/bulk/preview', { productIds, source }));
    const apply = (items: object[], source: object, over: object = {}) =>
      ok(send('post', '/bulk/apply', { items, source, confirm: true, confirmedCount: items.length, ...over }));

    it('a template fills only empty fields by default, never approves, and later edits do not reach products', async () => {
      const template = await ok(send('post', '/templates', { name: `Template ${run}`, fields: { careClass: 'FACE_SKINCARE', routineStepId: step.CLEANSER, instructionsEn: 'From template', skinTypeIds: [type.OILY] } }), 201);
      const id = await product();
      await save(id, { instructionsEn: 'Own text' });
      const source = { type: 'TEMPLATE', templateId: template.id };
      const seen = await preview([id], source);
      expect(seen.items[0].changes.map((c: { field: string }) => c.field)).toEqual(['careClass', 'routineStepId', 'skinTypeIds']);
      expect((await get(id)).review.version).toBe(1);
      const { summary } = await apply([{ productId: id, expectedVersion: 1 }], source);
      expect(summary).toEqual({ selected: 1, updated: 1, unchanged: 0, failed: 0 });
      const after = await get(id);
      expect(after).toMatchObject({ intelligence: { instructionsEn: 'Own text', careClass: 'FACE_SKINCARE' }, review: { status: 'DRAFT' } });
      expect(after.eligibility.routine.eligible).toBe(false);
      await ok(send('patch', `/templates/${template.id}`, { expectedVersion: 1, fields: { careClass: 'BODY_CARE' } }));
      expect((await get(id)).intelligence.careClass).toBe('FACE_SKINCARE');
      expect((await send('patch', `/templates/${template.id}`, { expectedVersion: 1, name: 'Late' })).status).toBe(409);
      await apply([{ productId: id, expectedVersion: 2 }], { type: 'TEMPLATE', templateId: template.id, mode: 'OVERWRITE' }, { confirmOverwrite: true });
      expect((await get(id)).intelligence.careClass).toBe('BODY_CARE');
    });

    it('copies ingredients and warnings from another product only when asked, and never its approval', async () => {
      const [from, to, facts] = [await approved(), await product(), await product()];
      await apply([{ productId: to, expectedVersion: 0 }], { type: 'PRODUCT', productId: from });
      expect((await get(to)).intelligence).toMatchObject({ careClass: 'FACE_SKINCARE', ingredients: [], sensitiveSkin: 'UNKNOWN', routineEnabled: false });
      await apply([{ productId: facts, expectedVersion: 0 }], { type: 'PRODUCT', productId: from, includeProductFacts: true });
      expect(await get(facts)).toMatchObject({ intelligence: { ingredientsDeclaration: 'COMPLETE' }, completeness: { routine: { percent: 100 } }, review: { status: 'DRAFT', approvedVersion: null } });
    });

    it('ADD, REMOVE and CLEAR change only what they say, and report products that fail without stopping the rest', async () => {
      const [a, stale, broken, same] = [await product(), await product(), await product(), await product()];
      await save(a, { skinTypeIds: [type.OILY], ingredientsDeclaration: 'PARTIAL', ingredients: [{ ingredientId: ingA, isKey: true }] });
      await save(stale, { adminPriority: 1 });
      await save(same, { skinTypeIds: [type.OILY, type.DRY], ingredientsDeclaration: 'PARTIAL', ingredients: [{ ingredientId: ingA }, { ingredientId: ingB }] });
      const source = { type: 'OPERATIONS', operations: [{ op: 'ADD', field: 'skinTypeIds', value: [type.DRY] }, { op: 'ADD', field: 'ingredients', value: [{ ingredientId: ingA }, { ingredientId: ingB }] }] };
      const { results, summary } = await apply(
        [{ productId: a, expectedVersion: 1 }, { productId: stale, expectedVersion: 0 }, { productId: broken, expectedVersion: 0 }, { productId: same, expectedVersion: 1 }, { productId: generateUuidV7(), expectedVersion: 0 }],
        source,
      );
      expect(summary).toEqual({ selected: 5, updated: 1, unchanged: 1, failed: 3 });
      expect(results.map((r: { error: { code: string } | null }) => r.error?.code ?? null)).toEqual([null, 'CONFLICT', 'VALIDATION_ERROR', null, 'NOT_FOUND']);
      const state = (await get(a)).intelligence;
      expect([...state.skinTypeIds].sort()).toEqual([type.OILY, type.DRY].sort());
      expect(state.ingredients).toEqual([{ ingredientId: ingA, isKey: true }, { ingredientId: ingB, isKey: false }]);
      expect((await get(broken)).review.version).toBe(0);
      await apply([{ productId: a, expectedVersion: 2 }], { type: 'OPERATIONS', operations: [{ op: 'REMOVE', field: 'skinTypeIds', value: [type.OILY] }] }, { confirmOverwrite: true });
      expect((await get(a)).intelligence.skinTypeIds).toEqual([type.DRY]);
    });

    it('announces in the preview and then really withdraws approvals; the outcome is audited', async () => {
      const id = await approved();
      const source = { type: 'OPERATIONS', operations: [{ op: 'SET', field: 'usageFrequency', value: 'AS_NEEDED' }] };
      const seen = await preview([id], source);
      expect(seen.summary).toMatchObject({ willChange: 1, approvalsWithdrawn: 1 });
      expect(await statusOf(id)).toBe('APPROVED');
      await apply([{ productId: id, expectedVersion: seen.items[0].expectedVersion }], source);
      expect(await statusOf(id)).toBe('DRAFT');
      expect(await prisma.adminAuditLog.count({ where: { action: 'INTELLIGENCE_BULK_UPDATED', entityId: id, adminId: editor.id } })).toBe(1);
    });
  });

  // ---------------------------------------------------------------------------
  describe('eligibility and list filters', () => {
    it('the stored filters agree with the live eligibility service for every product', async () => {
      const [good, off, inactive, optedOut] = [await approved(), await approved(), await approved(), await product()];
      await save(off, { routineEnabled: false });
      await prisma.product.update({ where: { id: inactive }, data: { status: 'ARCHIVED' } });
      await save(optedOut, { recommendationEnabled: false });
      const all = (await prisma.product.findMany({ where: { deletedAt: null }, select: { id: true } })).map((p) => p.id);
      const summaries: Array<Record<string, never>> = [];
      for (let i = 0; i < all.length; i += 100) summaries.push(...(await ok(send('get', `/summaries?ids=${all.slice(i, i + 100).join(',')}`))).items);
      expect(summaries).toHaveLength(all.length);

      const listed = async (query: string) => {
        const ids: string[] = [];
        for (let page = 1; ; page++) {
          const { items, pagination } = await ok(send('get', `/api/admin/products?limit=100&page=${page}&${query}`));
          ids.push(...items.map((i: { id: string }) => i.id));
          if (page >= pagination.totalPages) return ids.sort();
        }
      };
      type Summary = { productId: string; reviewStatus: string; careClass: string; version: number; missingFields: string[]; routineEligibility: { eligible: boolean }; recommendationEligibility: { eligible: boolean } };
      const where = (test: (s: Summary) => boolean) => (summaries as unknown as Summary[]).filter(test).map((s) => s.productId).sort();
      const checks: Array<[string, (s: Summary) => boolean]> = [
        ['routineEligibility=ELIGIBLE', (s) => s.routineEligibility.eligible],
        ['routineEligibility=NOT_ELIGIBLE', (s) => !s.routineEligibility.eligible],
        ['recommendationEligibility=ELIGIBLE', (s) => s.recommendationEligibility.eligible],
        ['recommendationEligibility=NOT_ELIGIBLE', (s) => !s.recommendationEligibility.eligible],
        ['reviewStatus=DRAFT', (s) => s.reviewStatus === 'DRAFT'],
        ['reviewStatus=APPROVED', (s) => s.reviewStatus === 'APPROVED'],
        ['careClass=UNCLASSIFIED', (s) => s.careClass === 'UNCLASSIFIED'],
        ['completeness=NOT_STARTED', (s) => s.version === 0],
        ['completeness=COMPLETE', (s) => s.version > 0 && s.missingFields.length === 0],
        ['completeness=INCOMPLETE', (s) => s.version > 0 && s.missingFields.length > 0],
        ['missingField=INGREDIENTS', (s) => s.missingFields.includes('INGREDIENTS')],
        ['missingField=SKIN_TYPES', (s) => s.missingFields.includes('SKIN_TYPES')],
        ['missingField=CONCERNS_OR_GOALS', (s) => s.missingFields.includes('CONCERNS_OR_GOALS')],
      ];
      for (const [query, test] of checks) expect(await listed(query), query).toEqual(where(test));
      expect(where((s) => s.routineEligibility.eligible)).toContain(good);
    });

    it('reports unknown products, inactive steps and switched-off skin types', async () => {
      const service = new ProductIntelligenceService(new ProductIntelligenceRepository(prisma), { log: async () => undefined } as unknown as AuditService);
      const missing = generateUuidV7();
      const custom = await ok(send('post', '/routine-steps', { code: `STEP_${run}`, nameAr: 'خطوة', nameEn: 'Synthetic step', sortOrder: 35 }), 201);
      const id = await approved({ routineStepId: custom.id });
      await ok(edit(`/routine-steps/${custom.id}`, { isActive: false }));
      expect(await service.evaluateRoutineEligibility([missing, id])).toMatchObject([
        { productId: missing, eligible: false, reasons: ['PRODUCT_NOT_FOUND'] },
        { productId: id, eligible: false, reasons: ['STEP_INACTIVE'] },
      ]);
      expect((await edit(`/routine-steps/${step.CLEANSER}`, { isActive: false })).status).toBe(422);

      const kind = await ok(send('post', '/taxonomies/skin-types', { code: `TYPE_${run}`, nameEn: 'Synthetic type' }), 201);
      const only = await approved({ skinTypeIds: [kind.id] });
      await ok(edit(`/taxonomies/skin-types/${kind.id}`, { isActive: false }));
      const data = await get(only);
      expect(data.review.status).toBe('PENDING_REVIEW');
      expect(data.completeness.routine.missing).toEqual(['SKIN_TYPES']);
      expect((await prisma.productIntelligence.findUniqueOrThrow({ where: { productId: only } })).missingFields).toBe(',SKIN_TYPES,');
    });

    it('recommendations: only approved products that were not switched off, analyses change nothing, and nothing internal leaks', async () => {
      const shopper = await user('CUSTOMER');
      const only = await ok(send('post', '/taxonomies/beauty-goals', { code: `GOAL_${run}`, nameEn: 'Synthetic goal' }), 201);
      await ok(send('post', '/api/skin-profile', { skinTypeId: type.NORMAL, concernIds: [], beautyGoalIds: [only.id], ageRange: 'AGE_25_35', productPreference: 'NATURAL' }, shopper.token), 201);
      const tagged = { skinTypeIds: [type.NORMAL], beautyGoalIds: [only.id] };
      const [plain, out, unchecked] = [await approved(tagged), await approved(tagged), await product()];
      await save(unchecked, full(tagged));
      const recommended = () => ok(send('get', '/api/recommendations?limit=50', undefined, shopper.token));
      const ids = (data: { items: Array<{ product: { id: string } }> }) => data.items.map((i) => i.product.id).filter((id) => [plain, out, unchecked].includes(id)).sort();
      // The older form never asked about allergies, so nothing can be suggested yet.
      expect((await recommended()).items).toEqual([]);
      const { version } = await ok(send('get', '/api/skin-profile/details', undefined, shopper.token));
      await ok(send('put', '/api/skin-profile/answers', {
        questionnaireVersion: 1, expectedProfileVersion: version, noticeVersion: NOTICE_VERSION, answers: { ageRange: 'AGE_25_35', skinType: type.NORMAL, sensitivity: 'LOW', concerns: ['NONE'], allergies: { selection: ['NONE'] } },
      }, shopper.token));
      expect(ids(await recommended()), 'the new answers need a decision about suggestions').toEqual([]);
      await ok(send('put', '/api/skin-profile/privacy', { granted: true, noticeVersion: NOTICE_VERSION }, shopper.token));
      expect(ids(await recommended())).toEqual([plain, out].sort());
      await save(out, { recommendationEnabled: false });
      const before = await recommended();
      expect(ids(before)).toEqual([plain]);
      const analysis = await ok(send('post', '/api/skin-analysis', { imageUrl: 'https://cdn.qa.test/a.jpg' }, shopper.token), 201);
      expect(analysis.result).toMatchObject({ skinType: { code: 'NORMAL' }, concerns: [] });
      expect(await recommended()).toEqual(before);
      expect(JSON.stringify(before)).not.toMatch(/intelligence|review|missing|adminPriority/i);
      const publicDetail = await request(app).get(`/api/catalog/products/${(await prisma.product.findUniqueOrThrow({ where: { id: out } })).slug}`);
      expect(publicDetail.status).toBe(200);
      expect(JSON.stringify(publicDetail.body)).not.toMatch(/intelligence|reviewStatus|missingFields|adminPriority/i);
      expect((await send('get', `/products/${out}`, undefined, customer.token)).status).toBe(403);
    });
  });

  // ---------------------------------------------------------------------------
  describe('ERP ownership', () => {
    it('repeated ERP syncs update ERP data and leave approved intelligence untouched; intelligence edits never touch the product row', async () => {
      const externalId = `erp-${run}`;
      const remote = { id: externalId, sku: `ERP-${run}`, barcode: null, nameAr: 'منتج', nameEn: 'Synthetic ERP product', descriptionAr: null, descriptionEn: null, brand: null, categoryId: null, imageUrl: null,
        price: 100, currency: 'SAR', pricesIncludeVat: true, vatRate: 15, available: 10, branches: [], active: true, updatedAt: '2026-12-01T10:00:00.000Z' };
      const pages = (items: Array<{ id: string }>) => ({ items, invalid: [], seenIds: new Set(items.map((i) => i.id)), firstServerTime: new Date().toISOString(), total: items.length });
      const source = {
        store: async () => ({ id: 's', name: 'Synthetic', currency: 'SAR', pricesIncludeVat: true }),
        branches: async () => ({ items: [], invalid: [], seenIds: new Set() }),
        categories: async () => pages([]),
        products: async () => pages([{ ...remote }]),
        stock: async () => pages([{ id: externalId, sku: remote.sku, price: remote.price, available: remote.available, branches: [], active: remote.active } as { id: string }]),
      } as unknown as InbucoCatalogSource;
      const sync = new ErpSyncService({ prisma, source });
      const others = await prisma.productIntelligence.count();
      await sync.runFull();
      const row = () => prisma.product.findUniqueOrThrow({ where: { erpExternalId: externalId } });
      const { id } = await row();
      await prisma.product.update({ where: { id }, data: { status: 'ACTIVE' } });

      const beforeEdit = await row();
      await save(id, full());
      await act(id, 'submit', {}, editor.token);
      await act(id, 'approve');
      const friend = await product();
      await ok(send('put', `/products/${id}/relations`, { expectedVersion: 3, similar: [{ productId: friend }], complementary: [] }));
      expect(await row()).toEqual(beforeEdit); // every column, including updated_at

      const snapshot = async () => ({
        intelligence: await prisma.productIntelligence.findUnique({ where: { productId: id } }),
        events: await prisma.productIntelligenceEvent.count({ where: { productId: id } }),
        ingredients: await prisma.productIngredient.findMany({ where: { productId: id } }),
        types: await prisma.productSkinType.findMany({ where: { productId: id }, orderBy: { skinTypeId: 'asc' } }),
        goals: await prisma.productBeautyGoal.findMany({ where: { productId: id } }),
        relations: await prisma.productRelation.findMany({ where: { productId: id } }),
      });
      const approvedData = await snapshot();
      Object.assign(remote, { price: 80, nameEn: 'Renamed by the ERP', available: 3, updatedAt: '2026-12-02T10:00:00.000Z' });
      await sync.runFull();
      await sync.runFull();
      await sync.runReconciliation();
      expect(await row()).toMatchObject({ name: 'Renamed by the ERP' });
      expect(Number((await row()).regularPrice)).toBe(80);
      expect(await snapshot()).toEqual(approvedData);

      Object.assign(remote, { active: false, updatedAt: '2026-12-03T10:00:00.000Z' });
      await sync.runFull();
      expect((await get(id)).eligibility.routine.reasons).toEqual(['PRODUCT_INACTIVE']);
      Object.assign(remote, { active: true, updatedAt: '2026-12-04T10:00:00.000Z' });
      await sync.runFull();
      expect(await snapshot()).toEqual(approvedData);
      expect((await get(id)).eligibility.routine.eligible).toBe(true);
      expect(await prisma.productIntelligence.count()).toBe(others + 1);

      // Adding a barcode says nothing about the product; replacing one means it may be a different product.
      Object.assign(remote, { barcode: '6280000000017', updatedAt: '2026-12-05T10:00:00.000Z' });
      await sync.runFull();
      expect(await snapshot()).toEqual(approvedData);
      Object.assign(remote, { barcode: '6280000000024', updatedAt: '2026-12-06T10:00:00.000Z' });
      await sync.runFull();
      const { review } = await get(id);
      expect(review).toMatchObject({ status: 'PENDING_REVIEW', approvalCurrent: false });
      expect(review.note).toContain('barcode');
      expect(await prisma.productIntelligenceEvent.findFirst({ where: { productId: id }, orderBy: { createdAt: 'desc' } })).toMatchObject({ type: 'INVALIDATED', actorId: null });
      expect((await get(id)).eligibility.routine).toMatchObject({ eligible: false });
      expect((await prisma.productIngredient.count({ where: { productId: id } }))).toBe(approvedData.ingredients.length);
      const events = await prisma.productIntelligenceEvent.count({ where: { productId: id } });
      await sync.runFull(); // the same data again changes nothing
      expect((await get(id)).review.version).toBe(review.version);
      expect(await prisma.productIntelligenceEvent.count({ where: { productId: id } })).toBe(events);
    });
  });

  it('uses synthetic ingredients only', () => {
    expect([ingA, ingB, ingC].every(Boolean)).toBe(true);
  });
});
