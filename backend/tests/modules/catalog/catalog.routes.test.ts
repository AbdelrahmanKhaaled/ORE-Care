import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';

interface SortableRow {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
  isActive: boolean;
  deletedAt: Date | null;
  [field: string]: unknown;
}

interface CategoryRow extends SortableRow {
  parentId?: string | null;
}

interface ProductRow {
  id: string;
  brandId: string | null;
  slug: string;
  name: string;
  status: string;
  deletedAt: Date | null;
  createdAt: Date | string;
  purchaseCount: number;
  regularPrice: number | string;
  inventory?: { erpAvailable: number; reservedQuantity: number; lowStockThreshold: number } | null;
  nameAr?: string | null;
  nameEn?: string | null;
  sku?: string | null;
  barcode?: string | null;
  shortDescription?: string | null;
  description?: string | null;
  keyIngredient?: string | null;
  [field: string]: unknown;
}

interface ProductCategoryRow {
  productId: string;
  categoryId: string;
}

interface ImageRow {
  productId: string;
  isPrimary: boolean;
  sortOrder: number;
  [field: string]: unknown;
}

type SearchField =
  | 'name'
  | 'nameAr'
  | 'nameEn'
  | 'sku'
  | 'barcode'
  | 'shortDescription'
  | 'description'
  | 'keyIngredient';
type SearchClause = Partial<Record<SearchField, { contains: string }>>;

interface ProductWhere {
  status?: string;
  deletedAt?: null;
  brand?: { slug?: string };
  categories?: { some?: { category?: { OR?: Array<{ slug?: string; parent?: { slug?: string } }> } } };
  OR?: SearchClause[];
}

