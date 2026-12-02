/**
 * Phase 3: INBUCO -> ORE CARE notifications for the catalog (product.updated, category.updated, stock.updated),
 * authentication, validation and idempotency. Order notifications are covered in tests/modules/orders/inbuco-order-notifications.test.ts.
 */
import { createHmac } from 'node:crypto';

import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { InbucoCatalogSource } from '@/modules/erp/inbuco.client.js';
import { InbucoNotificationService, notificationConfigFromEnv } from '@/modules/erp/inbuco.notifications.js';
import { ErpSyncService } from '@/modules/erp/inbuco.sync.js';
import { OrderEventBus } from '@/modules/orders/order-events.js';

import { createFakeErpPrisma } from '../../helpers/fake-erp-prisma.js';

const CONFIG = { notifyKey: 'notify-key-123', webhookSecret: 'webhook-secret-xyz', connectionId: 'conn-42' };
const T0 = '2026-11-08T10:00:30.000Z';
const T1 = '2026-11-08T11:00:30.000Z';

const product = (id: string, over: Record<string, unknown> = {}) => ({
  id, sku: `SKU-${id}`, barcode: '6281234567890', nameAr: 'كريم مرطب', nameEn: 'Moisturising Cream', descriptionAr: null,
  descriptionEn: null, brand: 'BRAND', categoryId: null, imageUrl: null, price: 109, currency: 'SAR', pricesIncludeVat: true,
  vatRate: 15, available: 12, branches: [{ branchId: 'b1', available: 12 }], active: true, updatedAt: T0, ...over,
});
const category = (id: string, over: Record<string, unknown> = {}) => ({
  id, code: `C-${id}`, nameAr: 'العناية', nameEn: `Category ${id}`, parentId: null, active: true, updatedAt: T0, ...over,
});

let sentAtCounter = 0;
const body = (event: string, data: unknown[], over: Record<string, unknown> = {}) =>
  JSON.stringify({ event, storeId: CONFIG.connectionId, sentAt: new Date(Date.UTC(2026, 10, 8, 10, 0, sentAtCounter++)).toISOString(), data, ...over });
const sign = (raw: string, secret = CONFIG.webhookSecret) => createHmac('sha256', secret).update(raw).digest('hex');
const headersFor = (raw: string, event: string, over: Record<string, string> = {}) =>
  ({ 'content-type': 'application/json', 'x-webhook-event': event, 'x-api-key': CONFIG.notifyKey, 'x-signature': sign(raw), ...over });

function setup(config = CONFIG) {
  const db = createFakeErpPrisma();
  db.seed('branch', { id: 'local-b1', erpExternalId: 'b1', slug: 'b1', name: 'Main', isActive: true, isDefault: true });
  const source = {} as InbucoCatalogSource;
  const sync = new ErpSyncService({ prisma: db.prisma, source });
  const orders = { applyErpConfirmation: vi.fn(), applyErpCancellation: vi.fn() };
  const service = new InbucoNotificationService(db.prisma, sync, orders, new OrderEventBus(), config);
  const send = (event: string, data: unknown[], over: { headers?: Record<string, string>; raw?: string } = {}) => {
    const raw = over.raw ?? body(event, data);
    return service.handle(Buffer.from(raw), headersFor(raw, event, over.headers));
  };
  const rows = (model: string) => db.tables[model] ?? [];
  return { db, service, send, rows, orders };
}

describe('INBUCO notifications: authentication and validation', () => {
  it('rejects a wrong x-api-key, a wrong or missing signature, and a body signed with another secret (401)', async () => {
    const { send, rows } = setup();
    expect((await send('product.updated', [product('p1')], { headers: { 'x-api-key': 'nope' } })).httpStatus).toBe(401);
    expect((await send('product.updated', [product('p1')], { headers: { 'x-signature': 'deadbeef' } })).httpStatus).toBe(401);
    expect((await send('product.updated', [product('p1')], { headers: { 'x-signature': '' } })).httpStatus).toBe(401);
    const raw = body('product.updated', [product('p1')]);
    expect((await send('product.updated', [], { raw, headers: { 'x-signature': sign(raw, 'other-secret') } })).httpStatus).toBe(401);
    expect(rows('product')).toHaveLength(0);
    expect(rows('erpWebhookEvent')).toHaveLength(0);
  });

  it('rejects a tampered body even with the original signature', async () => {
    const { service, rows } = setup();
    const raw = body('product.updated', [product('p1')]);
    const tampered = raw.replace('"price":109', '"price":1');
    const result = await service.handle(Buffer.from(tampered), headersFor(raw, 'product.updated'));
    expect(result.httpStatus).toBe(401);
    expect(rows('product')).toHaveLength(0);
  });

  it('answers 503 and applies nothing while the notification credentials are not configured', async () => {
    const { send, rows } = setup({ ...CONFIG, notifyKey: '' });
    expect((await send('product.updated', [product('p1')])).httpStatus).toBe(503);
    expect(rows('product')).toHaveLength(0);
  });

  it('reads the credentials from the environment', () => {
    expect(notificationConfigFromEnv({ INBUCO_NOTIFY_KEY: ' k ', INBUCO_WEBHOOK_SECRET: 's', INBUCO_CONNECTION_ID: '' }))
      .toEqual({ notifyKey: 'k', webhookSecret: 's', connectionId: undefined });
  });

  it('rejects invalid JSON, a body outside the contract, a header/body event mismatch and another store', async () => {
    const { send } = setup();
    expect((await send('product.updated', [], { raw: '{not json' })).httpStatus).toBe(400);
    expect((await send('product.updated', [], { raw: JSON.stringify({ event: 'product.updated', data: [] }) })).httpStatus).toBe(400);
    const raw = body('product.updated', [product('p1')]);
    expect((await send('product.updated', [], { raw, headers: { 'x-webhook-event': 'category.updated' } })).httpStatus).toBe(400);
    expect((await send('product.updated', [product('p1')], { raw: body('product.updated', [product('p1')], { storeId: 'another-store' }) })).httpStatus).toBe(403);
  });

});

