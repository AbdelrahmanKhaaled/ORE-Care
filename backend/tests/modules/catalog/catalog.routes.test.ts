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
  brandId: string;
  slug: string;
  name: string;
  status: string;
  deletedAt: Date | null;
  createdAt: Date | string;
  purchaseCount: number;
  shortDescription?: string | null;
  description?: string | null;
  keyIngredient?: string | null;
  [field: string]: unknown;
}

interface ProductCategoryRow {
  productId: string;
  categoryId: string;
}

interface VariantRow {
  productId: string;
  isActive: boolean;
  price: number | string;
  [field: string]: unknown;
}

interface ImageRow {
  productId: string;
  isPrimary: boolean;
  sortOrder: number;
  [field: string]: unknown;
}

type SearchClause = Partial<
  Record<'name' | 'shortDescription' | 'description' | 'keyIngredient', { contains: string }>
>;

interface ProductWhere {
  status?: string;
  deletedAt?: null;
  brand?: { slug?: string };
  categories?: { some?: { category?: { slug?: string } } };
  OR?: SearchClause[];
}

function createInMemoryCatalogPrisma() {
  const brands: SortableRow[] = [];
  const categories: CategoryRow[] = [];
  const products: ProductRow[] = [];
  const productCategories: ProductCategoryRow[] = [];
  const productVariants: VariantRow[] = [];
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
      productVariants,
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

    if (where.categories?.some?.category?.slug) {
      const catSlug = where.categories.some.category.slug;
      const targetCat = categories.find((c) => c.slug === catSlug);
      if (!targetCat) return false;
      const hasCat = productCategories.some(
        (pc) => pc.productId === p.id && pc.categoryId === targetCat.id,
      );
      if (!hasCat) return false;
    }

    if (where.OR) {
      const searchMatches = where.OR.some((clause) => {
        if (clause.name?.contains && p.name.toLowerCase().includes(clause.name.contains.toLowerCase()))
          return true;
        if (
          clause.shortDescription?.contains &&
          p.shortDescription?.toLowerCase().includes(clause.shortDescription.contains.toLowerCase())
        )
          return true;
        if (
          clause.description?.contains &&
          p.description?.toLowerCase().includes(clause.description.contains.toLowerCase())
        )
          return true;
        if (
          clause.keyIngredient?.contains &&
          p.keyIngredient?.toLowerCase().includes(clause.keyIngredient.contains.toLowerCase())
        )
          return true;
        return false;
      });
      if (!searchMatches) return false;
    }

    return true;
  }

  function attachProductRelations(p: ProductRow) {
    const brand = brands.find((b) => b.id === p.brandId) ?? {
      id: p.brandId,
      name: 'Unknown Brand',
      slug: 'unknown',
      logoUrl: null,
    };

    const prodCats = productCategories
      .filter((pc) => pc.productId === p.id)
      .map((pc) => {
        const cat = categories.find((c) => c.id === pc.categoryId);
        return {
          category: {
            id: cat?.id ?? pc.categoryId,
            name: cat?.name ?? 'Category',
            slug: cat?.slug ?? 'category',
          },
        };
      });

    const variants = productVariants
      .filter((v) => v.productId === p.id && v.isActive)
      .sort((a, b) => Number(a.price) - Number(b.price));

    const images = productImages
      .filter((img) => img.productId === p.id)
      .sort((a, b) => (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0) || a.sortOrder - b.sortOrder);

    return {
      ...p,
      brand,
      categories: prodCats,
      variants,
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
  let productSerumId: string;
  let productCreamId: string;
  let productDraftId: string;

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

    // Seed Categories
    catSkincareId = generateUuidV7();
    catSerumsId = generateUuidV7();
    catCreamsId = generateUuidV7();

    mockPrisma.fixtures.categories.push(
      {
        id: catSkincareId,
        parentId: null,
        name: 'Skincare',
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
        slug: 'moisturizers-creams',
        description: 'Hydrating day and night creams',
        imageUrl: 'https://cdn.orecare.com/categories/creams.jpg',
        sortOrder: 2,
        isActive: true,
        deletedAt: null,
      },
    );

    // Seed Products
    productSerumId = generateUuidV7();
    productCreamId = generateUuidV7();
    productDraftId = generateUuidV7();

    mockPrisma.fixtures.products.push(
      {
        id: productSerumId,
        brandId: brandGlowId,
        name: 'Watermelon Niacinamide Dew Drops Serum',
        slug: 'watermelon-niacinamide-dew-drops',
        shortDescription: 'Multi-use highlighting serum that hydrates and visibly reduces hyperpigmentation.',
        description: 'Clinically proven serum with niacinamide and watermelon extract.',
        howToUse: 'Apply 1-2 pumps as serum step before moisturizer.',
        ingredients: 'Water, Niacinamide, Watermelon Fruit Extract, Glycerin.',
        keyIngredient: 'Niacinamide',
        status: 'ACTIVE',
        isFeatured: true,
        ratingAvg: 4.85,
        ratingCount: 120,
        purchaseCount: 350,
        createdAt: new Date('2026-09-01T10:00:00Z'),
        deletedAt: null,
      },
      {
        id: productCreamId,
        brandId: brandPureId,
        name: 'Hydrating Barrier Repair Cream',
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
        createdAt: new Date('2026-09-10T12:00:00Z'),
        deletedAt: null,
      },
      {
        id: productDraftId,
        brandId: brandGlowId,
        name: 'Unreleased Secret Eye Cream',
        slug: 'unreleased-secret-eye-cream',
        shortDescription: 'Upcoming eye cream draft',
        status: 'DRAFT', // Should NEVER be visible in public catalog!
        isFeatured: false,
        ratingAvg: 0,
        ratingCount: 0,
        purchaseCount: 0,
        createdAt: new Date(),
        deletedAt: null,
      },
    );

    // Seed ProductCategory links
    mockPrisma.fixtures.productCategories.push(
      { productId: productSerumId, categoryId: catSkincareId },
      { productId: productSerumId, categoryId: catSerumsId },
      { productId: productCreamId, categoryId: catSkincareId },
      { productId: productCreamId, categoryId: catCreamsId },
    );

    // Seed ProductVariants
    mockPrisma.fixtures.productVariants.push(
      // Serum variants (30ml, 50ml)
      {
        id: generateUuidV7(),
        productId: productSerumId,
        sku: 'GLOW-DEW-30ML',
        sizeValue: 30,
        sizeUnit: 'ML',
        price: 34.0,
        compareAtPrice: 40.0,
        isActive: true,
        inventory: { quantityOnHand: 3, lowStockThreshold: 5 },
      },
      {
        id: generateUuidV7(),
        productId: productSerumId,
        sku: 'GLOW-DEW-50ML',
        sizeValue: 50,
        sizeUnit: 'ML',
        price: 49.0,
        compareAtPrice: null,
        isActive: true,
        inventory: { quantityOnHand: 0, lowStockThreshold: 5 },
      },
      // Cream variant (50ml)
      {
        id: generateUuidV7(),
        productId: productCreamId,
        sku: 'PURE-CREAM-50ML',
        sizeValue: 50,
        sizeUnit: 'ML',
        price: 28.0,
        compareAtPrice: 32.0,
        isActive: true,
        inventory: { quantityOnHand: 250, lowStockThreshold: 5 },
      },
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
    it('returns all active categories with product counts without authentication', async () => {
      const res = await request(app).get('/api/catalog/categories');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBe(3);

      const skincareCat = res.body.data.find((c: { slug: string }) => c.slug === 'skincare');
      expect(skincareCat).toBeDefined();
      expect(skincareCat.name).toBe('Skincare');
      expect(skincareCat.productCount).toBe(2);
    });

    it('returns detailed category by slug including parent and child subcategories', async () => {
      const res = await request(app).get('/api/catalog/categories/skincare');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('Skincare');
      expect(res.body.data.children.length).toBe(2);
      expect(res.body.data.children[0].slug).toBe('serums');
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
    it('returns all active brands with product counts without authentication', async () => {
      const res = await request(app).get('/api/catalog/brands');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.length).toBe(2);
      expect(res.body.data[0].slug).toBe('glow-recipe');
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
    it('returns paginated active products and excludes draft/inactive products', async () => {
      const res = await request(app).get('/api/catalog/products');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items.length).toBe(2);
      expect(res.body.data.pagination).toEqual({
        page: 1,
        limit: 20,
        total: 2,
        totalPages: 1,
      });

      // Verify draft product is excluded
      const slugs = res.body.data.items.map((i: { slug: string }) => i.slug);
      expect(slugs).not.toContain('unreleased-secret-eye-cream');
    });

    it('filters products by category slug', async () => {
      const res = await request(app).get('/api/catalog/products?category=serums');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items.length).toBe(1);
      expect(res.body.data.items[0].slug).toBe('watermelon-niacinamide-dew-drops');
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

    it('sorts products by price ascending', async () => {
      const res = await request(app).get('/api/catalog/products?sort=price_asc');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items.length).toBe(2);
      // Cream is 28.00, Serum is 34.00
      expect(res.body.data.items[0].price).toBe(28);
      expect(res.body.data.items[1].price).toBe(34);
    });

    it('sorts products by price descending', async () => {
      const res = await request(app).get('/api/catalog/products?sort=price_desc');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items[0].price).toBe(34);
      expect(res.body.data.items[1].price).toBe(28);
    });

    it('supports pagination with page and limit parameters', async () => {
      const res = await request(app).get('/api/catalog/products?page=1&limit=1');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items.length).toBe(1);
      expect(res.body.data.pagination.page).toBe(1);
      expect(res.body.data.pagination.limit).toBe(1);
      expect(res.body.data.pagination.total).toBe(2);
      expect(res.body.data.pagination.totalPages).toBe(2);
    });
  });

  // ===========================================================================
  // 4. PRODUCT DETAILS & VARIANTS
  // ===========================================================================
  describe('GET /api/catalog/products/:slug', () => {
    it('returns full product details including variants, brand, and images', async () => {
      const res = await request(app).get(
        '/api/catalog/products/watermelon-niacinamide-dew-drops',
      );

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const product = res.body.data;
      expect(product.name).toBe('Watermelon Niacinamide Dew Drops Serum');
      expect(product.brand.name).toBe('Glow Recipe');
      expect(product.categories.length).toBe(2);
      expect(product.images.length).toBe(2);
      expect(product.images[0].isPrimary).toBe(true);

      // Variants check
      expect(product.variants.length).toBe(2);
      expect(product.variants[0].sku).toBe('GLOW-DEW-30ML');
      expect(product.variants[0].price).toBe(34);
      expect(product.variants[0].compareAtPrice).toBe(40);
      expect(product.variants[1].sku).toBe('GLOW-DEW-50ML');
      expect(product.variants[1].price).toBe(49);

      // Security check: no sensitive or draft internal flags leaked
      expect(product.passwordHash).toBeUndefined();
      expect(product.costPrice).toBeUndefined();
      expect(product.variants[0].inventory).toBeUndefined();
    });

    it('reports per-variant stock and the skin profile the product targets', async () => {
      const res = await request(app).get(
        '/api/catalog/products/watermelon-niacinamide-dew-drops',
      );

      expect(res.status).toBe(200);
      const product = res.body.data;
      expect(product.variants[0]).toMatchObject({ stockStatus: 'LOW_STOCK', availableQuantity: 3 });
      expect(product.variants[1]).toMatchObject({ stockStatus: 'OUT_OF_STOCK', availableQuantity: 0 });
      expect(product.skinTypes).toEqual([{ id: 'st-1', code: 'oily', name: 'Oily' }]);
      expect(product.skinConcerns).toEqual([{ id: 'sc-1', code: 'dark_spots', name: 'Dark spots' }]);
      expect(product.beautyGoals).toEqual([{ id: 'bg-1', code: 'glow', name: 'Glow' }]);
    });

    it('caps the orderable quantity at the cart line limit and defaults missing targets to empty lists', async () => {
      const res = await request(app).get('/api/catalog/products/hydrating-barrier-repair-cream');

      expect(res.status).toBe(200);
      expect(res.body.data.variants[0]).toMatchObject({ stockStatus: 'IN_STOCK', availableQuantity: 99 });
      expect(res.body.data.skinTypes).toEqual([]);
      expect(res.body.data.skinConcerns).toEqual([]);
      expect(res.body.data.beautyGoals).toEqual([]);
    });

    it('returns 404 when product slug does not exist', async () => {
      const res = await request(app).get('/api/catalog/products/non-existent-product');

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('NOT_FOUND');
    });

    it('returns 404 for draft products to keep them hidden from public catalog', async () => {
      const res = await request(app).get(
        '/api/catalog/products/unreleased-secret-eye-cream',
      );

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('NOT_FOUND');
    });
  });
});
