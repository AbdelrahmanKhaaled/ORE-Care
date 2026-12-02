/**
 * Phase 3: the 24-hour reconciliation (safety net behind the notifications) and its scheduler.
 */
import { describe, expect, it, vi } from 'vitest';

import { AppError } from '@/common/errors/AppError.js';
import type { InbucoCatalogSource } from '@/modules/erp/inbuco.client.js';
import { ErpSyncService } from '@/modules/erp/inbuco.sync.js';
import type { FetchedPages, InbucoCategory, InbucoProduct, InbucoStockItem } from '@/modules/erp/inbuco.types.js';
import { nextRunAt, parseReconciliationSchedule, ReconciliationScheduler } from '@/modules/erp/reconciliation.scheduler.js';

import { createFakeErpPrisma } from '../../helpers/fake-erp-prisma.js';

const T0 = '2026-11-08T10:00:00.000Z';
const T1 = '2026-11-09T10:00:00.000Z';
const T2 = '2026-11-10T10:00:00.000Z';

const product = (id: string, over: Partial<InbucoProduct> = {}): InbucoProduct => ({
  id, sku: `SKU-${id}`, barcode: null, nameAr: 'منتج', nameEn: `Product ${id}`, descriptionAr: null, descriptionEn: null, brand: 'BRAND',
  categoryId: 'c1', imageUrl: null, price: 100, currency: 'SAR', pricesIncludeVat: true, vatRate: 15, available: 10,
  branches: [{ branchId: 'b1', available: 10 }], active: true, updatedAt: T0, ...over,
}) as InbucoProduct;
const category = (id: string, over: Partial<InbucoCategory> = {}): InbucoCategory =>
  ({ id, code: id, nameAr: 'تصنيف', nameEn: `Category ${id}`, parentId: null, active: true, updatedAt: T0, ...over }) as InbucoCategory;
const stockItem = (id: string, over: Partial<InbucoStockItem> = {}): InbucoStockItem =>
  ({ id, sku: null, price: 100, available: 10, branches: [{ branchId: 'b1', available: 10 }], active: true, ...over }) as InbucoStockItem;
const pages = <T extends { id: string }>(items: T[], serverTime: string): FetchedPages<T> =>
  ({ items, invalid: [], seenIds: new Set(items.map((i) => i.id)), firstServerTime: serverTime, total: items.length });

function setup() {
  const data = { categories: [category('c1'), category('c2')], products: [product('p1'), product('p2')], stock: [stockItem('p1'), stockItem('p2')], serverTime: T0 };
  const since: (string | undefined)[] = [];
  const source: InbucoCatalogSource = {
    store: vi.fn(async () => ({ id: 's', name: 'Shop', currency: 'SAR', pricesIncludeVat: true })),
    branches: vi.fn(async () => ({ items: [{ id: 'b1', code: 'B1', nameAr: null, nameEn: 'Main', isDefault: true, address: null, district: null, city: null, phone: null, latitude: null, longitude: null }], invalid: [], seenIds: new Set(['b1']) })),
    categories: vi.fn(async () => pages(data.categories, data.serverTime)),
    products: vi.fn(async (updatedSince?: string) => { since.push(updatedSince); return pages(data.products, data.serverTime); }),
    stock: vi.fn(async () => pages(data.stock, data.serverTime)),
  };
  const db = createFakeErpPrisma();
  let clock = Date.parse('2026-11-10T20:00:00.000Z');
  const service = new ErpSyncService({ prisma: db.prisma, source, now: () => new Date((clock += 1000)) });
  const rows = (model: string) => db.tables[model] ?? [];
  const byErp = (model: string, id: string) => rows(model).find((r) => r.erpExternalId === id)!;
  return { data, source, db, service, since, rows, byErp };
}

