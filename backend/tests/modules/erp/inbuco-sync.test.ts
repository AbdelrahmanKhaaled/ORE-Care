import { describe, expect, it, vi } from 'vitest';

import { AppError } from '@/common/errors/AppError.js';
import type { InbucoCatalogSource } from '@/modules/erp/inbuco.client.js';
import { ErpSyncService } from '@/modules/erp/inbuco.sync.js';
import type {
  FetchedPages,
  InbucoBranch,
  InbucoCategory,
  InbucoProduct,
  InbucoStockItem,
  ValidatedList,
} from '@/modules/erp/inbuco.types.js';

import { createFakeErpPrisma } from '../../helpers/fake-erp-prisma.js';

const T0 = '2026-11-08T10:00:00.000Z';
const T1 = '2026-11-08T11:00:00.000Z';

const branch = (id: string, over: Partial<InbucoBranch> = {}): InbucoBranch =>
  ({ id, code: `BR-${id}`, nameAr: 'فرع', nameEn: `Branch ${id}`, isDefault: false, address: null, district: null, city: 'Riyadh', phone: null, latitude: null, longitude: null, ...over }) as InbucoBranch;
const category = (id: string, over: Partial<InbucoCategory> = {}): InbucoCategory =>
  ({ id, code: `C-${id}`, nameAr: 'تصنيف', nameEn: `Category ${id}`, parentId: null, active: true, updatedAt: T0, ...over }) as InbucoCategory;
const product = (id: string, over: Partial<InbucoProduct> = {}): InbucoProduct =>
  ({
    id, sku: `SKU-${id}`, barcode: null, nameAr: 'منتج', nameEn: `Product ${id}`, descriptionAr: null, descriptionEn: null,
    brand: 'BRAND', categoryId: null, imageUrl: null, price: 115, currency: 'SAR', pricesIncludeVat: true, vatRate: 15,
    available: 12, branches: [], active: true, updatedAt: T0, ...over,
  }) as InbucoProduct;
const stockItem = (id: string, over: Partial<InbucoStockItem> = {}): InbucoStockItem =>
  ({ id, sku: null, price: 115, available: 12, branches: [], active: true, ...over }) as InbucoStockItem;

const list = <T extends { id: string }>(items: T[]): ValidatedList<T> => ({ items, invalid: [], seenIds: new Set(items.map((i) => i.id)) });
const pages = <T extends { id: string }>(items: T[], serverTime = T0): FetchedPages<T> => ({ ...list(items), firstServerTime: serverTime, total: items.length });

interface Fixture { branches: InbucoBranch[]; categories: InbucoCategory[]; products: InbucoProduct[]; stock: InbucoStockItem[]; serverTime: string }

function setup(initial: Partial<Fixture> = {}) {
  const data: Fixture = { branches: [branch('b1', { isDefault: true })], categories: [], products: [], stock: [], serverTime: T0, ...initial };
  const productsCalls: (string | undefined)[] = [];
  const source: InbucoCatalogSource = {
    store: vi.fn(async () => ({ id: 'store-1', name: 'My website', currency: 'SAR', pricesIncludeVat: true })),
    branches: vi.fn(async () => list(data.branches)),
    categories: vi.fn(async () => pages(data.categories, data.serverTime)),
    products: vi.fn(async (since?: string) => { productsCalls.push(since); return pages(data.products, data.serverTime); }),
    stock: vi.fn(async () => pages(data.stock, data.serverTime)),
  };
  const db = createFakeErpPrisma();
  let clock = new Date('2026-11-08T12:00:00.000Z').getTime();
  const service = new ErpSyncService({ prisma: db.prisma, source, now: () => new Date((clock += 1000)) });
  return { data, source, db, service, productsCalls };
}

const rows = (db: ReturnType<typeof createFakeErpPrisma>, model: string) => db.tables[model] ?? [];

