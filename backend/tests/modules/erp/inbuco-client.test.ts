import { describe, expect, it, vi } from 'vitest';

import { ProviderHttp } from '@/modules/integrations/provider-http.js';
import { InbucoCatalogClient } from '@/modules/erp/inbuco.client.js';

const T = '2026-11-08T10:00:00.000Z';
const productRow = (id: string, over: Record<string, unknown> = {}) => ({
  id, sku: `S-${id}`, barcode: null, nameAr: 'منتج', nameEn: 'Product', descriptionAr: null, descriptionEn: null, brand: 'B',
  categoryId: null, imageUrl: null, price: 10, currency: 'SAR', pricesIncludeVat: true, vatRate: 15, available: 1,
  branches: [{ branchId: 'b1', available: 1 }], active: true, updatedAt: T, ...over,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function setup(handler: (url: URL, call: number) => Response | Promise<Response>) {
  let call = 0;
  const transport = vi.fn(async (input: string | URL | Request) => handler(new URL(String(input)), (call += 1)));
  const http = new ProviderHttp('Inbuco', 'https://erp.invalid/api/v1', { 'x-api-key': 'secret-key' }, transport as unknown as typeof fetch);
  const sleep = vi.fn(async () => undefined);
  return { transport, client: new InbucoCatalogClient(http, { sleep, retryDelayMs: 1 }), sleep };
}

describe('InbucoCatalogClient', () => {
  it('sends the API key and reads the store', async () => {
    const { client, transport } = setup(() => json({ id: 's1', name: 'Shop', currency: 'SAR', pricesIncludeVat: true }));
    await expect(client.store()).resolves.toMatchObject({ id: 's1', pricesIncludeVat: true });
    const [, init] = transport.mock.calls[0] as unknown as [unknown, { headers: Record<string, string> }];
    expect(init.headers['x-api-key']).toBe('secret-key');
  });

  it('follows every product page and returns the FIRST page serverTime as the checkpoint', async () => {
    const all = [productRow('1'), productRow('2'), productRow('3'), productRow('4'), productRow('5')];
    const { client, transport } = setup((url) => {
      const page = Number(url.searchParams.get('page'));
      expect(url.searchParams.get('pageSize')).toBe('100');
      return json({ data: all.slice((page - 1) * 2, page * 2), page, pageSize: 2, total: 5, serverTime: `2026-11-08T10:0${page}:00.000Z` });
    });
    const result = await client.products();
    expect(result.items.map((p) => p.id)).toEqual(['1', '2', '3', '4', '5']);
    expect(transport).toHaveBeenCalledTimes(3);
    expect(result.firstServerTime).toBe('2026-11-08T10:01:00.000Z');
  });

  it('passes updatedSince and stops when a server without page echo ignores paging', async () => {
    const { client, transport } = setup((url) => {
      expect(url.searchParams.get('updatedSince')).toBe(T);
      return json({ data: [productRow('1')], total: 99, serverTime: T });
    });
    const result = await client.products(T);
    expect(result.items).toHaveLength(1);
    expect(transport.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('skips invalid records, reports them, and still lists their ids as seen', async () => {
    const { client } = setup(() => json({ data: [productRow('1'), productRow('2', { price: 'free' }), productRow('3', { nameAr: null, nameEn: null })], page: 1, pageSize: 100, total: 3, serverTime: T }));
    const result = await client.products();
    expect(result.items.map((p) => p.id)).toEqual(['1']);
    expect(result.invalid.map((i) => i.id)).toEqual(['2', '3']);
    expect([...result.seenIds]).toEqual(['1', '2', '3']);
  });

  it('accepts optional fields missing or null (nullable descriptions/image, no branches array)', async () => {
    const minimal = { id: '1', nameAr: 'منتج', price: 5, available: 0, active: true, updatedAt: T, sku: null, brand: '', imageUrl: null };
    const { client } = setup(() => json({ data: [minimal], page: 1, pageSize: 100, total: 1, serverTime: T }));
    const result = await client.products();
    expect(result.items[0]).toMatchObject({ id: '1', sku: null, brand: null, branches: [], imageUrl: null });
  });

  it('clamps negative stock to zero', async () => {
    const { client } = setup(() => json({ data: [{ id: '1', sku: null, price: 1, available: -3, branches: [{ branchId: 'b', available: -1 }], active: true }], page: 1, pageSize: 200, total: 1, serverTime: T }));
    const result = await client.stock();
    expect(result.items[0]).toMatchObject({ available: 0, branches: [{ branchId: 'b', available: 0 }] });
  });

  it('reads branches (an unpaged array) and validates each record', async () => {
    const { client } = setup(() => json([{ id: 'b1', code: 'BR-01', nameAr: 'فرع', nameEn: 'Main', isDefault: true, latitude: 24.7, longitude: 46.6 }, { id: 'b2' }]));
    const result = await client.branches();
    expect(result.items.map((b) => b.id)).toEqual(['b1']);
    expect(result.invalid).toHaveLength(1);
  });

  it('retries transient failures with backoff and then succeeds', async () => {
    const { client, sleep } = setup((_url, call) => (call < 3 ? json({}, 503) : json({ id: 's1', name: 'Shop', currency: 'SAR', pricesIncludeVat: false })));
    await expect(client.store()).resolves.toMatchObject({ id: 's1' });
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('gives up after the maximum number of attempts and never retries client errors', async () => {
    const server = setup(() => json({}, 502));
    await expect(server.client.store()).rejects.toThrow('HTTP 502');
    expect(server.transport).toHaveBeenCalledTimes(3);
    const client4xx = setup(() => json({ message: 'bad key secret-key' }, 401));
    await expect(client4xx.client.store()).rejects.toThrow('HTTP 401');
    expect(client4xx.transport).toHaveBeenCalledTimes(1);
  });

  it('rejects a malformed envelope or a wrong page, and does not leak the API key in errors', async () => {
    await expect(setup(() => json({ nope: true })).client.products()).rejects.toThrow('does not match the contract');
    await expect(setup(() => json({ data: [], page: 2, pageSize: 100, total: 0, serverTime: T })).client.products()).rejects.toThrow('wrong page');
    const failure = await setup(() => json({}, 500)).client.store().catch((e: Error) => e);
    expect(JSON.stringify(failure) + (failure as Error).message).not.toContain('secret-key');
  });
});