describe('product.updated', () => {
  it('creates a new product with price, total stock and branch stock', async () => {
    const { send, rows } = setup();
    const result = await send('product.updated', [product('p1')]);
    expect(result).toMatchObject({ httpStatus: 200, body: { received: true, status: 'PROCESSED' } });
    expect(rows('product')).toEqual([expect.objectContaining({ erpExternalId: 'p1', regularPrice: 109, erpPrice: 109, status: 'ACTIVE', nameAr: 'كريم مرطب' })]);
    expect(rows('inventory')[0]).toMatchObject({ erpAvailable: 12, reservedQuantity: 0 });
    expect(rows('productBranchStock')[0]).toMatchObject({ branchId: 'local-b1', erpAvailable: 12 });
    expect(rows('erpWebhookEvent')[0]).toMatchObject({ eventType: 'product.updated', status: 'PROCESSED', storeId: 'conn-42', entityIds: ['p1'] });
  });

  it('updates an existing product (price, stock, branch stock) and keeps local enrichment and reservations', async () => {
    const { send, rows } = setup();
    await send('product.updated', [product('p1')]);
    const p = rows('product')[0]!;
    Object.assign(p, { howToUse: 'Apply twice daily', ingredients: 'Aqua, Glycerin', keyIngredient: 'Niacinamide', isFeatured: true, shortDescription: 'Local copy' });
    rows('inventory')[0]!.reservedQuantity = 3;
    await send('product.updated', [product('p1', { price: 99, available: 7, branches: [{ branchId: 'b1', available: 7 }], updatedAt: T1 })]);
    expect(rows('product')).toHaveLength(1);
    expect(rows('product')[0]).toMatchObject({
      regularPrice: 99, howToUse: 'Apply twice daily', ingredients: 'Aqua, Glycerin', keyIngredient: 'Niacinamide', isFeatured: true, shortDescription: 'Local copy',
    });
    expect(rows('inventory')[0]).toMatchObject({ erpAvailable: 7, reservedQuantity: 3 });
    expect(rows('productBranchStock')).toEqual([expect.objectContaining({ erpAvailable: 7 })]);
  });

  it('suspends a product on active:false and makes it available again on active:true (never deleted)', async () => {
    const { send, rows } = setup();
    await send('product.updated', [product('p1')]);
    await send('product.updated', [product('p1', { active: false, updatedAt: T1 })]);
    expect(rows('product')[0]).toMatchObject({ status: 'ARCHIVED' });
    await send('product.updated', [product('p1', { active: true, updatedAt: '2026-11-08T12:00:00.000Z' })]);
    expect(rows('product')).toHaveLength(1);
    expect(rows('product')[0]).toMatchObject({ status: 'ACTIVE' });
  });

  it('answers a re-delivered identical notification as a duplicate without applying it again', async () => {
    const { service, rows } = setup();
    const raw = body('product.updated', [product('p1')]);
    await service.handle(Buffer.from(raw), headersFor(raw, 'product.updated'));
    rows('inventory')[0]!.erpAvailable = 5; // changed locally in between
    const again = await service.handle(Buffer.from(raw), headersFor(raw, 'product.updated'));
    expect(again).toMatchObject({ httpStatus: 200, body: { received: true, status: 'PROCESSED', duplicate: true } });
    expect(rows('inventory')[0]!.erpAvailable).toBe(5);
    expect(rows('erpWebhookEvent')).toHaveLength(1);
  });

  it('ignores an out-of-order (older) product notification', async () => {
    const { send, rows } = setup();
    await send('product.updated', [product('p1', { price: 120, updatedAt: T1 })]);
    await send('product.updated', [product('p1', { price: 80, updatedAt: T0 })]);
    expect(rows('product')[0]).toMatchObject({ regularPrice: 120 });
  });

  it('applies valid records, reports invalid ones as FAILED, and re-processes the same body on re-delivery', async () => {
    const { service, rows } = setup();
    const raw = body('product.updated', [product('p1'), { id: 'bad', price: 'free' }]);
    const first = await service.handle(Buffer.from(raw), headersFor(raw, 'product.updated'));
    expect(first).toMatchObject({ httpStatus: 200, body: { received: true, status: 'FAILED' } });
    expect(rows('product')).toHaveLength(1);
    expect(rows('erpWebhookEvent')[0]).toMatchObject({ status: 'FAILED', error: expect.stringContaining('invalid product') });
    const retry = await service.handle(Buffer.from(raw), headersFor(raw, 'product.updated'));
    expect(retry.body.duplicate).toBeUndefined();
    expect(rows('erpWebhookEvent')[0]).toMatchObject({ attempts: 2 });
    expect(rows('product')).toHaveLength(1);
  });

  it('records a processing failure (500), rolls the batch back and processes the re-delivery', async () => {
    const { service, rows, db } = setup();
    db.failNext('productImage', 'deleteMany', new Error('deadlock'));
    const raw = body('product.updated', [product('p1')]);
    const failed = await service.handle(Buffer.from(raw), headersFor(raw, 'product.updated'));
    expect(failed.httpStatus).toBe(500);
    expect(rows('product')).toHaveLength(0);
    expect(rows('erpWebhookEvent')[0]).toMatchObject({ status: 'FAILED', error: 'deadlock' });
    expect((await service.handle(Buffer.from(raw), headersFor(raw, 'product.updated'))).body.status).toBe('PROCESSED');
    expect(rows('product')).toHaveLength(1);
  });
});

