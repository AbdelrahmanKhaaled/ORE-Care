import { describe, expect, it, vi } from 'vitest';

import { InbucoCatalogClient, type InbucoCatalogSource } from '@/modules/erp/inbuco.client.js';
import { ErpSyncService } from '@/modules/erp/inbuco.sync.js';
import { categorySchema, productSchema, stockItemSchema } from '@/modules/erp/inbuco.types.js';
import type { FetchedPages, InbucoBranch, InbucoCategory, InbucoProduct, InbucoStockItem, ValidatedList } from '@/modules/erp/inbuco.types.js';
import { ProviderHttp } from '@/modules/integrations/provider-http.js';

import { createFakeErpPrisma } from '../../helpers/fake-erp-prisma.js';

const T0 = '2026-11-08T10:00:00.000Z';
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const list = <T extends { id: string }>(items: T[]): ValidatedList<T> => ({ items, invalid: [], seenIds: new Set(items.map((i) => i.id)) });
const pages = <T extends { id: string }>(items: T[]): FetchedPages<T> => ({ ...list(items), firstServerTime: T0, total: items.length });

const FULL_PRODUCT = {
  id: 'p1', sku: 'SKU1', barcode: '628', nameAr: 'منتج', nameEn: 'Cream', descriptionAr: 'وصف', descriptionEn: 'Desc', brand: 'BRAND',
  categoryId: 'c1', tags: ['t1', { id: 2 }], imageUrl: 'https://img/1.png', images: ['https://img/1.png', 'https://img/2.png'],
  fields: [{ name: 'How to use', value: 'Daily' }, { name: 'Key ingredient', value: 'Niacinamide' }],
  price: 100, salePrice: 90, compareAtPrice: 120, onSale: true, currency: 'SAR', pricesIncludeVat: true, vatRate: 15,
  available: 12, branches: [{ branchId: 'b1', available: 12 }], active: true, updatedAt: T0,
};
const FULL_CATEGORY = { id: 'c1', code: 'C01', nameAr: 'عناية', nameEn: 'Skin care', descriptionAr: 'وصف', descriptionEn: 'Care', imageUrl: 'https://img/c.png', parentId: null, active: true, updatedAt: T0 };

function service(data: { products?: InbucoProduct[]; categories?: InbucoCategory[]; stock?: InbucoStockItem[] }) {
  const source: InbucoCatalogSource = {
    store: vi.fn(async () => ({ id: 's', name: 'Shop', currency: 'SAR', pricesIncludeVat: true })),
    branches: vi.fn(async () => list([{ id: 'b1', code: 'BR', nameAr: null, nameEn: 'Main', isDefault: true } as InbucoBranch])),
    categories: vi.fn(async () => pages(data.categories ?? [])),
    products: vi.fn(async () => pages(data.products ?? [])),
    stock: vi.fn(async () => pages(data.stock ?? [])),
  };
  const db = createFakeErpPrisma();
  let clock = new Date('2026-11-08T12:00:00.000Z').getTime();
  return { db, svc: new ErpSyncService({ prisma: db.prisma, source, now: () => new Date((clock += 1000)) }) };
}
const rows = (db: ReturnType<typeof createFakeErpPrisma>, model: string) => db.tables[model] ?? [];

describe('/storefront/categories contract', () => {
  const client = (body: unknown) =>
    new InbucoCatalogClient(new ProviderHttp('Inbuco', 'https://erp.invalid/api/v1', { 'x-api-key': 'k' }, (async () => json(body)) as unknown as typeof fetch));

  it('accepts the paged envelope shown by INBUCO (pageSize 1 sample)', async () => {
    const result = await client({ data: [FULL_CATEGORY], page: 1, pageSize: 1, total: 1, serverTime: T0 }).categories();
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ descriptionEn: 'Care', imageUrl: 'https://img/c.png' });
  });
  it("accepts INBUCO's real empty answer (pageSize 0, total 0)", async () => {
    const result = await client({ data: [], page: 1, pageSize: 0, total: 0, serverTime: T0 }).categories();
    expect(result.items).toEqual([]);
    expect(result.total).toBe(0);
  });
  it('accepts a bare array (the list is documented as one response)', async () => {
    const result = await client([FULL_CATEGORY]).categories();
    expect(result.items.map((c) => c.id)).toEqual(['c1']);
  });
  it('accepts an envelope without total/serverTime/page', async () => {
    const result = await client({ data: [FULL_CATEGORY] }).categories();
    expect(result.total).toBe(1);
  });
  it('still refuses something that is neither a list nor an envelope', async () => {
    await expect(client({ nope: true }).categories()).rejects.toThrow('does not match the contract');
  });
  it('keeps descriptions and image absent/null when INBUCO does not send them (no fake defaults)', () => {
    const parsed = categorySchema.parse({ id: 'x', nameEn: 'X', active: true, parentId: null });
    expect(parsed.descriptionEn).toBeUndefined();
    expect(parsed.imageUrl).toBeUndefined();
  });
});

