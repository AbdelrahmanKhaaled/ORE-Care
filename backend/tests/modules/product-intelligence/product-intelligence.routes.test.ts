import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { generateUuidV7 } from '@/common/utils/uuid.js';
import { PERMISSION_CATALOG, PermissionCode } from '@/modules/permissions/permissions.catalog.js';

import { bearer, buildFullApp, createPrismaStub, makeUser, registerUsers, type PrismaStub } from '../admin/admin.test-helpers.js';

const BASE = '/api/admin/product-intelligence';
const id = generateUuidV7();
const other = generateUuidV7();

const VIEW: Array<[string, string]> = [
  ['get', '/options'], ['get', `/summaries?ids=${id}`], ['get', `/products/${id}`], ['get', `/products/${id}/history`],
  ['get', '/ingredients'], ['get', '/ingredient-groups'], ['get', '/routine-steps'], ['get', '/compatibility-rules'], ['get', '/templates'],
  ['get', '/taxonomies/skin-types'],
];
const EDIT: Array<[string, string]> = [
  ['patch', `/products/${id}`], ['put', `/products/${id}/relations`], ['post', `/products/${id}/submit`], ['post', '/bulk/preview'], ['post', '/bulk/apply'],
  ['post', '/ingredients'], ['patch', `/ingredients/${id}`], ['post', '/ingredient-groups'], ['patch', `/ingredient-groups/${id}`],
  ['post', '/routine-steps'], ['patch', `/routine-steps/${id}`], ['post', '/compatibility-rules'], ['patch', `/compatibility-rules/${id}`],
  ['post', '/templates'], ['patch', `/templates/${id}`], ['post', '/taxonomies/skin-types'], ['patch', `/taxonomies/skin-types/${id}`],
];
const APPROVE: Array<[string, string]> = [
  ['post', `/products/${id}/approve`], ['post', `/products/${id}/request-revision`],
  ['post', `/compatibility-rules/${id}/approve`], ['post', `/compatibility-rules/${id}/withdraw`],
];