describe('stock.updated', () => {
  const stock = (id: string, over: Record<string, unknown> = {}) =>
    ({ id, sku: null, price: 109, available: 11, branches: [{ branchId: 'b1', available: 11 }], active: true, ...over });
  const at = (iso: string, event: string, data: unknown[]) => JSON.stringify({ event, storeId: CONFIG.connectionId, sentAt: iso, data });

  it('applies the documented stock change (12 -> 11) without a product.updated: total, branch stock and price SET', async () => {
    const { send, rows, service } = setup();
    await send('product.updated', [product('p1', { available: 12, branches: [{ branchId: 'b1', available: 12 }] })]);
    rows('inventory')[0]!.reservedQuantity = 2;
    const raw = at('2030-01-01T00:00:00.000Z', 'stock.updated', [stock('p1', { price: 99 })]);
    const result = await service.handle(Buffer.from(raw), headersFor(raw, 'stock.updated'));
    expect(result).toMatchObject({ httpStatus: 200, body: { received: true, status: 'PROCESSED' } });
    expect(rows('inventory')[0]).toMatchObject({ erpAvailable: 11, reservedQuantity: 2 });
    expect(rows('productBranchStock')[0]).toMatchObject({ erpAvailable: 11 });
    expect(rows('product')[0]).toMatchObject({ regularPrice: 99, erpPrice: 99 });
    expect(rows('erpWebhookEvent').find((e) => e.eventType === 'stock.updated')).toMatchObject({ status: 'PROCESSED' });
  });

  it('skips a delivery older than the last stock write and counts unknown products', async () => {
    const { service, rows, send } = setup();
    await send('product.updated', [product('p1')]);
    const newer = at('2030-01-02T00:00:00.000Z', 'stock.updated', [stock('p1', { available: 5, branches: [{ branchId: 'b1', available: 5 }] })]);
    await service.handle(Buffer.from(newer), headersFor(newer, 'stock.updated'));
    const older = at('2030-01-01T00:00:00.000Z', 'stock.updated', [stock('p1', { available: 9 }), stock('ghost')]);
    const result = await service.handle(Buffer.from(older), headersFor(older, 'stock.updated'));
    expect(rows('inventory')[0]).toMatchObject({ erpAvailable: 5 });
    expect(result.body.results).toEqual([expect.objectContaining({ outcome: 'APPLIED', stale: 1, unknownProducts: 1, updated: 0 })]);
  });

  it('deactivates on active:false but never reactivates, and never deletes', async () => {
    const { service, rows, send } = setup();
    await send('product.updated', [product('p1')]);
    const off = at('2030-01-01T00:00:00.000Z', 'stock.updated', [stock('p1', { active: false })]);
    await service.handle(Buffer.from(off), headersFor(off, 'stock.updated'));
    expect(rows('product')[0]).toMatchObject({ status: 'ARCHIVED' });
    const on = at('2030-01-02T00:00:00.000Z', 'stock.updated', [stock('p1', { active: true })]);
    await service.handle(Buffer.from(on), headersFor(on, 'stock.updated'));
    expect(rows('product')).toHaveLength(1);
    expect(rows('product')[0]).toMatchObject({ status: 'ARCHIVED' });
  });

  it('reports invalid records and answers duplicates without re-applying', async () => {
    const { service, rows, send } = setup();
    await send('product.updated', [product('p1')]);
    const raw = at('2030-01-01T00:00:00.000Z', 'stock.updated', [stock('p1', { available: 4 }), { id: 'bad', available: 'many' }]);
    expect((await service.handle(Buffer.from(raw), headersFor(raw, 'stock.updated'))).body).toMatchObject({ status: 'FAILED' });
    expect(rows('inventory')[0]).toMatchObject({ erpAvailable: 4 });
    const clean = at('2030-01-03T00:00:00.000Z', 'stock.updated', [stock('p1', { available: 3 })]);
    await service.handle(Buffer.from(clean), headersFor(clean, 'stock.updated'));
    rows('inventory')[0]!.erpAvailable = 7;
    expect((await service.handle(Buffer.from(clean), headersFor(clean, 'stock.updated'))).body).toMatchObject({ duplicate: true });
    expect(rows('inventory')[0]!.erpAvailable).toBe(7);
  });
});