function createInMemoryCatalogPrisma() {
  const brands: SortableRow[] = [];
  const categories: CategoryRow[] = [];
  const products: ProductRow[] = [];
  const productCategories: ProductCategoryRow[] = [];
  const productImages: ImageRow[] = [];
  const productTargets: Record<string, Record<string, unknown[]>> = {};

  const mockPrisma = {
    $queryRaw: vi.fn().mockResolvedValue([{ 1: 1 }]),
    brand: {
      findMany: vi.fn(async ({ where }) => {
        return brands
          .filter((b) => {
            if (where?.isActive !== undefined && b.isActive !== where.isActive) return false;
            if (where?.deletedAt === null && b.deletedAt !== null) return false;
            return true;
          })
          .map((b) => {
            const productCount = products.filter(
              (p) => p.brandId === b.id && p.status === 'ACTIVE' && p.deletedAt === null,
            ).length;
            return { ...b, _count: { products: productCount } };
          })
          .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
      }),
      findFirst: vi.fn(async ({ where }) => {
        const brand = brands.find((b) => {
          if (where.slug && b.slug !== where.slug) return false;
          if (where.isActive !== undefined && b.isActive !== where.isActive) return false;
          if (where.deletedAt === null && b.deletedAt !== null) return false;
          return true;
        });

        if (!brand) return null;

        const productCount = products.filter(
          (p) => p.brandId === brand.id && p.status === 'ACTIVE' && p.deletedAt === null,
        ).length;

        return { ...brand, _count: { products: productCount } };
      }),
    },
    category: {
      findMany: vi.fn(async ({ where }) => {
        return categories
          .filter((c) => {
            if (where?.isActive !== undefined && c.isActive !== where.isActive) return false;
            if (where?.deletedAt === null && c.deletedAt !== null) return false;
            return true;
          })
          .map((c) => {
            const productCount = productCategories.filter((pc) => {
              if (pc.categoryId !== c.id) return false;
              const prod = products.find((p) => p.id === pc.productId);
              return prod && prod.status === 'ACTIVE' && prod.deletedAt === null;
            }).length;
            return { ...c, _count: { productCategories: productCount } };
          })
          .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
      }),
      findFirst: vi.fn(async ({ where }) => {
        const cat = categories.find((c) => {
          if (where.slug && c.slug !== where.slug) return false;
          if (where.isActive !== undefined && c.isActive !== where.isActive) return false;
          if (where.deletedAt === null && c.deletedAt !== null) return false;
          return true;
        });

        if (!cat) return null;

        const parent = cat.parentId ? categories.find((c) => c.id === cat.parentId) ?? null : null;
        const children = categories
          .filter((c) => c.parentId === cat.id && c.isActive && c.deletedAt === null)
          .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));

        const productCount = productCategories.filter((pc) => {
          if (pc.categoryId !== cat.id) return false;
          const prod = products.find((p) => p.id === pc.productId);
          return prod && prod.status === 'ACTIVE' && prod.deletedAt === null;
        }).length;

        return {
          ...cat,
          parent,
          children,
          _count: { productCategories: productCount },
        };
      }),
    },
    product: {
      count: vi.fn(async ({ where }) => {
        return products.filter((p) => matchesProductWhere(p, where)).length;
      }),
      findMany: vi.fn(async ({ where, skip = 0, take = 20, orderBy }) => {
        const matched = products
          .filter((p) => matchesProductWhere(p, where))
          .map((p) => attachProductRelations(p));

        if (orderBy) {
          matched.sort((a, b) => {
            if (Array.isArray(orderBy)) {
              for (const order of orderBy) {
                if (order.regularPrice) {
                  const diff = Number(a.regularPrice) - Number(b.regularPrice);
                  if (diff !== 0) return order.regularPrice === 'asc' ? diff : -diff;
                }
                if (order.createdAt) {
                  const diff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
                  if (diff !== 0) return order.createdAt === 'asc' ? -diff : diff;
                }
                if (order.purchaseCount) {
                  const diff = b.purchaseCount - a.purchaseCount;
                  if (diff !== 0) return order.purchaseCount === 'asc' ? -diff : diff;
                }
              }
            }
            return 0;
          });
        }

        return matched.slice(skip, skip + take);
      }),
      findFirst: vi.fn(async ({ where }) => {
        const prod = products.find((p) => {
          if (where.slug && p.slug !== where.slug) return false;
          if (where.id && p.id !== where.id) return false;
          if (where.status && p.status !== where.status) return false;
          if (where.deletedAt === null && p.deletedAt !== null) return false;
          return true;
        });

        if (!prod) return null;
        return attachProductRelations(prod);
      }),
    },
    fixtures: {
      brands,
      categories,
      products,
      productCategories,
      productImages,
      productTargets,
    },
  };

  function matchesProductWhere(p: ProductRow, where: ProductWhere): boolean {
    if (where.status && p.status !== where.status) return false;
    if (where.deletedAt === null && p.deletedAt !== null) return false;

    if (where.brand?.slug) {
      const b = brands.find((brand) => brand.id === p.brandId);
      if (!b || b.slug !== where.brand.slug) return false;
    }

    const categoryFilter = where.categories?.some?.category?.OR;
    if (categoryFilter) {
      const catSlug = categoryFilter[0]?.slug;
      const matchingIds = categories
        .filter((c) => {
          if (c.slug === catSlug) return true;
          const parent = categories.find((candidate) => candidate.id === c.parentId);
          return parent?.slug === catSlug;
        })
        .map((c) => c.id);
      const hasCat = productCategories.some((pc) => pc.productId === p.id && matchingIds.includes(pc.categoryId));
      if (!hasCat) return false;
    }

    if (where.OR) {
      const searchMatches = where.OR.some((clause) =>
        (Object.entries(clause) as Array<[SearchField, { contains: string }]>).some(([field, condition]) =>
          String(p[field] ?? '')
            .toLowerCase()
            .includes(condition.contains.toLowerCase()),
        ),
      );
      if (!searchMatches) return false;
    }

    return true;
  }

  function attachProductRelations(p: ProductRow) {
    const brand = p.brandId ? (brands.find((b) => b.id === p.brandId) ?? null) : null;

    const prodCats = productCategories
      .filter((pc) => pc.productId === p.id)
      .map((pc) => {
        const cat = categories.find((c) => c.id === pc.categoryId);
        return {
          category: {
            id: cat?.id ?? pc.categoryId,
            name: cat?.name ?? 'Category',
            nameAr: (cat?.nameAr as string | null | undefined) ?? null,
            nameEn: (cat?.nameEn as string | null | undefined) ?? null,
            slug: cat?.slug ?? 'category',
          },
        };
      });

    const images = productImages
      .filter((img) => img.productId === p.id)
      .sort((a, b) => (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0) || a.sortOrder - b.sortOrder);

    return {
      ...p,
      brand,
      categories: prodCats,
      images,
      ...productTargets[p.id],
    };
  }

  return mockPrisma;
}

