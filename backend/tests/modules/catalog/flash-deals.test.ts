import { describe, expect, it, vi } from 'vitest';

import type { PrismaClient } from '@/database/prisma.js';
import { CatalogRepository } from '@/modules/catalog/catalog.repository.js';
import { CatalogService } from '@/modules/catalog/catalog.service.js';
import { flashDealsQuerySchema } from '@/modules/catalog/catalog.validation.js';

/**
 * The filter must be executed by the database (never in application code), so these tests assert the exact query sent to
 * Prisma. The same conditions are exercised against a real MySQL by scripts/verify-flash-deals.ts.
 */
const REGULAR_PRICE_REF = { ref: 'regularPrice' };
function stubPrisma(rows: unknown[], total: number) {
  const findMany = vi.fn(async () => rows);
  const count = vi.fn(async () => total);
  const prisma = { product: { findMany, count, fields: { regularPrice: REGULAR_PRICE_REF } } } as unknown as PrismaClient;
  return { prisma, findMany, count };
}
const row = (over: Record<string, unknown> = {}) => ({
  id: 'p1', name: 'Serum', nameAr: null, nameEn: 'Serum', slug: 'serum', sku: 'S', barcode: null, shortDescription: null,
  regularPrice: '100.00', salePrice: '80.00', compareAtPrice: null, currency: 'SAR', sizeValue: null, sizeUnit: null,
  ratingAvg: '4.50', ratingCount: 2, isFeatured: false, brand: null, categories: [], images: [],
  inventory: { erpAvailable: 5, reservedQuantity: 0, lowStockThreshold: 3 }, ...over,
});

describe('flash deals', () => {
  it('filters in the database: ACTIVE, not deleted, onSale, sale price present and below the regular price column', async () => {
    const { prisma, findMany, count } = stubPrisma([], 0);
    await new CatalogRepository(prisma).getFlashDeals(1, 20);
    const where = { status: 'ACTIVE', deletedAt: null, erpOnSale: true, salePrice: { not: null, gt: 0, lt: REGULAR_PRICE_REF } };
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where, skip: 0, take: 20 }));
    expect(count).toHaveBeenCalledWith({ where });
  });

  it('paginates with skip/take and reports totals', async () => {
    const { prisma, findMany } = stubPrisma([row()], 45);
    const result = await new CatalogService(new CatalogRepository(prisma)).listFlashDeals(3, 20);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 40, take: 20 }));
    expect(result.pagination).toEqual({ page: 3, limit: 20, total: 45, totalPages: 3 });
  });

  it('returns the catalog product representation with the sale price applied', async () => {
    const { prisma } = stubPrisma([row()], 1);
    const [item] = (await new CatalogService(new CatalogRepository(prisma)).listFlashDeals(1, 20)).items;
    expect(item).toMatchObject({ id: 'p1', slug: 'serum', price: 80, regularPrice: 100, salePrice: 80, onSale: true, inStock: true });
  });

  it('answers an empty list with zero totals', async () => {
    const { prisma } = stubPrisma([], 0);
    const result = await new CatalogService(new CatalogRepository(prisma)).listFlashDeals(1, 20);
    expect(result).toEqual({ items: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } });
  });

  it('uses the catalog pagination query rules (defaults 1/20, limit capped at 100)', () => {
    expect(flashDealsQuerySchema.parse({})).toEqual({ page: 1, limit: 20 });
    expect(flashDealsQuerySchema.parse({ page: '2', limit: '500' })).toEqual({ page: 2, limit: 100 });
  });
});