describe('category.updated (the WHOLE list)', () => {
  it('creates new categories, updates existing ones and maps the parent hierarchy', async () => {
    const { send, rows } = setup();
    await send('category.updated', [category('root'), category('child', { parentId: 'root' })]);
    const get = (id: string) => rows('category').find((c) => c.erpExternalId === id)!;
    expect(get('child').parentId).toBe(get('root').id);
    await send('category.updated', [category('root', { nameEn: 'Skin care' }), category('child', { parentId: 'root' }), category('new')]);
    expect(rows('category')).toHaveLength(3);
    expect(get('root')).toMatchObject({ name: 'Skin care', nameEn: 'Skin care' });
  });

  it('suspends inactive or removed categories and restores them when they come back (never deleted)', async () => {
    const { send, rows } = setup();
    await send('category.updated', [category('a'), category('b')]);
    await send('category.updated', [category('a', { active: false })]); // b missing from the whole list
    const get = (id: string) => rows('category').find((c) => c.erpExternalId === id)!;
    expect(get('a').isActive).toBe(false);
    expect(get('b').isActive).toBe(false);
    await send('category.updated', [category('a', { active: true }), category('b')]);
    expect([get('a').isActive, get('b').isActive]).toEqual([true, true]);
    expect(rows('category')).toHaveLength(2);
  });

  it('refuses an empty list instead of deactivating every category', async () => {
    const { send, rows } = setup();
    await send('category.updated', [category('a')]);
    const result = await send('category.updated', []);
    expect(result.body).toMatchObject({ status: 'FAILED' });
    expect(rows('category')[0]).toMatchObject({ isActive: true });
  });

  it('answers a duplicate delivery without applying it again', async () => {
    const { service, rows } = setup();
    const raw = body('category.updated', [category('a')]);
    await service.handle(Buffer.from(raw), headersFor(raw, 'category.updated'));
    rows('category')[0]!.isActive = false;
    const again = await service.handle(Buffer.from(raw), headersFor(raw, 'category.updated'));
    expect(again.body).toMatchObject({ duplicate: true });
    expect(rows('category')[0]!.isActive).toBe(false);
  });
});

describe('HTTP endpoint', () => {
  it('is mounted at /integrations/inbuco/notifications and verifies the signature over the exact raw bytes', async () => {
    const db = createFakeErpPrisma();
    const app = createApp({ config: env, appInfo, prisma: db.prisma, erpSource: {} as InbucoCatalogSource, notificationConfig: CONFIG });
    // Formatting that JSON.parse would normalise: the signature must be computed on these bytes.
    const raw = `{ "event": "category.updated",  "storeId": "conn-42", "sentAt": "2026-11-08T10:01:00.000Z",\n "data": [${JSON.stringify(category('a'))}] }`;
    const res = await request(app).post('/api/integrations/inbuco/notifications').set(headersFor(raw, 'category.updated')).send(raw);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ received: true, status: 'PROCESSED' });
    expect(db.tables.category).toHaveLength(1);
    const unauthorized = await request(app).post('/api/v1/integrations/inbuco/notifications')
      .set({ ...headersFor(raw, 'category.updated'), 'x-api-key': 'wrong' }).send(raw);
    expect(unauthorized.status).toBe(401);
    expect(JSON.stringify(unauthorized.body)).not.toContain(CONFIG.webhookSecret);
  });
});