describe('Catalog Module Integration Tests', () => {
  let app: Express;
  let mockPrisma: ReturnType<typeof createInMemoryCatalogPrisma>;

  let brandGlowId: string;
  let brandPureId: string;
  let catSkincareId: string;
  let catSerumsId: string;
  let catCreamsId: string;
  let catHiddenId: string;
  let productSerumId: string;
  let productCreamId: string;
  let productArchivedId: string;
  let productNoBrandId: string;

  beforeEach(() => {
    mockPrisma = createInMemoryCatalogPrisma();
    app = createApp({
      config: env,
      appInfo,
      prisma: mockPrisma as unknown as PrismaClient,
    });

    // Seed Brands
    brandGlowId = generateUuidV7();
    brandPureId = generateUuidV7();

    mockPrisma.fixtures.brands.push(
      {
        id: brandGlowId,
        name: 'Glow Recipe',
        slug: 'glow-recipe',
        logoUrl: 'https://cdn.orecare.com/brands/glow-logo.png',
        bannerUrl: 'https://cdn.orecare.com/brands/glow-banner.png',
        tagline: 'Fruit-forward, clinically-effective skincare',
        description: 'Clean skincare with potent fruit extracts',
        sortOrder: 1,
        isActive: true,
        deletedAt: null,
      },
      {
        id: brandPureId,
        name: 'Pure Beauty',
        slug: 'pure-beauty',
        logoUrl: 'https://cdn.orecare.com/brands/pure-logo.png',
        bannerUrl: null,
        tagline: 'Organic simplicity for radiant skin',
        description: 'Natural ingredients formulated for sensitive skin',
        sortOrder: 2,
        isActive: true,
        deletedAt: null,
      },
    );

    // Seed ERP categories (hierarchy)
    catSkincareId = generateUuidV7();
    catSerumsId = generateUuidV7();
    catCreamsId = generateUuidV7();
    catHiddenId = generateUuidV7();

    mockPrisma.fixtures.categories.push(
      {
        id: catSkincareId,
        parentId: null,
        name: 'Skincare',
        nameAr: 'العناية بالبشرة',
        nameEn: 'Skincare',
        slug: 'skincare',
        description: 'All facial and body skincare essentials',
        imageUrl: 'https://cdn.orecare.com/categories/skincare.jpg',
        sortOrder: 1,
        isActive: true,
        deletedAt: null,
      },
      {
        id: catSerumsId,
        parentId: catSkincareId,
        name: 'Serums',
        nameAr: 'سيروم',
        nameEn: 'Serums',
        slug: 'serums',
        description: 'Targeted treatment serums and essences',
        imageUrl: 'https://cdn.orecare.com/categories/serums.jpg',
        sortOrder: 1,
        isActive: true,
        deletedAt: null,
      },
      {
        id: catCreamsId,
        parentId: catSkincareId,
        name: 'Moisturizers & Creams',
        nameAr: 'كريمات',
        nameEn: 'Moisturizers & Creams',
        slug: 'moisturizers-creams',
        description: 'Hydrating day and night creams',
        imageUrl: 'https://cdn.orecare.com/categories/creams.jpg',
        sortOrder: 2,
        isActive: true,
        deletedAt: null,
      },
      {
        id: catHiddenId,
        parentId: catSkincareId,
        name: 'Discontinued',
        nameAr: null,
        nameEn: 'Discontinued',
        slug: 'discontinued',
        description: null,
        imageUrl: null,
        sortOrder: 3,
        isActive: false, // inactive in INBUCO: never navigable
        deletedAt: null,
      },
    );

    // Seed Products
    productSerumId = generateUuidV7();
    productCreamId = generateUuidV7();
    productArchivedId = generateUuidV7();
    productNoBrandId = generateUuidV7();

    mockPrisma.fixtures.products.push(
      {
        id: productSerumId,
        erpExternalId: 'erp-serum',
        brandId: brandGlowId,
        name: 'Watermelon Niacinamide Dew Drops Serum',
        nameEn: 'Watermelon Niacinamide Dew Drops Serum',
        nameAr: 'سيروم قطرات الندى بالبطيخ',
        sku: 'GLOW-DEW-30ML',
        barcode: '6221000000011',
        slug: 'watermelon-niacinamide-dew-drops',
        shortDescription: 'Multi-use highlighting serum that hydrates and visibly reduces hyperpigmentation.',
        description: 'Clinically proven serum with niacinamide and watermelon extract.',
        descriptionAr: 'سيروم مثبت سريريا',
        descriptionEn: 'Clinically proven serum with niacinamide and watermelon extract.',
        howToUse: 'Apply 1-2 pumps as serum step before moisturizer.',
        ingredients: 'Water, Niacinamide, Watermelon Fruit Extract, Glycerin.',
        keyIngredient: 'Niacinamide',
        status: 'ACTIVE',
        isFeatured: true,
        ratingAvg: 4.85,
        ratingCount: 120,
        purchaseCount: 350,
        regularPrice: '34.00',
        salePrice: '29.00',
        compareAtPrice: '40.00',
        currency: 'SAR',
        sizeValue: '30.00',
        sizeUnit: 'ML',
        // 10 on hand in INBUCO, 7 reserved locally -> 3 sellable (low stock, threshold 5)
        inventory: { erpAvailable: 10, reservedQuantity: 7, lowStockThreshold: 5 },
        createdAt: new Date('2026-09-01T10:00:00Z'),
        deletedAt: null,
      },
      {
        id: productCreamId,
        erpExternalId: 'erp-cream',
        brandId: brandPureId,
        name: 'Hydrating Barrier Repair Cream',
        nameEn: 'Hydrating Barrier Repair Cream',
        nameAr: 'كريم ترطيب',
        sku: 'PURE-CREAM-50ML',
        barcode: '6221000000028',
        slug: 'hydrating-barrier-repair-cream',
        shortDescription: 'Deeply nourishing barrier repair cream with ceramides.',
        description: 'Replenishes moisture and calms irritation for dry and sensitive skin.',
        howToUse: 'Smooth generously over cleansed face and neck.',
        ingredients: 'Ceramide NP, Hyaluronic Acid, Squalane, Shea Butter.',
        keyIngredient: 'Ceramides',
        status: 'ACTIVE',
        isFeatured: false,
        ratingAvg: 4.6,
        ratingCount: 45,
        purchaseCount: 95,
        regularPrice: '28.00',
        salePrice: null,
        compareAtPrice: null,
        currency: 'SAR',
        sizeValue: '50.00',
        sizeUnit: 'ML',
        inventory: { erpAvailable: 250, reservedQuantity: 0, lowStockThreshold: 5 },
        createdAt: new Date('2026-09-10T12:00:00Z'),
        deletedAt: null,
      },
      {
        id: productArchivedId,
        erpExternalId: 'erp-archived',
        brandId: brandGlowId,
        name: 'Discontinued Secret Eye Cream',
        sku: 'GLOW-EYE-15ML',
        slug: 'unreleased-secret-eye-cream',
        shortDescription: 'Eye cream deactivated in INBUCO',
        status: 'ARCHIVED', // inactive in INBUCO: NEVER visible in the public catalog!
        isFeatured: false,
        ratingAvg: 0,
        ratingCount: 0,
        purchaseCount: 0,
        regularPrice: '60.00',
        inventory: { erpAvailable: 40, reservedQuantity: 0, lowStockThreshold: 5 },
        createdAt: new Date(),
        deletedAt: null,
      },
      {
        id: productNoBrandId,
        erpExternalId: 'erp-nobrand',
        brandId: null, // INBUCO sent no brand
        name: 'Generic Lip Balm',
        nameEn: 'Generic Lip Balm',
        nameAr: 'مرطب شفاه',
        sku: null,
        barcode: '6221000000042',
        slug: 'generic-lip-balm',
        status: 'ACTIVE',
        isFeatured: false,
        ratingAvg: 0,
        ratingCount: 0,
        purchaseCount: 5,
        regularPrice: '12.50',
        salePrice: null,
        compareAtPrice: null,
        currency: 'SAR',
        sizeValue: null,
        sizeUnit: null,
        inventory: null, // no stock row yet: sold out
        createdAt: new Date('2026-09-05T09:00:00Z'),
        deletedAt: null,
      },
    );

    // Seed ProductCategory links
    mockPrisma.fixtures.productCategories.push(
      { productId: productSerumId, categoryId: catSkincareId },
      { productId: productSerumId, categoryId: catSerumsId },
      { productId: productCreamId, categoryId: catSkincareId },
      { productId: productCreamId, categoryId: catCreamsId },
      { productId: productArchivedId, categoryId: catSerumsId },
    );

    mockPrisma.fixtures.productTargets[productSerumId] = {
      skinTypes: [{ skinType: { id: 'st-1', code: 'oily', name: 'Oily' } }],
      skinConcerns: [{ skinConcern: { id: 'sc-1', code: 'dark_spots', name: 'Dark spots' } }],
      beautyGoals: [{ beautyGoal: { id: 'bg-1', code: 'glow', name: 'Glow' } }],
    };

    // Seed ProductImages
    mockPrisma.fixtures.productImages.push(
      {
        id: generateUuidV7(),
        productId: productSerumId,
        url: 'https://cdn.orecare.com/products/serum-primary.jpg',
        altText: 'Dew Drops Primary bottle',
        isPrimary: true,
        sortOrder: 0,
      },
      {
        id: generateUuidV7(),
        productId: productSerumId,
        url: 'https://cdn.orecare.com/products/serum-texture.jpg',
        altText: 'Dew Drops Gel texture',
        isPrimary: false,
        sortOrder: 1,
      },
      {
        id: generateUuidV7(),
        productId: productCreamId,
        url: 'https://cdn.orecare.com/products/cream-primary.jpg',
        altText: 'Barrier Cream Jar',
        isPrimary: true,
        sortOrder: 0,
      },
    );
  });

  // ===========================================================================
  // 1. CATEGORIES ENDPOINTS
  // ===========================================================================
  describe('GET /api/catalog/categories', () => {
    it('returns the active ERP category hierarchy as a tree without authentication', async () => {
      const res = await request(app).get('/api/catalog/categories');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      // One root; serums and creams are nested, the inactive category is not navigable.
      expect(res.body.data.length).toBe(1);

      const skincare = res.body.data[0];
      expect(skincare).toMatchObject({
        slug: 'skincare',
        name: 'Skincare',
        nameAr: 'العناية بالبشرة',
        nameEn: 'Skincare',
        parentId: null,
        // Only the products visible in the catalog are counted (the archived one is not).
        productCount: 2,
      });
      expect(skincare.children.map((c: { slug: string }) => c.slug)).toEqual(['serums', 'moisturizers-creams']);
      expect(skincare.children[0]).toMatchObject({ parentId: catSkincareId, nameAr: 'سيروم', productCount: 1, children: [] });
    });

    it('returns detailed category by slug including parent and active child subcategories', async () => {
      const res = await request(app).get('/api/catalog/categories/skincare');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('Skincare');
      expect(res.body.data.nameAr).toBe('العناية بالبشرة');
      expect(res.body.data.children.length).toBe(2);
      expect(res.body.data.children[0].slug).toBe('serums');
    });

    it('returns 404 for an inactive ERP category', async () => {
      const res = await request(app).get('/api/catalog/categories/discontinued');
      expect(res.status).toBe(404);
    });

    it('returns 404 when category slug does not exist', async () => {
      const res = await request(app).get('/api/catalog/categories/non-existent-category');

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('NOT_FOUND');
    });

    it('returns 422 for invalid slug parameter format', async () => {
      const res = await request(app).get('/api/catalog/categories/invalid--slug@@');

      expect(res.status).toBe(422);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });
  });

  // ===========================================================================
  // 2. BRANDS ENDPOINTS
  // ===========================================================================
  describe('GET /api/catalog/brands', () => {
    it('returns all active brands with visible product counts without authentication', async () => {
      const res = await request(app).get('/api/catalog/brands');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.length).toBe(2);
      expect(res.body.data[0].slug).toBe('glow-recipe');
      // The archived eye cream is not counted.
      expect(res.body.data[0].productCount).toBe(1);
    });

    it('returns brand details by slug', async () => {
      const res = await request(app).get('/api/catalog/brands/glow-recipe');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('Glow Recipe');
      expect(res.body.data.tagline).toContain('Fruit-forward');
      expect(res.body.data.productCount).toBe(1);
    });

    it('returns 404 when brand slug does not exist', async () => {
      const res = await request(app).get('/api/catalog/brands/non-existent-brand');

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('NOT_FOUND');
    });
  });

  // ===========================================================================
  // 3. PRODUCTS LISTING & FILTERING
  // ===========================================================================
  describe('GET /api/catalog/products', () => {
    it('returns paginated active products and hides inactive (ERP-archived) products', async () => {
      const res = await request(app).get('/api/catalog/products');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items.length).toBe(3);
      expect(res.body.data.pagination).toEqual({
        page: 1,
        limit: 20,
        total: 3,
        totalPages: 1,
      });

      const slugs = res.body.data.items.map((i: { slug: string }) => i.slug);
      expect(slugs).not.toContain('unreleased-secret-eye-cream');
      expect(mockPrisma.product.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ status: 'ACTIVE', deletedAt: null }) }),
      );
    });

    it('lists soft-deleted products nowhere', async () => {
      (mockPrisma.fixtures.products.find((p) => p.id === productCreamId) as { deletedAt: Date | null }).deletedAt = new Date();

      const res = await request(app).get('/api/catalog/products');

      expect(res.body.data.items.map((i: { slug: string }) => i.slug)).not.toContain('hydrating-barrier-repair-cream');
      expect(res.body.data.pagination.total).toBe(2);
    });

    it('returns product-level price, ERP identifiers, Arabic/English names and availability', async () => {
      const res = await request(app).get('/api/catalog/products?search=Dew');

      expect(res.status).toBe(200);
      expect(res.body.data.items).toHaveLength(1);
      const item = res.body.data.items[0];
      expect(item).toMatchObject({
        id: productSerumId,
        name: 'Watermelon Niacinamide Dew Drops Serum',
        nameAr: 'سيروم قطرات الندى بالبطيخ',
        nameEn: 'Watermelon Niacinamide Dew Drops Serum',
        sku: 'GLOW-DEW-30ML',
        barcode: '6221000000011',
        price: 29,
        regularPrice: 34,
        salePrice: 29,
        compareAtPrice: 40,
        onSale: true,
        currency: 'SAR',
        sizeValue: 30,
        sizeUnit: 'ML',
        inStock: true,
        availableQuantity: 3,
        brand: { id: brandGlowId, name: 'Glow Recipe', slug: 'glow-recipe' },
        primaryImage: 'https://cdn.orecare.com/products/serum-primary.jpg',
      });
      expect(item.categories).toContainEqual({
        id: catSerumsId,
        name: 'Serums',
        nameAr: 'سيروم',
        nameEn: 'Serums',
        slug: 'serums',
      });
      expect(item).not.toHaveProperty('variants');
      expect(item).not.toHaveProperty('hasMultipleVariants');
    });

    it('lists brand-less products with brand null, and products without stock as out of stock', async () => {
      const res = await request(app).get('/api/catalog/products?search=lip');

      expect(res.status).toBe(200);
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0]).toMatchObject({
        slug: 'generic-lip-balm',
        brand: null,
        sku: null,
        price: 12.5,
        salePrice: null,
        compareAtPrice: null,
        onSale: false,
        inStock: false,
        availableQuantity: 0,
      });
    });

    it('filters products by category slug', async () => {
      const res = await request(app).get('/api/catalog/products?category=serums');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items.length).toBe(1);
      expect(res.body.data.items[0].slug).toBe('watermelon-niacinamide-dew-drops');
    });

    it('lists the products of child categories under their parent category', async () => {
      const res = await request(app).get('/api/catalog/products?category=skincare');

      expect(res.status).toBe(200);
      expect(res.body.data.items.map((i: { slug: string }) => i.slug).sort()).toEqual([
        'hydrating-barrier-repair-cream',
        'watermelon-niacinamide-dew-drops',
      ]);
    });

    it('filters products by brand slug', async () => {
      const res = await request(app).get('/api/catalog/products?brand=pure-beauty');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items.length).toBe(1);
      expect(res.body.data.items[0].slug).toBe('hydrating-barrier-repair-cream');
    });

    it('searches products by text keyword', async () => {
      const res = await request(app).get('/api/catalog/products?search=niacinamide');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items.length).toBe(1);
      expect(res.body.data.items[0].name).toContain('Niacinamide');
    });

    it.each([
      ['Arabic name', 'مرطب'],
      ['SKU', 'PURE-CREAM'],
      ['barcode', '6221000000011'],
    ])('searches products by %s', async (_label, term) => {
      const res = await request(app).get(`/api/catalog/products?search=${encodeURIComponent(term)}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBeGreaterThanOrEqual(1);
      const where = mockPrisma.product.findMany.mock.calls.at(-1)![0].where as { OR: Array<Record<string, unknown>> };
      expect(where.OR.map((clause) => Object.keys(clause)[0])).toEqual(
        expect.arrayContaining(['name', 'nameAr', 'nameEn', 'sku', 'barcode']),
      );
    });

    it('does not find archived products by search', async () => {
      const res = await request(app).get('/api/catalog/products?search=GLOW-EYE');

      expect(res.status).toBe(200);
      expect(res.body.data.items).toEqual([]);
    });

    it('sorts products by price ascending (regular price)', async () => {
      const res = await request(app).get('/api/catalog/products?sort=price_asc');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items.map((i: { regularPrice: number }) => i.regularPrice)).toEqual([12.5, 28, 34]);
      expect(mockPrisma.product.findMany.mock.calls[0]![0].orderBy).toEqual([{ regularPrice: 'asc' }, { createdAt: 'desc' }]);
    });

    it('sorts products by price descending', async () => {
      const res = await request(app).get('/api/catalog/products?sort=price_desc');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items.map((i: { regularPrice: number }) => i.regularPrice)).toEqual([34, 28, 12.5]);
    });

    it('supports pagination with page and limit parameters', async () => {
      const res = await request(app).get('/api/catalog/products?page=1&limit=1');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items.length).toBe(1);
      expect(res.body.data.pagination.page).toBe(1);
      expect(res.body.data.pagination.limit).toBe(1);
      expect(res.body.data.pagination.total).toBe(3);
      expect(res.body.data.pagination.totalPages).toBe(3);
    });
  });

  // ===========================================================================
  // 4. PRODUCT DETAILS
  // ===========================================================================
  describe('GET /api/catalog/products/:slug', () => {
    it('returns full product details including price, brand, categories and images (no variants)', async () => {
      const res = await request(app).get(
        '/api/catalog/products/watermelon-niacinamide-dew-drops',
      );

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const product = res.body.data;
      expect(product.name).toBe('Watermelon Niacinamide Dew Drops Serum');
      expect(product).toMatchObject({
        nameAr: 'سيروم قطرات الندى بالبطيخ',
        descriptionAr: 'سيروم مثبت سريريا',
        descriptionEn: 'Clinically proven serum with niacinamide and watermelon extract.',
        sku: 'GLOW-DEW-30ML',
        barcode: '6221000000011',
        price: 29,
        regularPrice: 34,
        salePrice: 29,
        compareAtPrice: 40,
        onSale: true,
        currency: 'SAR',
        sizeValue: 30,
        sizeUnit: 'ML',
      });
      expect(product.brand).toMatchObject({ name: 'Glow Recipe', logoUrl: 'https://cdn.orecare.com/brands/glow-logo.png' });
      expect(product.categories.length).toBe(2);
      expect(product.images.length).toBe(2);
      expect(product.images[0].isPrimary).toBe(true);

      expect(product.variants).toBeUndefined();
      expect(product.defaultVariant).toBeUndefined();
      // Security check: no sensitive internal fields leaked
      expect(product.passwordHash).toBeUndefined();
      expect(product.costPrice).toBeUndefined();
      expect(product.inventory).toBeUndefined();
      expect(product.erpPrice).toBeUndefined();
      expect(product.erpExternalId).toBeUndefined();
    });

    it('reports sellable stock (ERP availability minus reservations) and the skin profile the product targets', async () => {
      const res = await request(app).get(
        '/api/catalog/products/watermelon-niacinamide-dew-drops',
      );

      expect(res.status).toBe(200);
      const product = res.body.data;
      expect(product).toMatchObject({ inStock: true, stockStatus: 'LOW_STOCK', availableQuantity: 3 });
      expect(product.skinTypes).toEqual([{ id: 'st-1', code: 'oily', name: 'Oily' }]);
      expect(product.skinConcerns).toEqual([{ id: 'sc-1', code: 'dark_spots', name: 'Dark spots' }]);
      expect(product.beautyGoals).toEqual([{ id: 'bg-1', code: 'glow', name: 'Glow' }]);
    });

    it('is out of stock when reservations consume all ERP stock', async () => {
      const serum = mockPrisma.fixtures.products.find((p) => p.id === productSerumId)!;
      serum.inventory = { erpAvailable: 4, reservedQuantity: 9, lowStockThreshold: 5 };

      const res = await request(app).get('/api/catalog/products/watermelon-niacinamide-dew-drops');

      expect(res.body.data).toMatchObject({ inStock: false, stockStatus: 'OUT_OF_STOCK', availableQuantity: 0 });
    });

    it('caps the orderable quantity at the cart line limit and defaults missing targets to empty lists', async () => {
      const res = await request(app).get('/api/catalog/products/hydrating-barrier-repair-cream');

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ stockStatus: 'IN_STOCK', inStock: true, availableQuantity: 99 });
      expect(res.body.data.skinTypes).toEqual([]);
      expect(res.body.data.skinConcerns).toEqual([]);
      expect(res.body.data.beautyGoals).toEqual([]);
    });

    it('returns a brand-less product with brand null', async () => {
      const res = await request(app).get('/api/catalog/products/generic-lip-balm');

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ brand: null, sku: null, inStock: false, stockStatus: 'OUT_OF_STOCK' });
    });

    it('returns 404 when product slug does not exist', async () => {
      const res = await request(app).get('/api/catalog/products/non-existent-product');

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('NOT_FOUND');
    });

    it('returns 404 for inactive (ERP-archived) products to keep them hidden from the public catalog', async () => {
      const res = await request(app).get(
        '/api/catalog/products/unreleased-secret-eye-cream',
      );

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('NOT_FOUND');
    });
  });
});