describe('24-hour reconciliation', () => {
  it('requires the initial import, then reads products changed since the last successful checkpoint', async () => {
    const { service, since, data, rows } = setup();
    await expect(service.runReconciliation()).rejects.toMatchObject({ statusCode: 409 });
    await service.runFull();
    data.products = [product('p1', { updatedAt: T1 })];
    data.serverTime = T1;
    const result = await service.runReconciliation();
    expect(result).toMatchObject({ type: 'RECONCILIATION', status: 'SUCCESS' });
    expect(since.at(-1)).toBe('2026-11-08T09:59:55.000Z');
    expect(rows('erpSyncCheckpoint')[0]).toMatchObject({ value: T1 });
  });

  it('applies missed product changes (price, active state, ERP fields) and missed new products', async () => {
    const { service, data, byErp, rows } = setup();
    await service.runFull();
    data.products = [product('p1', { price: 85, nameEn: 'Renamed', active: false, updatedAt: T1 }), product('p3', { updatedAt: T1 })];
    data.stock = [stockItem('p1', { price: 85 }), stockItem('p2'), stockItem('p3')];
    data.serverTime = T1;
    await service.runReconciliation();
    expect(byErp('product', 'p1')).toMatchObject({ regularPrice: 85, name: 'Renamed', status: 'ARCHIVED' });
    expect(byErp('product', 'p3')).toMatchObject({ status: 'ACTIVE' });
    expect(rows('product')).toHaveLength(3); // nothing deleted, no duplicates
    data.products = [product('p1', { price: 85, active: true, updatedAt: T2 })];
    data.serverTime = T2;
    await service.runReconciliation();
    expect(byErp('product', 'p1').status).toBe('ACTIVE');
  });

  it('reconciles total and branch stock without touching local reservations', async () => {
    const { service, data, byErp, rows } = setup();
    await service.runFull();
    const p1 = byErp('product', 'p1');
    rows('inventory').find((i) => i.productId === p1.id)!.reservedQuantity = 4;
    data.products = [];
    data.stock = [stockItem('p1', { available: 3, branches: [{ branchId: 'b1', available: 3 }] }), stockItem('p2')];
    data.serverTime = T1;
    await service.runReconciliation();
    expect(rows('inventory').find((i) => i.productId === p1.id)).toMatchObject({ erpAvailable: 3, reservedQuantity: 4 });
    expect(rows('productBranchStock').find((s) => s.productId === p1.id)).toMatchObject({ erpAvailable: 3 });
  });

  it('reconciles categories: updates, inactive flags, and deactivates categories no longer listed (never deleted)', async () => {
    const { service, data, byErp, rows } = setup();
    await service.runFull();
    data.categories = [category('c1', { nameEn: 'Skin care', active: false }), category('c3', { parentId: 'c1' })];
    data.serverTime = T1;
    const result = await service.runReconciliation();
    expect(byErp('category', 'c1')).toMatchObject({ name: 'Skin care', isActive: false });
    expect(byErp('category', 'c2')).toMatchObject({ isActive: false });
    expect(byErp('category', 'c3')).toMatchObject({ isActive: true, parentId: byErp('category', 'c1').id });
    expect(rows('category')).toHaveLength(3);
    expect(result.summary.categories?.deactivated).toBe(1);
  });

  it('preserves ORE CARE enrichment fields', async () => {
    const { service, data, byErp } = setup();
    await service.runFull();
    Object.assign(byErp('product', 'p1'), { howToUse: 'Apply nightly', ingredients: 'Aqua', keyIngredient: 'Retinol', isFeatured: true });
    data.products = [product('p1', { price: 90, descriptionEn: null, updatedAt: T1 })];
    data.stock = [stockItem('p1', { price: 90 }), stockItem('p2')]; // the stock endpoint owns the price
    data.serverTime = T1;
    await service.runReconciliation();
    expect(byErp('product', 'p1')).toMatchObject({ regularPrice: 90, howToUse: 'Apply nightly', ingredients: 'Aqua', keyIngredient: 'Retinol', isFeatured: true });
  });

  it('keeps the previous checkpoint when a reconciliation fails, and the retry succeeds from it', async () => {
    const { service, source, data, since, rows } = setup();
    await service.runFull();
    data.serverTime = T1;
    (source.stock as ReturnType<typeof vi.fn>).mockRejectedValueOnce(AppError.serviceUnavailable('Inbuco request timed out'));
    await expect(service.runReconciliation()).rejects.toThrow('timed out');
    expect(rows('erpSyncCheckpoint')[0]).toMatchObject({ value: T0 });
    expect(rows('erpSyncRun').at(-1)).toMatchObject({ type: 'RECONCILIATION', status: 'FAILED' });
    await service.runReconciliation();
    expect(since.at(-1)).toBe('2026-11-08T09:59:55.000Z');
    expect(rows('erpSyncCheckpoint')[0]).toMatchObject({ value: T1 });
  });

  it('is idempotent when run repeatedly', async () => {
    const { service, data, rows } = setup();
    await service.runFull();
    data.serverTime = T1;
    await service.runReconciliation();
    const snapshot = JSON.stringify(['product', 'category', 'brand', 'inventory', 'productBranchStock', 'productCategory']
      .map((m) => rows(m).map(({ updatedAt: _u, erpSyncedAt: _s, ...rest }) => rest)));
    await service.runReconciliation();
    await service.runReconciliation();
    expect(JSON.stringify(['product', 'category', 'brand', 'inventory', 'productBranchStock', 'productCategory']
      .map((m) => rows(m).map(({ updatedAt: _u, erpSyncedAt: _s, ...rest }) => rest)))).toBe(snapshot);
    expect(rows('product')).toHaveLength(2);
  });
});

