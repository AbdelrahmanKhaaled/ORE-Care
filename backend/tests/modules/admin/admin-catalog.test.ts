import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, type Mock } from 'vitest';

import { generateUuidV7 } from '@/common/utils/uuid.js';

import { bearer, buildFullApp, createPrismaStub, grantAllAdminPermissions, makeUser, registerUsers, type PrismaStub } from './admin.test-helpers.js';

// -----------------------------------------------------------------------------
// Fixtures
// -----------------------------------------------------------------------------

interface BrandFixture {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  bannerUrl: string | null;
  tagline: string | null;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  _count: { products: number };
}

interface CategoryFixture {
  id: string;
  parentId: string | null;
  parent?: { id: string; name: string } | null;
  name: string;
  slug: string;
  description: string | null;
  imageUrl: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  _count: { productCategories: number; children: number };
}

const NOW = new Date('2026-09-28T12:00:00Z');

function brandFixture(overrides: Partial<BrandFixture> = {}): BrandFixture {
  return {
    id: generateUuidV7(),
    name: 'Glow Lab',
    slug: 'glow-lab',
    logoUrl: null,
    bannerUrl: null,
    tagline: null,
    description: null,
    sortOrder: 0,
    isActive: true,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    _count: { products: 0 },
    ...overrides,
  };
}

function categoryFixture(overrides: Partial<CategoryFixture> = {}): CategoryFixture {
  return {
    id: generateUuidV7(),
    parentId: null,
    name: 'Serums',
    slug: 'serums',
    description: null,
    imageUrl: null,
    sortOrder: 0,
    isActive: true,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    _count: { productCategories: 0, children: 0 },
    ...overrides,
  };
}

function variantRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: generateUuidV7(),
    sku: 'SKU-1',
    sizeValue: '30.00',
    sizeUnit: 'ML',
    price: '350.00',
    compareAtPrice: null,
    isActive: true,
    inventory: { quantityOnHand: 7 },
    ...overrides,
  };
}

function productDetailRecord(brand: BrandFixture, overrides: Record<string, unknown> = {}) {
  return {
    id: generateUuidV7(),
    name: 'Hydra Boost Serum',
    slug: 'hydra-boost-serum',
    status: 'DRAFT',
    isFeatured: false,
    ratingAvg: '4.50',
    ratingCount: 2,
    publishedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    brand: { id: brand.id, name: brand.name },
    shortDescription: null,
    description: null,
    howToUse: null,
    ingredients: null,
    keyIngredient: 'Hyaluronic acid',
    images: [{ id: generateUuidV7(), url: 'https://cdn.example.com/a.jpg', altText: null, sortOrder: 0, isPrimary: true }],
    variants: [variantRecord()],
    categories: [],
    skinTypes: [],
    skinConcerns: [],
    beautyGoals: [],
    ...overrides,
  };
}

/** Serves `findUnique` by id / slug / name from a fixture list. */
function serveFindUnique<T extends { id: string; slug?: string; name?: string }>(fn: Mock | undefined, rows: T[]) {
  fn!.mockImplementation(async ({ where }: { where: { id?: string; slug?: string; name?: string } }) => {
    const row = rows.find(
      (r) =>
        (where.id !== undefined && r.id === where.id) ||
        (where.slug !== undefined && r.slug === where.slug) ||
        (where.name !== undefined && r.name === where.name),
    );
    return row ? structuredClone(row) : null;
  });
}

const validProductBody = (brandId: string) => ({
  brandId,
  name: 'Hydra Boost Serum',
  keyIngredient: 'Hyaluronic acid',
  variants: [{ sku: 'HBS-30', sizeValue: 30, sizeUnit: 'ML', price: 350, compareAtPrice: 420 }],
});

// -----------------------------------------------------------------------------

