import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { BEST_SELLER_ORDER_STATUSES, CatalogRepository } from '@/modules/catalog/catalog.repository.js';
import { CatalogService } from '@/modules/catalog/catalog.service.js';

/**
 * Aggregation runs in MySQL (GROUP BY / SUM), so these tests check the SQL that is sent and how its result is turned into
 * the catalog response. The aggregation itself (sums, ordering, exclusions, pagination) is exercised against a real database
 * by scripts/verify-best-sellers.ts.
 */
const product = (id: string, over: Record<string, unknown> = {}) => ({
  id, name: id, nameAr: null, nameEn: id, slug: id, sku: id, barcode: null, shortDescription: null, regularPrice: '10.00', salePrice: null,
  compareAtPrice: null, currency: 'SAR', sizeValue: null, sizeUnit: null, ratingAvg: '0.00', ratingCount: 0, isFeatured: false, brand: null,
  categories: [], images: [], inventory: { erpAvailable: 5, reservedQuantity: 0, lowStockThreshold: 3 }, ...over,
});

function stub(rankedIds: string[], total: number, products = rankedIds.map((id) => product(id))) {
  const queryRaw = vi.fn()
    .mockResolvedValueOnce(rankedIds.map((product_id) => ({ product_id })))
    .mockResolvedValueOnce([{ total: BigInt(total) }]);
  const findMany = vi.fn(async () => [...products].reverse()); // deliberately not in ranking order
  const prisma = { $queryRaw: queryRaw, product: { findMany } } as unknown as PrismaClient;
  return { prisma, queryRaw, findMany };
}
const sqlOf = (call: unknown[]) => { const q = call[0] as { strings?: string[]; sql?: string; values?: unknown[] }; return { text: (q.sql ?? q.strings?.join('?') ?? ''), values: q.values ?? [] }; };

describe('best sellers', () => {
  it('counts only confirmed-through-completed orders (never PENDING or CANCELLED)', () => {
    expect(BEST_SELLER_ORDER_STATUSES).toEqual(['CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY', 'DELIVERED', 'PICKED_UP']);
    expect(BEST_SELLER_ORDER_STATUSES).not.toContain('PENDING');
    expect(BEST_SELLER_ORDER_STATUSES).not.toContain('CANCELLED');
  });

  it('aggregates in SQL: SUM(quantity) per product, visible products only, zero sales out, sold DESC, paged', async () => {
    const { prisma, queryRaw } = stub(['p1'], 1);
    await new CatalogRepository(prisma).getBestSellers(3, 20);
    const ranking = sqlOf(queryRaw.mock.calls[0]!);
    expect(ranking.text).toContain('SUM(oi.quantity)');
    expect(ranking.text).toMatch(/GROUP BY oi\.product_id HAVING SUM\(oi\.quantity\) > 0/);
    expect(ranking.text).toMatch(/ORDER BY SUM\(oi\.quantity\) DESC, oi\.product_id ASC/);
    expect(ranking.text).toContain("p.status = 'ACTIVE' AND p.deleted_at IS NULL");
    expect(ranking.text).toMatch(/o\.status IN \(/);
    expect(ranking.values).toEqual(expect.arrayContaining([...BEST_SELLER_ORDER_STATUSES, 20, 40]));
    expect(ranking.values).not.toContain('PENDING');
    expect(ranking.values).not.toContain('CANCELLED');
    const count = sqlOf(queryRaw.mock.calls[1]!);
    expect(count.text).toContain('COUNT(*)');
    expect(count.text).toContain('HAVING SUM(oi.quantity) > 0');
  });

  it('keeps the database ranking order and returns the catalog item shape', async () => {
    const { prisma, findMany } = stub(['p3', 'p1', 'p2'], 3);
    const result = await new CatalogService(new CatalogRepository(prisma)).listBestSellers(1, 20);
    expect(result.items.map((i) => i.id)).toEqual(['p3', 'p1', 'p2']);
    expect(result.items[0]).toMatchObject({ slug: 'p3', price: 10, regularPrice: 10, inStock: true });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: 'ACTIVE', deletedAt: null }) }));
  });

  it('reports pagination totals', async () => {
    const { prisma } = stub(['p1', 'p2'], 45);
    const result = await new CatalogService(new CatalogRepository(prisma)).listBestSellers(2, 20);
    expect(result.pagination).toEqual({ page: 2, limit: 20, total: 45, totalPages: 3 });
  });

  it('returns an empty list without loading products when nothing has sold', async () => {
    const { prisma, findMany } = stub([], 0);
    const result = await new CatalogService(new CatalogRepository(prisma)).listBestSellers(1, 20);
    expect(result).toEqual({ items: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } });
    expect(findMany).not.toHaveBeenCalled();
  });

  it('is a public route with the catalog pagination rules', async () => {
    const { prisma, queryRaw } = stub(['p1'], 1);
    const app = createApp({ config: env, appInfo, prisma });
    const res = await request(app).get(`${env.API_PREFIX}/products/best-sellers?page=1&limit=500`);
    expect(res.status).toBe(200);
    expect(res.body.data.items[0].slug).toBe('p1');
    expect(res.body.data.pagination).toMatchObject({ page: 1, limit: 100 });
    expect(sqlOf(queryRaw.mock.calls[0]!).values).toContain(100);
  });
});