describe('reconciliation scheduler', () => {
  it('parses the schedule: disabled by default, 23:30 at +03:00', () => {
    expect(parseReconciliationSchedule({})).toEqual({ enabled: false, hour: 23, minute: 30, offsetMinutes: 180 });
    expect(parseReconciliationSchedule({ ERP_RECONCILIATION_ENABLED: 'true', ERP_RECONCILIATION_TIME: '02:05', ERP_RECONCILIATION_UTC_OFFSET: '-05:30' }))
      .toEqual({ enabled: true, hour: 2, minute: 5, offsetMinutes: -330 });
    expect(() => parseReconciliationSchedule({ ERP_RECONCILIATION_TIME: '25:00' })).toThrow('HH:MM');
    expect(() => parseReconciliationSchedule({ ERP_RECONCILIATION_UTC_OFFSET: '3' })).toThrow('+03:00');
  });

  it('computes the next local end-of-day run', () => {
    const schedule = { hour: 23, minute: 30, offsetMinutes: 180 };
    // 2026-12-02 15:00 UTC = 18:00 Riyadh -> 23:30 Riyadh = 20:30 UTC the same day
    expect(nextRunAt(new Date('2026-12-02T15:00:00Z'), schedule).toISOString()).toBe('2026-12-02T20:30:00.000Z');
    // already past 23:30 Riyadh -> tomorrow
    expect(nextRunAt(new Date('2026-12-02T21:00:00Z'), schedule).toISOString()).toBe('2026-12-03T20:30:00.000Z');
    // exactly at the run time -> the next day (never twice)
    expect(nextRunAt(new Date('2026-12-02T20:30:00Z'), schedule).toISOString()).toBe('2026-12-03T20:30:00.000Z');
  });

  it('does nothing when disabled', () => {
    const setTimer = vi.fn();
    const scheduler = new ReconciliationScheduler({ run: vi.fn(), schedule: { enabled: false, hour: 23, minute: 30, offsetMinutes: 180 }, setTimer });
    expect(scheduler.start()).toBeNull();
    expect(setTimer).not.toHaveBeenCalled();
  });

  it('runs once a day, re-arms after a success or a failure, and stops cleanly', async () => {
    let now = new Date('2026-12-02T15:00:00Z');
    const timers: { callback: () => void; ms: number }[] = [];
    const run = vi.fn().mockRejectedValueOnce(new Error('INBUCO down')).mockResolvedValue(undefined);
    const clearTimer = vi.fn();
    const scheduler = new ReconciliationScheduler({
      run, schedule: { enabled: true, hour: 23, minute: 30, offsetMinutes: 180 }, now: () => now,
      setTimer: (callback, ms) => { timers.push({ callback, ms }); return {}; }, clearTimer,
    });
    expect(scheduler.start()?.toISOString()).toBe('2026-12-02T20:30:00.000Z');
    expect(timers[0]!.ms).toBe(5.5 * 60 * 60_000);
    now = new Date('2026-12-02T20:30:00Z');
    timers[0]!.callback(); // first run fails
    await vi.waitFor(() => expect(timers).toHaveLength(2));
    expect(timers[1]!.ms).toBe(24 * 60 * 60_000);
    now = new Date('2026-12-03T20:30:00Z');
    timers[1]!.callback(); // second run succeeds
    await vi.waitFor(() => expect(timers).toHaveLength(3));
    expect(run).toHaveBeenCalledTimes(2);
    scheduler.stop();
    expect(clearTimer).toHaveBeenCalled();
  });
});