describe('product intelligence routes', () => {
  let db: PrismaStub;
  let app: Express;
  let admin: ReturnType<typeof makeUser>;
  let superAdmin: ReturnType<typeof makeUser>;
  let customer: ReturnType<typeof makeUser>;

  const call = (method: string, path: string, token?: string, body: object = {}) => {
    const req = (request(app) as unknown as Record<string, (url: string) => request.Test>)[method]!(path.startsWith('/api') ? path : `${BASE}${path}`);
    if (token) req.set(bearer(token));
    return method === 'get' ? req : req.send(body);
  };
  /** Grants exactly these codes to the ADMIN user. */
  const grant = (...codes: string[]) =>
    db.adminPermission!.findFirst!.mockImplementation(async (args: unknown) => (codes.some((code) => JSON.stringify(args).includes(`"${code}"`)) ? { id: 'x' } : null));

  beforeEach(() => {
    db = createPrismaStub();
    app = buildFullApp(db);
    admin = makeUser('ADMIN');
    superAdmin = makeUser('SUPER_ADMIN');
    customer = makeUser('CUSTOMER');
    registerUsers(db, [admin.user, superAdmin.user, customer.user]);
  });

  describe('permissions', () => {
    it('adds one approval permission to the products module', () => {
      const products = PERMISSION_CATALOG.find((m) => m.code === 'PRODUCTS')!;
      expect(products.permissions.map((p) => p.code)).toEqual(['PRODUCTS_VIEW', 'PRODUCTS_CREATE', 'PRODUCTS_UPDATE', 'PRODUCTS_DELETE', 'PRODUCT_INTELLIGENCE_APPROVE']);
    });

    it.each([...VIEW, ...EDIT, ...APPROVE])('%s %s: 401 without a token, 403 for customers and for admins without permissions', async (method, path) => {
      grant();
      expect((await call(method, path)).status).toBe(401);
      expect((await call(method, path, customer.token)).status).toBe(403);
      expect((await call(method, path, admin.token)).status).toBe(403);
    });

    it.each([...EDIT, ...APPROVE])('%s %s: viewing products is not enough', async (method, path) => {
      grant(PermissionCode.PRODUCTS_VIEW);
      expect((await call(method, path, admin.token)).status).toBe(403);
    });

    it.each(APPROVE)('%s %s: editing products is not enough, approving is (validation is reached)', async (method, path) => {
      grant(PermissionCode.PRODUCTS_VIEW, PermissionCode.PRODUCTS_UPDATE);
      expect((await call(method, path, admin.token)).status).toBe(403);
      grant(PermissionCode.PRODUCT_INTELLIGENCE_APPROVE);
      expect((await call(method, path, admin.token)).status).toBe(422);
      expect((await call(method, path, superAdmin.token)).status).toBe(422);
    });

    it.each(EDIT)('%s %s: the approval permission does not allow editing', async (method, path) => {
      grant(PermissionCode.PRODUCT_INTELLIGENCE_APPROVE);
      expect((await call(method, path, admin.token)).status).toBe(403);
    });
  });

  describe('validation', () => {
    const save = (changes: object, expectedVersion: unknown = 0) => call('patch', `/products/${id}`, superAdmin.token, { expectedVersion, changes });

    it.each(['name', 'sku', 'price', 'regularPrice', 'salePrice', 'status', 'barcode', 'brandId', 'categories', 'erpPrice'])(
      'refuses the ERP field "%s"',
      async (field) => {
        expect((await save({ [field]: 'x' })).status).toBe(422);
      },
    );

    it.each(['reviewStatus', 'approvedVersion', 'version', 'reviewedById', 'routineCompleteness'])('refuses the review field "%s"', async (field) => {
      expect((await save({ [field]: 'APPROVED' })).status).toBe(422);
    });

    it('refuses missing versions, empty changes, unknown enum values, out-of-range numbers and duplicates', async () => {
      expect((await call('patch', `/products/${id}`, superAdmin.token, { changes: { adminPriority: 1 } })).status).toBe(422);
      for (const changes of [{}, { careClass: 'FACE' }, { maxUsesPerWeek: 8 }, { maxUsesPerWeek: 0 }, { adminPriority: 101 }, { adminPriority: -1 },
        { skinTypeIds: [id, id] }, { ingredients: [{ ingredientId: id }, { ingredientId: id }] }, { instructionsEn: 'x'.repeat(5001) }]) {
        expect((await save(changes)).status, JSON.stringify(changes)).toBe(422);
      }
      expect((await call('get', '/products/not-a-uuid', superAdmin.token)).status).toBe(422);
      expect(db.$transaction).not.toHaveBeenCalled();
    });

    it('needs a note to request a revision', async () => {
      expect((await call('post', `/products/${id}/request-revision`, superAdmin.token, { expectedVersion: 1 })).status).toBe(422);
      expect((await call('post', `/products/${id}/request-revision`, superAdmin.token, { expectedVersion: 1, note: '  ' })).status).toBe(422);
    });

    describe('bulk', () => {
      const items = [{ productId: id, expectedVersion: 0 }];
      const operations = [{ op: 'SET', field: 'adminPriority', value: 5 }];
      const apply = (over: object) =>
        call('post', '/bulk/apply', superAdmin.token, { items, source: { type: 'OPERATIONS', operations }, confirm: true, confirmedCount: 1, ...over });

      it.each<[string, object]>([
        ['no confirmation', { confirm: false }],
        ['a wrong confirmed count', { confirmedCount: 2 }],
        ['no products', { items: [], confirmedCount: 0 }],
        ['more than 100 products', { items: Array.from({ length: 101 }, () => ({ productId: generateUuidV7(), expectedVersion: 0 })), confirmedCount: 101 }],
        ['the same product twice', { items: [...items, ...items], confirmedCount: 2 }],
        ['an ERP field', { source: { type: 'OPERATIONS', operations: [{ op: 'SET', field: 'price', value: 5 }] } }],
        ['a review field', { source: { type: 'OPERATIONS', operations: [{ op: 'SET', field: 'reviewStatus', value: 'APPROVED' }] } }],
        ['SET on a list', { source: { type: 'OPERATIONS', operations: [{ op: 'SET', field: 'skinTypeIds', value: [id] }] } }],
        ['ADD on a single value', { source: { type: 'OPERATIONS', operations: [{ op: 'ADD', field: 'careClass', value: 'OTHER' }] } }],
        ['adding nothing', { source: { type: 'OPERATIONS', operations: [{ op: 'ADD', field: 'skinTypeIds', value: [] }] } }],
        ['SET to null instead of CLEAR', { source: { type: 'OPERATIONS', operations: [{ op: 'SET', field: 'instructionsEn', value: null }] } }],
        ['an invalid value', { source: { type: 'OPERATIONS', operations: [{ op: 'SET', field: 'adminPriority', value: 500 }] } }],
        ['the same field twice', { source: { type: 'OPERATIONS', operations: [...operations, ...operations] } }],
        ['CLEAR without the overwrite confirmation', { source: { type: 'OPERATIONS', operations: [{ op: 'CLEAR', field: 'instructionsEn' }] } }],
        ['REPLACE without the overwrite confirmation', { source: { type: 'OPERATIONS', operations: [{ op: 'REPLACE', field: 'skinTypeIds', value: [id] }] } }],
        ['overwriting with a template without the confirmation', { source: { type: 'TEMPLATE', templateId: id, mode: 'OVERWRITE' } }],
      ])('refuses %s', async (_name, over) => {
        expect((await apply(over)).status).toBe(422);
        expect(db.$transaction).not.toHaveBeenCalled();
      });
    });

    it('keeps safety facts and review data out of templates', async () => {
      for (const field of ['ingredients', 'allergens', 'allergenDeclaration', 'sensitiveSkin', 'restrictionStatus', 'warningsEn', 'routineEnabled', 'reviewStatus']) {
        const res = await call('post', '/templates', superAdmin.token, { name: 'Synthetic', fields: { careClass: 'FACE_SKINCARE', [field]: 'x' } });
        expect(res.status, field).toBe(422);
      }
    });

    it('checks the shape of compatibility rules', async () => {
      const left = { type: 'INGREDIENT', id };
      const rule = (over: object) => call('post', '/compatibility-rules', superAdmin.token, { scope: 'SAME_ROUTINE', effect: 'BLOCK', left, right: { type: 'INGREDIENT', id: other }, reasonEn: 'Synthetic', ...over });
      for (const over of [{ right: left }, { right: null }, { skinTypeId: id }, { scope: 'SKIN_TYPE' }, { scope: 'SKIN_TYPE', right: null }, { effect: 'MAYBE' }, { reasonEn: '' }, { status: 'APPROVED' }]) {
        expect((await rule(over)).status, JSON.stringify(over)).toBe(422);
      }
    });

    it('does not let a taxonomy or step code be changed', async () => {
      expect((await call('patch', `/taxonomies/skin-concerns/${id}`, superAdmin.token, { expectedVersion: 1, code: 'NEW' })).status).toBe(422);
      for (const path of [`/ingredients/${id}`, `/ingredient-groups/${id}`, `/routine-steps/${id}`, `/taxonomies/skin-types/${id}`]) {
        const res = await call('patch', path, superAdmin.token, { nameEn: 'New name' });
        expect(res.status).toBe(422);
        expect(JSON.stringify(res.body.errors)).toContain('expectedVersion');
      }
      expect((await call('patch', `/taxonomies/skin-concerns/${id}`, superAdmin.token, { expectedVersion: 1, canonicalId: null })).status).toBe(422);
      expect((await call('patch', `/routine-steps/${id}`, superAdmin.token, { expectedVersion: 1, code: 'NEW' })).status).toBe(422);
      expect((await call('get', '/taxonomies/brands', superAdmin.token)).status).toBe(422);
    });

    it('validates the additional product list filters and leaves the plain list query unchanged', async () => {
      db.product!.findMany!.mockResolvedValue([]);
      db.product!.count!.mockResolvedValue(0);
      expect((await call('get', '/api/admin/products?reviewStatus=NOPE', superAdmin.token)).status).toBe(422);
      expect((await call('get', '/api/admin/products?missingField=PRICE', superAdmin.token)).status).toBe(422);
      expect((await call('get', '/api/admin/products', superAdmin.token)).body.data).toEqual({ items: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } });
      expect(db.product!.findMany!.mock.calls[0]![0].where).toEqual({ deletedAt: null });
      expect((await call('get', '/api/admin/products?reviewStatus=APPROVED&missingField=INGREDIENTS', superAdmin.token)).status).toBe(200);
      expect(db.product!.findMany!.mock.calls[1]![0].where.AND).toHaveLength(2);
    });
  });
});
