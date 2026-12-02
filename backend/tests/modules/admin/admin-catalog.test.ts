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
  erpExternalId: string | null;
  erpCode: string | null;
  erpUpdatedAt: Date | null;
  parentId: string | null;
  parent?: { id: string; name: string } | null;
  name: string;
  nameAr: string | null;
  nameEn: string | null;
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
    erpExternalId: 'cat-erp-1',
    erpCode: 'C1',
    erpUpdatedAt: NOW,
    parentId: null,
    name: 'Serums',
    nameAr: 'سيروم',
    nameEn: 'Serums',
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

function productSummaryRecord(brand: BrandFixture | null, overrides: Record<string, unknown> = {}) {
  return {
    id: generateUuidV7(),
    erpExternalId: 'erp-prod-1',
    name: 'Hydra Boost Serum',
    nameAr: 'سيروم هيدرا',
    nameEn: 'Hydra Boost Serum',
    slug: 'hydra-boost-serum',
    sku: 'HBS-30',
    barcode: '6221234567890',
    status: 'ACTIVE',
    isFeatured: false,
    regularPrice: '350.00',
    salePrice: null,
    compareAtPrice: null,
    currency: 'SAR',
    erpUpdatedAt: NOW,
    erpSyncedAt: NOW,
    ratingAvg: '4.50',
    ratingCount: 2,
    publishedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    brand: brand ? { id: brand.id, name: brand.name } : null,
    images: [{ url: 'https://cdn.example.com/a.jpg' }],
    inventory: { erpAvailable: 12, reservedQuantity: 2, lowStockThreshold: 5 },
    categories: [],
    ...overrides,
  };
}

function productDetailRecord(brand: BrandFixture | null, overrides: Record<string, unknown> = {}) {
  return {
    ...productSummaryRecord(brand),
    shortDescription: null,
    description: 'Serum',
    descriptionAr: 'سيروم',
    descriptionEn: 'Serum',
    erpPrice: '350.00',
    pricesIncludeVat: true,
    vatRate: '15.00',
    sizeValue: '30.00',
    sizeUnit: 'ML',
    howToUse: null,
    ingredients: null,
    keyIngredient: 'Hyaluronic acid',
    images: [{ id: generateUuidV7(), url: 'https://cdn.example.com/a.jpg', altText: null, sortOrder: 0, isPrimary: true }],
    categories: [],
    tags: [],
    skinTypes: [],
    skinConcerns: [],
    beautyGoals: [],
    branchStock: [{ branchId: generateUuidV7(), erpAvailable: 12, branch: { name: 'Riyadh' } }],
    ...overrides,
  };
}

/** Serves `findUnique` by id from a fixture list. */
function serveFindUnique<T extends { id: string }>(fn: Mock | undefined, rows: T[]) {
  fn!.mockImplementation(async ({ where }: { where: { id?: string } }) => {
    const row = rows.find((r) => where.id !== undefined && r.id === where.id);
    return row ? structuredClone(row) : null;
  });
}

// -----------------------------------------------------------------------------