describe('INBUCO synchronisation', () => {
  it('stores the ERP store information', async () => {
    const { service, db } = setup();
    await service.runFull();
    expect(rows(db, 'erpStore')).toEqual([expect.objectContaining({ erpExternalId: 'store-1', name: 'My website', currency: 'SAR', pricesIncludeVat: true })]);
  });

  it('synchronises branches with ERP ids, the default branch, and deactivates missing ones only in a full run', async () => {
    const { service, db, data } = setup({ branches: [branch('b1', { isDefault: true }), branch('b2'), branch('b3', { isDefault: true })] });
    await service.runFull();
    const byId = Object.fromEntries(rows(db, 'branch').map((b) => [b.erpExternalId as string, b]));
    expect(Object.keys(byId).sort()).toEqual(['b1', 'b2', 'b3']);
    expect(byId.b1).toMatchObject({ isDefault: true, name: 'Branch b1', nameAr: 'فرع', city: 'Riyadh', isActive: true });
    expect(byId.b3).toMatchObject({ isDefault: false });
    // a legacy dummy branch
    db.seed('branch', { id: 'legacy', erpExternalId: 'LEGACY-1', slug: 'old', name: 'Old', isActive: true, isDefault: false });
    data.branches = [branch('b1', { isDefault: true })];
    await service.runFull();
    expect(rows(db, 'branch').find((b) => b.erpExternalId === 'LEGACY-1')).toMatchObject({ isActive: false });
    expect(rows(db, 'branch').find((b) => b.erpExternalId === 'b2')).toMatchObject({ isActive: false });
    await setup().service; // no-op: ensures helper is reusable
  });

  it('synchronises categories with hierarchy, inactive flags and no duplicates on re-run', async () => {
    const { service, db } = setup({
      categories: [category('root'), category('child', { parentId: 'root' }), category('off', { active: false }), category('orphan', { parentId: 'ghost' }),
        category('a', { parentId: 'b' }), category('b', { parentId: 'a' })],
    });
    const first = await service.runFull();
    expect(first.summary.categories).toMatchObject({ created: 6, orphanParents: expect.any(Number) });
    const get = (erp: string) => rows(db, 'category').find((c) => c.erpExternalId === erp) as Record<string, unknown>;
    expect(get('child').parentId).toBe(get('root').id);
    expect(get('root').parentId).toBeNull();
    expect(get('off').isActive).toBe(false);
    expect(get('orphan').parentId).toBeNull();
    expect(get('a').parentId === null || get('b').parentId === null).toBe(true); // a cycle is broken
    await service.runFull();
    expect(rows(db, 'category')).toHaveLength(6);
  });

  it('creates products with Arabic/English fields, tolerates missing optional fields and links the ERP category', async () => {
    const { service, db } = setup({
      categories: [category('c1')],
      products: [
        product('p1', { categoryId: 'c1', imageUrl: 'https://img/p1.png', descriptionAr: 'وصف', descriptionEn: 'Desc', barcode: '628', nameEn: 'Cream' }),
        product('p2', { sku: null, brand: null, nameEn: null, imageUrl: null, categoryId: null, descriptionAr: null }),
      ],
    });
    const result = await service.runFull();
    expect(result.summary.products).toMatchObject({ created: 2, invalid: 0 });
    const p1 = rows(db, 'product').find((p) => p.erpExternalId === 'p1')!;
    expect(p1).toMatchObject({ name: 'Cream', nameAr: 'منتج', nameEn: 'Cream', description: 'Desc', descriptionAr: 'وصف', barcode: '628', sku: 'SKU-p1', status: 'ACTIVE', erpPrice: 115, regularPrice: 115, currency: 'SAR', vatRate: 15 });
    expect(p1.salePrice).toBeUndefined(); // never invented
    expect(rows(db, 'productCategory')).toEqual([{ productId: p1.id, categoryId: rows(db, 'category')[0]!.id }]);
    expect(rows(db, 'productImage')).toEqual([expect.objectContaining({ productId: p1.id, url: 'https://img/p1.png', isPrimary: true, sortOrder: 0 })]);
    const p2 = rows(db, 'product').find((p) => p.erpExternalId === 'p2')!;
    expect(p2).toMatchObject({ name: 'منتج', sku: null, brandId: null, description: null });
    expect(rows(db, 'productImage')).toHaveLength(1);
  });

  it('derives brands from product brand text and deduplicates by normalised name', async () => {
    const { service, db } = setup({
      products: [product('p1', { brand: 'Brand X' }), product('p2', { brand: '  brand   x ' }), product('p3', { brand: 'BRAND X' }), product('p4', { brand: 'Other' })],
    });
    const result = await service.runFull();
    expect(rows(db, 'brand')).toHaveLength(2);
    expect(result.summary.products?.brandsCreated).toBe(2);
    const brandIds = new Set(rows(db, 'product').filter((p) => ['p1', 'p2', 'p3'].includes(p.erpExternalId as string)).map((p) => p.brandId));
    expect(brandIds.size).toBe(1);
    await service.runFull();
    expect(rows(db, 'brand')).toHaveLength(2);
  });

  it('adopts and reactivates a legacy brand instead of duplicating it', async () => {
    const { service, db } = setup({ products: [product('p1', { brand: 'Legacy' })] });
    db.seed('brand', { id: 'old', name: 'Legacy', normalizedName: null, slug: 'legacy', isActive: false });
    await service.runFull();
    expect(rows(db, 'brand')).toEqual([expect.objectContaining({ id: 'old', normalizedName: 'legacy', isActive: true })]);
  });

  it('is idempotent: repeating a sync updates the same rows and never duplicates products', async () => {
    const { service, db } = setup({ products: [product('p1'), product('p2')], stock: [stockItem('p1'), stockItem('p2')] });
    await service.runFull();
    const slugs = rows(db, 'product').map((p) => p.slug);
    const again = await service.runFull();
    expect(rows(db, 'product')).toHaveLength(2);
    expect(rows(db, 'product').map((p) => p.slug)).toEqual(slugs);
    expect(again.summary.products).toMatchObject({ created: 0, updated: 2 });
    expect(rows(db, 'inventory')).toHaveLength(2);
  });

  it('collapses a product repeated in the payload and keeps the newest', async () => {
    const { service, db } = setup({ products: [product('p1', { price: 10, updatedAt: T0 }), product('p1', { price: 20, updatedAt: T1 })] });
    await service.runFull();
    expect(rows(db, 'product')).toHaveLength(1);
    expect(rows(db, 'product')[0]!).toMatchObject({ regularPrice: 20 });
  });

  it('keeps a product when its SKU is already used by another ERP product', async () => {
    const { service, db } = setup({ products: [product('p1', { sku: 'DUP' }), product('p2', { sku: 'DUP' })] });
    const result = await service.runFull();
    expect(rows(db, 'product')).toHaveLength(2);
    expect(rows(db, 'product').filter((p) => p.sku === 'DUP')).toHaveLength(1);
    expect(result.summary.products?.skuConflicts).toBe(1);
  });

  it('archives inactive products without deleting them, and reactivates them later', async () => {
    const { service, db, data } = setup({ products: [product('p1', { active: false })] });
    await service.runFull();
    expect(rows(db, 'product')[0]!).toMatchObject({ status: 'ARCHIVED', publishedAt: null });
    data.products = [product('p1', { active: true, updatedAt: T1 })];
    await service.runFull();
    expect(rows(db, 'product')[0]!).toMatchObject({ status: 'ACTIVE' });
    expect(rows(db, 'product')[0]!.publishedAt).toBeTruthy();
  });

  it('archives products missing from a COMPLETE full sync, but never when a page failed', async () => {
    const { service, db, data, source } = setup({ products: [product('p1'), product('p2')] });
    await service.runFull();
    db.seed('product', { id: 'legacy', erpExternalId: 'LEGACY-1', slug: 'legacy', name: 'Dummy', status: 'ACTIVE' });
    data.products = [product('p1', { updatedAt: T1 })];
    (source.products as ReturnType<typeof vi.fn>).mockRejectedValueOnce(AppError.serviceUnavailable('Inbuco request failed'));
    await expect(service.runFull()).rejects.toThrow();
    expect(rows(db, 'product').map((p) => p.status)).toEqual(['ACTIVE', 'ACTIVE', 'ACTIVE']);
    await service.runFull();
    const status = (erp: string) => rows(db, 'product').find((p) => p.erpExternalId === erp)?.status;
    expect([status('p1'), status('p2'), status('LEGACY-1')]).toEqual(['ACTIVE', 'ARCHIVED', 'ARCHIVED']);
    expect(rows(db, 'product')).toHaveLength(3); // nothing deleted
  });

  it('records invalid ERP records without treating them as missing', async () => {
    const { service, db, source } = setup({ products: [product('p1')] });
    await service.runFull();
    (source.products as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ...pages([]), items: [], invalid: [{ id: 'p1', reason: 'price: Too small' }], seenIds: new Set(['p1']), total: 1,
    });
    const result = await service.runFull();
    expect(rows(db, 'product')[0]!).toMatchObject({ status: 'ACTIVE' });
    expect(result.summary.products?.invalid).toBe(1);
    expect(result.summary.warnings?.[0]).toContain('p1');
  });

  it('writes branch-aware stock from the product payload and maps unknown branches to a counter', async () => {
    const { service, db } = setup({
      branches: [branch('b1'), branch('b2')],
      products: [product('p1', { available: 10, branches: [{ branchId: 'b1', available: 4 }, { branchId: 'b2', available: 6 }, { branchId: 'zzz', available: 1 }] })],
    });
    const result = await service.runFull();
    const p = rows(db, 'product')[0]!;
    expect(rows(db, 'inventory')).toEqual([expect.objectContaining({ productId: p.id, erpAvailable: 10, reservedQuantity: 0 })]);
    const stock = rows(db, 'productBranchStock').map((s) => [s.erpAvailable]).sort();
    expect(stock).toEqual([[4], [6]]);
    expect(result.summary.products?.unknownBranch).toBe(1);
  });

  it('stock endpoint overwrites (does not add) quantities and prices, and never touches local reservations', async () => {
    const { service, db, data } = setup({
      branches: [branch('b1')],
      products: [product('p1', { price: 115, available: 12, branches: [{ branchId: 'b1', available: 12 }] })],
    });
    await service.runFull();
    const p = rows(db, 'product')[0]!;
    rows(db, 'inventory')[0]!.reservedQuantity = 3; // local reservation for an active order
    data.stock = [stockItem('p1', { price: 109, available: 8, branches: [{ branchId: 'b1', available: 8 }] }), stockItem('ghost')];
    const result = await service.runStock();
    expect(rows(db, 'inventory')[0]!).toMatchObject({ productId: p.id, erpAvailable: 8, reservedQuantity: 3 });
    expect(rows(db, 'productBranchStock')[0]!).toMatchObject({ erpAvailable: 8 });
    expect(rows(db, 'product')[0]!).toMatchObject({ erpPrice: 109, regularPrice: 109 });
    expect(result.summary.stock).toMatchObject({ updated: 1, unknownProducts: 1 });
    await service.runFull(); // a full re-import must not restore reserved units either
    expect(rows(db, 'inventory')[0]!.reservedQuantity).toBe(3);
  });

  it('the stock endpoint can deactivate but never reactivates a product', async () => {
    const { service, db, data } = setup({ products: [product('p1')] });
    await service.runFull();
    data.stock = [stockItem('p1', { active: false })];
    await service.runStock();
    expect(rows(db, 'product')[0]!.status).toBe('ARCHIVED');
    data.stock = [stockItem('p1', { active: true })];
    await service.runStock();
    expect(rows(db, 'product')[0]!.status).toBe('ARCHIVED');
  });

  describe('incremental synchronisation and checkpoints', () => {
    it('requires an initial full synchronisation', async () => {
      const { service } = setup();
      await expect(service.runIncremental()).rejects.toMatchObject({ statusCode: 409 });
    });

    it('requests updatedSince from the stored checkpoint (with overlap) and advances it to the first-page serverTime', async () => {
      const { service, db, data, productsCalls } = setup({ products: [product('p1')], serverTime: T0 });
      await service.runFull();
      expect(rows(db, 'erpSyncCheckpoint')).toEqual([expect.objectContaining({ resource: 'products', value: T0 })]);
      data.products = [product('p1', { price: 99, updatedAt: T1 }), product('p2', { updatedAt: T1 })];
      data.serverTime = T1;
      const result = await service.runIncremental();
      expect(productsCalls.at(-1)).toBe('2026-11-08T09:59:55.000Z');
      expect(rows(db, 'product')).toHaveLength(2);
      expect(rows(db, 'product').find((p) => p.erpExternalId === 'p1')).toMatchObject({ regularPrice: 99 });
      expect(rows(db, 'erpSyncCheckpoint')[0]!.value).toBe(T1);
      expect(result.summary.checkpoint).toBe(T1);
    });

    it('skips a product payload that is older than what is stored', async () => {
      const { service, db, data } = setup({ products: [product('p1', { price: 100, updatedAt: T1 })] });
      await service.runFull();
      data.products = [product('p1', { price: 50, updatedAt: T0 })];
      const result = await service.runIncremental();
      expect(rows(db, 'product')[0]!).toMatchObject({ regularPrice: 100 });
      expect(result.summary.products?.stale).toBe(1);
    });

    it('keeps the old checkpoint when a run fails and resumes from it', async () => {
      const { service, db, data, source, productsCalls } = setup({ products: [product('p1')], serverTime: T0 });
      await service.runFull();
      data.serverTime = T1;
      (source.products as ReturnType<typeof vi.fn>).mockRejectedValueOnce(AppError.serviceUnavailable('Inbuco request timed out'));
      await expect(service.runIncremental()).rejects.toThrow();
      expect(rows(db, 'erpSyncCheckpoint')[0]!.value).toBe(T0);
      expect(rows(db, 'erpSyncRun').at(-1)).toMatchObject({ status: 'FAILED' });
      await service.runIncremental();
      expect(productsCalls.at(-1)).toBe('2026-11-08T09:59:55.000Z');
      expect(rows(db, 'erpSyncCheckpoint')[0]!.value).toBe(T1);
    });
  });

  describe('failures', () => {
    it('records ERP API failures with a sanitised message and writes nothing', async () => {
      const { service, db, source } = setup({ products: [product('p1')] });
      (source.stock as ReturnType<typeof vi.fn>).mockRejectedValueOnce(AppError.serviceUnavailable('Inbuco rejected the request (HTTP 500)'));
      await expect(service.runFull()).rejects.toThrow('HTTP 500');
      expect(rows(db, 'product')).toHaveLength(0);
      expect(rows(db, 'erpSyncCheckpoint')).toHaveLength(0);
      expect(rows(db, 'erpSyncRun')[0]!).toMatchObject({ status: 'FAILED', error: expect.stringContaining('HTTP 500') });
    });

    it('rolls a product batch back when a database write fails and leaves the checkpoint untouched', async () => {
      const { service, db } = setup({ products: [product('p1'), product('p2')] });
      db.failNext('productImage', 'deleteMany', new Error('deadlock'), 1); // second product of the batch fails
      await expect(service.runFull()).rejects.toThrow();
      expect(rows(db, 'product')).toHaveLength(0);
      expect(rows(db, 'inventory')).toHaveLength(0);
      expect(rows(db, 'erpSyncCheckpoint')).toHaveLength(0);
      expect(rows(db, 'erpSyncRun')[0]!).toMatchObject({ status: 'FAILED' });
      const retry = await service.runFull();
      expect(retry.status).toBe('SUCCESS');
      expect(rows(db, 'product')).toHaveLength(2);
    });

    it('refuses to start while another run is active, but ignores stale RUNNING rows', async () => {
      const { service, db } = setup({ products: [product('p1')] });
      db.seed('erpSyncRun', { id: 'busy', type: 'FULL', status: 'RUNNING', startedAt: new Date('2026-11-08T11:59:00.000Z') });
      await expect(service.runFull()).rejects.toMatchObject({ statusCode: 409 });
      rows(db, 'erpSyncRun')[0]!.startedAt = new Date('2026-11-08T08:00:00.000Z');
      await expect(service.runFull()).resolves.toMatchObject({ status: 'SUCCESS' });
      expect(rows(db, 'erpSyncRun').find((r) => r.id === 'busy')).toMatchObject({ status: 'FAILED' });
    });
  });

  it('reports status with last success, last failure and counts', async () => {
    const { service, source } = setup({ products: [product('p1')] });
    await service.runFull();
    (source.stock as ReturnType<typeof vi.fn>).mockRejectedValueOnce(AppError.serviceUnavailable('boom'));
    await expect(service.runStock()).rejects.toThrow();
    const status = await service.getStatus();
    expect(status.lastSuccessfulRun).toMatchObject({ type: 'FULL', status: 'SUCCESS' });
    expect(status.lastFailedRun).toMatchObject({ type: 'STOCK', status: 'FAILED' });
    expect(status.counts).toMatchObject({ products: 1, activeProducts: 1 });
    expect(status.checkpoint?.value).toBe(T0);
    expect(status.isRunning).toBe(false);
  });
});