describe('Admin Module – catalog management', () => {
  let app: Express;
  let db: PrismaStub;
  let admin: ReturnType<typeof makeUser>;
  let brand: BrandFixture;
  let brands: BrandFixture[];
  let categories: CategoryFixture[];

  const post = (path: string, body: unknown) => request(app).post(`/api/admin${path}`).set(bearer(admin.token)).send(body as object);
  const patch = (path: string, body: unknown) =>
    request(app).patch(`/api/admin${path}`).set(bearer(admin.token)).send(body as object);
  const get = (path: string) => request(app).get(`/api/admin${path}`).set(bearer(admin.token));
  const del = (path: string) => request(app).delete(`/api/admin${path}`).set(bearer(admin.token));
  const auditWrites = () =>
    db.adminAuditLog!.create!.mock.calls.map(([args]) => (args as { data: Record<string, unknown> }).data);

  beforeEach(() => {
    db = createPrismaStub();
    admin = makeUser('ADMIN');
    registerUsers(db, [admin.user]);
    grantAllAdminPermissions(db);

    brand = brandFixture();
    brands = [brand];
    categories = [];
    serveFindUnique(db.brand!.findUnique, brands);
    serveFindUnique(db.category!.findUnique, categories);

    db.productVariant!.findMany!.mockResolvedValue([]);
    db.category!.findMany!.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) =>
      categories.filter((c) => where.id.in.includes(c.id) && !c.deletedAt).map((c) => ({ id: c.id })),
    );

    app = buildFullApp(db);
  });

  // ===========================================================================
  // PRODUCTS
  // ===========================================================================
  describe('Products', () => {
    let created: ReturnType<typeof productDetailRecord> | null;

    beforeEach(() => {
      created = null;
      db.product!.create!.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
        created = productDetailRecord(brand, { ...data, images: [], variants: [] });
        return { id: data.id };
      });
      db.product!.findUnique!.mockImplementation(async ({ where }: { where: { id?: string; slug?: string } }) =>
        where.id !== undefined && created?.id === where.id ? created : null,
      );
    });

    it('lists products with computed price, stock and primary image', async () => {
      db.product!.findMany!.mockResolvedValue([
        productDetailRecord(brand, {
          variants: [
            variantRecord({ price: '350.00', inventory: { quantityOnHand: 4 } }),
            variantRecord({ price: '199.99', inventory: { quantityOnHand: 6 } }),
            variantRecord({ price: '10.00', isActive: false, inventory: { quantityOnHand: 100 } }),
          ],
        }),
      ]);
      db.product!.count!.mockResolvedValue(1);

      const res = await get('/products?status=DRAFT&search=serum');

      expect(res.status).toBe(200);
      expect(res.body.data.items[0]).toMatchObject({
        name: 'Hydra Boost Serum',
        brand: { id: brand.id, name: 'Glow Lab' },
        primaryImage: 'https://cdn.example.com/a.jpg',
        variantCount: 3,
        skus: ['SKU-1', 'SKU-1', 'SKU-1'],
        categories: [],
        minPrice: 199.99,
        maxPrice: 350,
        totalStock: 10,
        ratingAvg: 4.5,
      });
      expect(res.body.data.pagination).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
      expect(db.product!.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ deletedAt: null, status: 'DRAFT', OR: expect.any(Array) }),
        }),
      );
      const where = db.product!.findMany!.mock.calls[0]![0].where;
      expect(where.OR).toContainEqual({ variants: { some: { sku: { contains: 'serum' } } } });
    });

    it('can include soft-deleted products', async () => {
      db.product!.findMany!.mockResolvedValue([]);
      db.product!.count!.mockResolvedValue(0);

      await get('/products?includeDeleted=true');

      const where = db.product!.findMany!.mock.calls[0]![0].where;
      expect(where).not.toHaveProperty('deletedAt');
    });

    it('creates a draft product with variants, images and relations', async () => {
      const category = categoryFixture();
      categories.push(category);

      const res = await post('/products', {
        ...validProductBody(brand.id),
        categoryIds: [category.id],
        images: [
          { url: 'https://cdn.example.com/1.jpg' },
          { url: 'https://cdn.example.com/2.jpg', altText: 'Back' },
        ],
      });

      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ slug: 'hydra-boost-serum', status: 'DRAFT', publishedAt: null });

      const productData = db.product!.create!.mock.calls[0]![0].data;
      expect(productData).toMatchObject({ brandId: brand.id, slug: 'hydra-boost-serum', status: 'DRAFT', publishedAt: null });

      expect(db.productCategory!.createMany).toHaveBeenCalledWith({
        data: [{ productId: productData.id, categoryId: category.id }],
      });
      expect(db.productVariant!.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({ id: expect.any(String), productId: productData.id, sku: 'HBS-30', price: 350 }),
        ],
      });
      expect(db.productImage!.createMany!.mock.calls[0]![0].data).toEqual([
        expect.objectContaining({ url: 'https://cdn.example.com/1.jpg', isPrimary: true, sortOrder: 0 }),
        expect.objectContaining({ url: 'https://cdn.example.com/2.jpg', isPrimary: false, sortOrder: 1, altText: 'Back' }),
      ]);
      expect(db.$transaction).toHaveBeenCalledTimes(1);
      expect(auditWrites()).toEqual([
        expect.objectContaining({
          admin: { connect: { id: admin.user.id } },
          action: 'PRODUCT_CREATED',
          module: 'PRODUCTS',
          entityId: productData.id,
        }),
      ]);
    });

    it('sets publishedAt when created as ACTIVE', async () => {
      const res = await post('/products', { ...validProductBody(brand.id), status: 'ACTIVE' });

      expect(res.status).toBe(201);
      expect(db.product!.create!.mock.calls[0]![0].data.publishedAt).toBeInstanceOf(Date);
    });

    it('rejects an unknown or deleted brand (400)', async () => {
      brand.deletedAt = new Date();
      const res = await post('/products', validProductBody(brand.id));

      expect(res.status).toBe(400);
      expect(db.product!.create).not.toHaveBeenCalled();
    });

    it('rejects unknown category ids (400)', async () => {
      const missing = generateUuidV7();
      const res = await post('/products', { ...validProductBody(brand.id), categoryIds: [missing] });

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual({ missing: [missing] });
    });

    it('rejects a taken slug (409)', async () => {
      db.product!.findUnique!.mockImplementation(async ({ where }: { where: { slug?: string } }) =>
        where.slug === 'hydra-boost-serum' ? { id: generateUuidV7() } : null,
      );
      const res = await post('/products', validProductBody(brand.id));
      expect(res.status).toBe(409);
    });

    it('rejects a SKU already used by another product (409)', async () => {
      db.productVariant!.findMany!.mockResolvedValue([{ id: generateUuidV7(), sku: 'HBS-30', productId: generateUuidV7() }]);
      const res = await post('/products', validProductBody(brand.id));

      expect(res.status).toBe(409);
      expect(res.body.error.details).toEqual({ skus: ['HBS-30'] });
    });

    it('maps a unique-constraint race to 409', async () => {
      db.product!.create!.mockRejectedValue(Object.assign(new Error('dup'), { code: 'P2002' }));
      const res = await post('/products', validProductBody(brand.id));
      expect(res.status).toBe(409);
    });

    it('requires a slug when the name has no latin characters (400)', async () => {
      const res = await post('/products', { ...validProductBody(brand.id), name: 'سيروم مرطب' });
      expect(res.status).toBe(400);
    });

    it.each([
      ['no variants', { variants: [] }],
      ['compare-at not above price', { variants: [{ sku: 'A-1', price: 100, compareAtPrice: 90 }] }],
      ['duplicate SKUs', { variants: [{ sku: 'A-1', price: 100 }, { sku: 'a-1', price: 120 }] }],
      ['price with 3 decimals', { variants: [{ sku: 'A-1', price: 10.123 }] }],
      ['two primary images', { images: [{ url: 'https://x.io/1.jpg', isPrimary: true }, { url: 'https://x.io/2.jpg', isPrimary: true }] }],
      ['non-http image url', { images: [{ url: 'ftp://x.io/1.jpg' }] }],
      ['invalid status', { status: 'PUBLISHED' }],
    ])('validates product data: %s (422)', async (_label, override) => {
      const res = await post('/products', { ...validProductBody(brand.id), ...override });
      expect(res.status).toBe(422);
    });

    describe('update', () => {
      let existing: ReturnType<typeof productDetailRecord>;
      let keptVariant: ReturnType<typeof variantRecord>;

      beforeEach(() => {
        keptVariant = variantRecord({ sku: 'HBS-30' });
        existing = productDetailRecord(brand, { variants: [keptVariant, variantRecord({ sku: 'HBS-50' })] });
        created = existing;
      });

      it('changes status, upserts variants and replaces images', async () => {
        const res = await patch(`/products/${existing.id}`, {
          status: 'ACTIVE',
          variants: [
            { id: keptVariant.id, sku: 'HBS-30', price: 360 },
            { sku: 'HBS-100', price: 600 },
          ],
          images: [{ url: 'https://cdn.example.com/new.jpg' }],
        });

        expect(res.status).toBe(200);
        expect(db.product!.update!.mock.calls[0]![0]).toMatchObject({
          where: { id: existing.id },
          data: { status: 'ACTIVE', publishedAt: expect.any(Date) },
        });
        expect(db.productVariant!.update).toHaveBeenCalledWith(
          expect.objectContaining({ where: { id: keptVariant.id }, data: { sku: 'HBS-30', price: 360 } }),
        );
        const newVariant = db.productVariant!.createMany!.mock.calls[0]![0].data[0];
        expect(newVariant).toMatchObject({ sku: 'HBS-100', productId: existing.id });
        expect(db.productVariant!.updateMany).toHaveBeenCalledWith({
          where: { productId: existing.id, id: { notIn: [keptVariant.id, newVariant.id] } },
          data: { isActive: false },
        });
        expect(db.productImage!.deleteMany).toHaveBeenCalledWith({ where: { productId: existing.id } });
        expect(db.productVariant!.delete).not.toHaveBeenCalled();
      });

      it('keeps the original publishedAt on later activations', async () => {
        existing.publishedAt = new Date('2026-01-01T00:00:00Z') as never;
        await patch(`/products/${existing.id}`, { status: 'ACTIVE' });

        expect(db.product!.update!.mock.calls[0]![0].data).not.toHaveProperty('publishedAt');
      });

      it('rejects variants that belong to another product (400)', async () => {
        const res = await patch(`/products/${existing.id}`, {
          variants: [{ id: generateUuidV7(), sku: 'X-1', price: 10 }],
        });
        expect(res.status).toBe(400);
      });

      it('returns 404 for a deleted product', async () => {
        existing.deletedAt = new Date() as never;
        const res = await patch(`/products/${existing.id}`, { isFeatured: true });
        expect(res.status).toBe(404);
      });

      it('rejects an empty update (422)', async () => {
        const res = await patch(`/products/${existing.id}`, {});
        expect(res.status).toBe(422);
      });

      it('gets product details', async () => {
        const res = await get(`/products/${existing.id}`);

        expect(res.status).toBe(200);
        expect(res.body.data.variants).toHaveLength(2);
        expect(res.body.data.variants[0]).toMatchObject({ sku: 'HBS-30', price: 350, sizeValue: 30, quantityOnHand: 7 });
      });

      it('soft-deletes (archives) a product', async () => {
        const res = await del(`/products/${existing.id}`);

        expect(res.status).toBe(200);
        expect(db.product!.update).toHaveBeenCalledWith({
          where: { id: existing.id },
          data: { deletedAt: expect.any(Date), status: 'ARCHIVED', isFeatured: false },
          select: { id: true },
        });
        expect(db.product!.delete).not.toHaveBeenCalled();
        expect(auditWrites()).toEqual([
          expect.objectContaining({ action: 'PRODUCT_DELETED', module: 'PRODUCTS', entityId: existing.id }),
        ]);
      });
    });

    it('returns 404 for an unknown product', async () => {
      expect((await get(`/products/${generateUuidV7()}`)).status).toBe(404);
      expect((await del(`/products/${generateUuidV7()}`)).status).toBe(404);
    });
  });

  // ===========================================================================
  // CATEGORIES
  // ===========================================================================
  describe('Categories', () => {
    beforeEach(() => {
      db.category!.create!.mockImplementation(async ({ data }: { data: Partial<CategoryFixture> }) => categoryFixture(data));
      db.category!.update!.mockImplementation(async ({ where, data }: { where: { id: string }; data: Partial<CategoryFixture> }) => ({
        ...categories.find((c) => c.id === where.id)!,
        ...data,
      }));
    });

    it('lists categories with product and child counts', async () => {
      const parent = { id: generateUuidV7(), name: 'Skincare' };
      db.category!.findMany!.mockResolvedValue([
        categoryFixture({ parentId: parent.id, parent, _count: { productCategories: 4, children: 1 } }),
        categoryFixture({ slug: 'skincare' }),
      ]);
      db.category!.count!.mockResolvedValue(2);

      const res = await get('/categories?isActive=true');

      expect(res.status).toBe(200);
      expect(res.body.data.items[0]).toMatchObject({ name: 'Serums', productCount: 4, childCount: 1, parent });
      expect(res.body.data.items[1].parent).toBeNull();
      expect(res.body.data.items[0]).not.toHaveProperty('deletedAt');
    });

    it('creates a category with a generated slug', async () => {
      const res = await post('/categories', { name: 'Face Masks', sortOrder: 2 });

      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ name: 'Face Masks', slug: 'face-masks', sortOrder: 2, isActive: true });
      expect(auditWrites()).toEqual([
        expect.objectContaining({
          admin: { connect: { id: admin.user.id } },
          action: 'CATEGORY_CREATED',
          module: 'CATEGORIES',
          entityId: res.body.data.id,
          newValue: { name: 'Face Masks', slug: 'face-masks', isActive: true },
        }),
      ]);
    });

    it('rejects an unknown parent (400) and a taken slug (409)', async () => {
      categories.push(categoryFixture({ slug: 'face-masks' }));

      expect((await post('/categories', { name: 'Other', parentId: generateUuidV7() })).status).toBe(400);
      expect((await post('/categories', { name: 'Face Masks' })).status).toBe(409);
      expect(auditWrites()).toHaveLength(0);
    });

    it('prevents hierarchy cycles (400)', async () => {
      const parent = categoryFixture({ slug: 'skin-care' });
      const child = categoryFixture({ slug: 'serums', parentId: parent.id });
      categories.push(parent, child);

      const res = await patch(`/categories/${parent.id}`, { parentId: child.id });

      expect(res.status).toBe(400);
      expect(db.category!.update).not.toHaveBeenCalled();
    });

    it('updates a category', async () => {
      const category = categoryFixture();
      categories.push(category);

      const res = await patch(`/categories/${category.id}`, { isActive: false, description: 'Concentrated care' });

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ isActive: false, description: 'Concentrated care' });
      expect(auditWrites()).toEqual([
        expect.objectContaining({
          action: 'CATEGORY_UPDATED',
          entityId: category.id,
          oldValue: expect.objectContaining({ isActive: true }),
          newValue: expect.objectContaining({ isActive: false }),
        }),
      ]);
    });

    it('soft-deletes a leaf category and refuses one with children (409)', async () => {
      const leaf = categoryFixture();
      const withChildren = categoryFixture({ slug: 'skin-care', _count: { productCategories: 0, children: 2 } });
      categories.push(leaf, withChildren);

      expect((await del(`/categories/${withChildren.id}`)).status).toBe(409);

      const res = await del(`/categories/${leaf.id}`);
      expect(res.status).toBe(200);
      expect(db.category!.update).toHaveBeenCalledWith({
        where: { id: leaf.id },
        data: { deletedAt: expect.any(Date), isActive: false },
        select: { id: true },
      });
      expect(auditWrites()).toEqual([expect.objectContaining({ action: 'CATEGORY_DELETED', entityId: leaf.id })]);
    });

    it('returns 404 for unknown or deleted categories', async () => {
      const deleted = categoryFixture({ deletedAt: NOW });
      categories.push(deleted);

      expect((await get(`/categories/${deleted.id}`)).status).toBe(404);
      expect((await get(`/categories/${generateUuidV7()}`)).status).toBe(404);
    });
  });

  // ===========================================================================
  // BRANDS
  // ===========================================================================
  describe('Brands', () => {
    beforeEach(() => {
      db.brand!.create!.mockImplementation(async ({ data }: { data: Partial<BrandFixture> }) => brandFixture(data));
      db.brand!.update!.mockImplementation(async ({ where, data }: { where: { id: string }; data: Partial<BrandFixture> }) => ({
        ...brands.find((b) => b.id === where.id)!,
        ...data,
      }));
    });

    it('lists brands', async () => {
      db.brand!.findMany!.mockResolvedValue([brandFixture({ _count: { products: 3 } })]);
      db.brand!.count!.mockResolvedValue(1);

      const res = await get('/brands?search=glow');

      expect(res.status).toBe(200);
      expect(res.body.data.items[0]).toMatchObject({ name: 'Glow Lab', productCount: 3 });
    });

    it('creates a brand', async () => {
      const res = await post('/brands', { name: 'Pure Derm', logoUrl: 'https://cdn.example.com/logo.png' });

      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ name: 'Pure Derm', slug: 'pure-derm', logoUrl: 'https://cdn.example.com/logo.png' });
    });

    it('rejects a duplicate name or slug (409)', async () => {
      expect((await post('/brands', { name: 'Glow Lab' })).status).toBe(409);
      expect((await post('/brands', { name: 'Glow Lab 2', slug: 'glow-lab' })).status).toBe(409);
    });

    it('updates a brand', async () => {
      const res = await patch(`/brands/${brand.id}`, { tagline: 'Science of glow', isActive: false });

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ tagline: 'Science of glow', isActive: false });
    });

    it('refuses to delete a brand with products (409) and soft-deletes an empty one', async () => {
      const empty = brandFixture({ name: 'Empty', slug: 'empty' });
      brands.push(empty);
      brand._count.products = 2;

      expect((await del(`/brands/${brand.id}`)).status).toBe(409);

      const res = await del(`/brands/${empty.id}`);
      expect(res.status).toBe(200);
      expect(db.brand!.update).toHaveBeenCalledWith({
        where: { id: empty.id },
        data: { deletedAt: expect.any(Date), isActive: false },
        select: { id: true },
      });
    });

    it('returns 404 for an unknown brand', async () => {
      expect((await patch(`/brands/${generateUuidV7()}`, { tagline: 'x' })).status).toBe(404);
    });
  });
});