describe('one contract for Full Sync and notifications', () => {
  it('stores the full product payload (tags/images/fields raw, sale prices, onSale) and keeps nullable fields null', async () => {
    const { db, svc } = service({ categories: [categorySchema.parse(FULL_CATEGORY)], products: [productSchema.parse(FULL_PRODUCT)] });
    await svc.runFull();
    const p = rows(db, 'product')[0]!;
    expect(p).toMatchObject({ erpPrice: 100, regularPrice: 100, salePrice: 90, compareAtPrice: 120, erpOnSale: true, erpTags: FULL_PRODUCT.tags, erpImages: FULL_PRODUCT.images, erpFields: FULL_PRODUCT.fields });
    // no interpretation of individual custom fields
    expect(p.howToUse).toBeUndefined();
    expect(p.keyIngredient).toBeUndefined();

    await svc.applyProductNotification([productSchema.parse({ ...FULL_PRODUCT, salePrice: null, compareAtPrice: null, onSale: false, fields: [], updatedAt: '2026-11-08T11:00:00.000Z' })]);
    const after = rows(db, 'product')[0]!;
    expect(after).toMatchObject({ salePrice: null, compareAtPrice: null, erpOnSale: false, erpFields: [] });
  });

  it('product.updated and Full Sync write the same row for the same payload', async () => {
    const full = service({ categories: [categorySchema.parse(FULL_CATEGORY)], products: [productSchema.parse(FULL_PRODUCT)] });
    await full.svc.runFull();
    const hook = service({ categories: [categorySchema.parse(FULL_CATEGORY)] });
    await hook.svc.runFull();
    await hook.svc.applyProductNotification([productSchema.parse(FULL_PRODUCT)]);
    const strip = (r: Record<string, unknown>) => {
      const { id: _i, slug: _s, erpSyncedAt: _e, createdAt: _c, updatedAt: _u, brandId: _b, publishedAt: _p, ...rest } = r;
      return rest;
    };
    expect(strip(rows(hook.db, 'product')[0]!)).toEqual(strip(rows(full.db, 'product')[0]!));
  });

  it('category.updated and Full Sync store description and imageUrl identically, hierarchy intact', async () => {
    const child = { ...FULL_CATEGORY, id: 'c2', parentId: 'c1', descriptionEn: null, imageUrl: null };
    const items = [categorySchema.parse(FULL_CATEGORY), categorySchema.parse(child)];
    const full = service({ categories: items });
    await full.svc.runFull();
    const hook = service({});
    await hook.svc.applyCategoryList(items, new Set(['c1', 'c2']));
    for (const { db } of [full, hook]) {
      const c1 = rows(db, 'category').find((c) => c.erpExternalId === 'c1')!;
      const c2 = rows(db, 'category').find((c) => c.erpExternalId === 'c2')!;
      expect(c1).toMatchObject({ description: 'Care', descriptionAr: 'وصف', descriptionEn: 'Care', imageUrl: 'https://img/c.png' });
      expect(c2).toMatchObject({ descriptionEn: null, imageUrl: null, parentId: c1.id });
    }
  });

  it('stock.updated parses the same shape as GET /storefront/stock and is applied with the same writer', async () => {
    const item = { id: 'p1', sku: 'SKU1', price: 80, available: 7, branches: [{ branchId: 'b1', available: 7 }], active: true };
    expect(stockItemSchema.parse(item)).toEqual(stockItemSchema.parse({ ...item }));
    const { db, svc } = service({ categories: [], products: [productSchema.parse(FULL_PRODUCT)] });
    await svc.runFull();
    await svc.applyStockNotification([stockItemSchema.parse(item)], new Date('2099-01-01T00:00:00.000Z'));
    expect(rows(db, 'product')[0]).toMatchObject({ erpPrice: 80 });
    expect(rows(db, 'inventory')[0]).toMatchObject({ erpAvailable: 7 });
    expect(rows(db, 'productBranchStock')[0]).toMatchObject({ erpAvailable: 7 });
    // stale-update protection: an older sentAt is skipped
    const stale = await svc.applyStockNotification([stockItemSchema.parse({ ...item, available: 1 })], new Date('2000-01-01T00:00:00.000Z'));
    expect(stale.stale).toBe(1);
    expect(rows(db, 'inventory')[0]).toMatchObject({ erpAvailable: 7 });
  });
});