describe('Admin Module – ERP catalog (read-only) and local enrichment', () => {
  let app: Express;
  let db: PrismaStub;
  let admin: ReturnType<typeof makeUser>;
  let brand: BrandFixture;
  let brands: BrandFixture[];
  let categories: CategoryFixture[];

  const patch = (path: string, body: unknown) =>
    request(app).patch(`/api/admin${path}`).set(bearer(admin.token)).send(body as object);
  const get = (path: string) => request(app).get(`/api/admin${path}`).set(bearer(admin.token));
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

    app = buildFullApp(db);
  });

  // ===========================================================================
  // PRODUCTS
  // ===========================================================================
  describe('Products', () => {
    let existing: ReturnType<typeof productDetailRecord>;

    beforeEach(() => {
      existing = productDetailRecord(brand);
      db.product!.findUnique!.mockImplementation(async ({ where }: { where: { id?: string } }) =>
        where.id === existing.id ? structuredClone(existing) : null,
      );
    });

    it('lists ERP products with price fields, availability and ERP identifiers', async () => {
      db.product!.findMany!.mockResolvedValue([
        productSummaryRecord(brand, {
          categories: [{ category: { id: 'c1', name: 'Serums' } }],
          salePrice: '300.00',
          compareAtPrice: '400.00',
        }),
      ]);
      db.product!.count!.mockResolvedValue(1);

      const res = await get('/products?status=ACTIVE&search=serum');

      expect(res.status).toBe(200);
      expect(res.body.data.items[0]).toMatchObject({
        erpExternalId: 'erp-prod-1',
        name: 'Hydra Boost Serum',
        nameAr: 'سيروم هيدرا',
        nameEn: 'Hydra Boost Serum',
        sku: 'HBS-30',
        barcode: '6221234567890',
        status: 'ACTIVE',
        brand: { id: brand.id, name: 'Glow Lab' },
        primaryImage: 'https://cdn.example.com/a.jpg',
        categories: [{ id: 'c1', name: 'Serums' }],
        price: 300,
        regularPrice: 350,
        salePrice: 300,
        compareAtPrice: 400,
        onSale: true,
        currency: 'SAR',
        availability: { erpAvailable: 12, reservedQuantity: 2, sellable: 10, lowStockThreshold: 5, stockStatus: 'IN_STOCK' },
        erpUpdatedAt: NOW.toISOString(),
        erpSyncedAt: NOW.toISOString(),
        ratingAvg: 4.5,
      });
      expect(res.body.data.items[0]).not.toHaveProperty('variants');
      expect(res.body.data.pagination).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
      const where = db.product!.findMany!.mock.calls[0]![0].where;
      expect(where).toMatchObject({ deletedAt: null, status: 'ACTIVE' });
      expect(where.OR).toContainEqual({ sku: { contains: 'serum' } });
      expect(where.OR).toContainEqual({ barcode: { contains: 'serum' } });
      expect(where.OR).toContainEqual({ nameAr: { contains: 'serum' } });
    });

    it('lists brand-less products and products without a stock row as out of stock', async () => {
      db.product!.findMany!.mockResolvedValue([productSummaryRecord(null, { inventory: null, sku: null })]);
      db.product!.count!.mockResolvedValue(1);

      const res = await get('/products');

      expect(res.status).toBe(200);
      expect(res.body.data.items[0]).toMatchObject({
        brand: null,
        sku: null,
        availability: { erpAvailable: 0, reservedQuantity: 0, sellable: 0, stockStatus: 'OUT_OF_STOCK' },
      });
    });

    it('can include soft-deleted products', async () => {
      db.product!.findMany!.mockResolvedValue([]);
      db.product!.count!.mockResolvedValue(0);

      await get('/products?includeDeleted=true');

      const where = db.product!.findMany!.mock.calls[0]![0].where;
      expect(where).not.toHaveProperty('deletedAt');
    });

    it('gets product details with ERP data, enrichment and branch stock', async () => {
      const res = await get(`/products/${existing.id}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        id: existing.id,
        erpPrice: 350,
        pricesIncludeVat: true,
        vatRate: 15,
        sizeValue: 30,
        sizeUnit: 'ML',
        descriptionAr: 'سيروم',
        keyIngredient: 'Hyaluronic acid',
        tags: [],
        branches: [{ branchId: expect.any(String), name: 'Riyadh', erpAvailable: 12 }],
      });
      expect(res.body.data).not.toHaveProperty('variants');
    });

    it('returns 404 for an unknown product', async () => {
      expect((await get(`/products/${generateUuidV7()}`)).status).toBe(404);
    });

    describe('local enrichment update', () => {
      it('updates only enrichment fields and replaces skin attributes and tags', async () => {
        const skinTypeId = generateUuidV7();
        db.skinType!.findMany!.mockResolvedValue([{ id: skinTypeId }]);
        db.tag!.upsert!.mockImplementation(async ({ create }: { create: { id: string } }) => ({ id: create.id }));

        const res = await patch(`/products/${existing.id}`, {
          howToUse: 'Apply twice daily',
          ingredients: 'Aqua, Glycerin',
          keyIngredient: 'Niacinamide',
          isFeatured: true,
          tags: ['Hydrating', 'Vegan'],
          skinTypeIds: [skinTypeId],
        });

        expect(res.status).toBe(200);
        expect(db.product!.update).toHaveBeenCalledWith({
          where: { id: existing.id },
          data: {
            howToUse: 'Apply twice daily',
            ingredients: 'Aqua, Glycerin',
            keyIngredient: 'Niacinamide',
            isFeatured: true,
          },
          select: { id: true },
        });
        expect(db.productSkinType!.createMany).toHaveBeenCalledWith({ data: [{ productId: existing.id, skinTypeId }] });
        expect(db.tag!.upsert!.mock.calls.map(([args]) => (args as { where: { slug: string } }).where.slug)).toEqual([
          'hydrating',
          'vegan',
        ]);
        expect(db.productTag!.createMany!.mock.calls[0]![0].data).toHaveLength(2);
        expect(auditWrites()).toEqual([
          expect.objectContaining({
            admin: { connect: { id: admin.user.id } },
            action: 'PRODUCT_UPDATED',
            module: 'PRODUCTS',
            entityId: existing.id,
          }),
        ]);
      });

      it.each([
        ['name', { name: 'Renamed' }],
        ['sku', { sku: 'NEW-SKU' }],
        ['barcode', { barcode: '1' }],
        ['price', { regularPrice: 1 }],
        ['brand', { brandId: generateUuidV7() }],
        ['categories', { categoryIds: [generateUuidV7()] }],
        ['images', { images: [{ url: 'https://x.io/1.jpg' }] }],
        ['status', { status: 'ARCHIVED' }],
        ['variants', { variants: [{ sku: 'A', price: 1 }] }],
      ])('rejects ERP-owned field "%s" (422) without writing', async (_field, body) => {
        const res = await patch(`/products/${existing.id}`, { isFeatured: true, ...body });

        expect(res.status).toBe(422);
        expect(db.product!.update).not.toHaveBeenCalled();
        expect(db.productImage!.createMany).not.toHaveBeenCalled();
      });

      it('rejects unknown skin attribute ids (400)', async () => {
        const missing = generateUuidV7();
        db.skinConcern!.findMany!.mockResolvedValue([]);

        const res = await patch(`/products/${existing.id}`, { skinConcernIds: [missing] });

        expect(res.status).toBe(400);
        expect(res.body.error.details).toEqual({ missing: [missing] });
        expect(db.product!.update).not.toHaveBeenCalled();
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
    });
  });

  // ===========================================================================
  // CATEGORIES (read-only)
  // ===========================================================================
  describe('Categories', () => {
    it('lists ERP categories with hierarchy, product and child counts', async () => {
      const parent = { id: generateUuidV7(), name: 'Skincare' };
      db.category!.findMany!.mockResolvedValue([
        categoryFixture({ parentId: parent.id, parent, _count: { productCategories: 4, children: 1 } }),
        categoryFixture({ slug: 'skincare', name: 'Skincare' }),
      ]);
      db.category!.count!.mockResolvedValue(2);

      const res = await get('/categories?isActive=true');

      expect(res.status).toBe(200);
      expect(res.body.data.items[0]).toMatchObject({
        name: 'Serums',
        nameAr: 'سيروم',
        nameEn: 'Serums',
        erpExternalId: 'cat-erp-1',
        productCount: 4,
        childCount: 1,
        parentId: parent.id,
        parent,
      });
      expect(res.body.data.items[1].parent).toBeNull();
      expect(res.body.data.items[0]).not.toHaveProperty('deletedAt');
    });

    it('gets a category and returns 404 for unknown or deleted ones', async () => {
      const category = categoryFixture();
      const deleted = categoryFixture({ deletedAt: NOW });
      categories.push(category, deleted);

      expect((await get(`/categories/${category.id}`)).status).toBe(200);
      expect((await get(`/categories/${deleted.id}`)).status).toBe(404);
      expect((await get(`/categories/${generateUuidV7()}`)).status).toBe(404);
    });

    it('has no write endpoints', async () => {
      const post = await request(app).post('/api/admin/categories').set(bearer(admin.token)).send({ name: 'X' });
      const del = await request(app).delete(`/api/admin/categories/${generateUuidV7()}`).set(bearer(admin.token));

      expect(post.status).toBe(404);
      expect(del.status).toBe(404);
      expect(db.category!.create).not.toHaveBeenCalled();
      expect(db.category!.update).not.toHaveBeenCalled();
    });
  });

  // ===========================================================================
  // BRANDS (read-only)
  // ===========================================================================
  describe('Brands', () => {
    it('lists brands with product counts', async () => {
      db.brand!.findMany!.mockResolvedValue([brandFixture({ _count: { products: 3 } })]);
      db.brand!.count!.mockResolvedValue(1);

      const res = await get('/brands?search=glow');

      expect(res.status).toBe(200);
      expect(res.body.data.items[0]).toMatchObject({ name: 'Glow Lab', productCount: 3 });
    });

    it('gets a brand and returns 404 for an unknown one', async () => {
      expect((await get(`/brands/${brand.id}`)).status).toBe(200);
      expect((await get(`/brands/${generateUuidV7()}`)).status).toBe(404);
    });

    it('has no write endpoints', async () => {
      const post = await request(app).post('/api/admin/brands').set(bearer(admin.token)).send({ name: 'X' });
      const patched = await patch(`/brands/${brand.id}`, { tagline: 'x' });
      const del = await request(app).delete(`/api/admin/brands/${brand.id}`).set(bearer(admin.token));

      expect([post.status, patched.status, del.status]).toEqual([404, 404, 404]);
      expect(db.brand!.create).not.toHaveBeenCalled();
      expect(db.brand!.update).not.toHaveBeenCalled();
    });
  });

  // ===========================================================================
  // BRANCHES (read-only)
  // ===========================================================================
  describe('Branches', () => {
    it('lists ERP branches with numeric coordinates', async () => {
      db.branch!.findMany!.mockResolvedValue([
        {
          id: generateUuidV7(),
          erpExternalId: 'b-1',
          code: 'RYD',
          name: 'Riyadh Main',
          nameAr: 'الرياض',
          nameEn: 'Riyadh Main',
          isDefault: true,
          addressLine: 'King Fahd Rd',
          district: 'Olaya',
          city: 'Riyadh',
          phone: '+966110000000',
          latitude: '24.7135520',
          longitude: '46.6752960',
          isActive: true,
          erpSyncedAt: NOW,
        },
        {
          id: generateUuidV7(),
          erpExternalId: 'b-2',
          code: null,
          name: 'Jeddah',
          nameAr: null,
          nameEn: 'Jeddah',
          isDefault: false,
          addressLine: null,
          district: null,
          city: null,
          phone: null,
          latitude: null,
          longitude: null,
          isActive: false,
          erpSyncedAt: null,
        },
      ]);

      const res = await get('/branches');

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(2);
      expect(res.body.data[0]).toEqual({
        id: expect.any(String),
        erpExternalId: 'b-1',
        code: 'RYD',
        name: 'Riyadh Main',
        nameAr: 'الرياض',
        nameEn: 'Riyadh Main',
        isDefault: true,
        address: 'King Fahd Rd',
        district: 'Olaya',
        city: 'Riyadh',
        phone: '+966110000000',
        latitude: 24.713552,
        longitude: 46.675296,
        isActive: true,
        erpSyncedAt: NOW.toISOString(),
      });
      expect(res.body.data[1]).toMatchObject({ latitude: null, longitude: null, isActive: false, erpSyncedAt: null });
      expect(db.branch!.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { deletedAt: null } }));
    });

    it.each([
      ['ORDERS_VIEW', 200],
      ['INVENTORY_VIEW', 200],
      ['PRODUCTS_VIEW', 403],
    ])('is gated by the orders/inventory read permission (%s -> %i)', async (granted, status) => {
      db.adminPermission!.findFirst!.mockImplementation(
        async ({ where }: { where: { permission: { code: string } } }) =>
          where.permission.code === granted ? { id: 'p' } : null,
      );
      db.branch!.findMany!.mockResolvedValue([]);

      expect((await get('/branches')).status).toBe(status);
    });
  });
});
