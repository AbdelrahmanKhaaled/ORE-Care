import { describe, expect, it, vi } from 'vitest';
import { InbucoClient } from '@/modules/integrations/inbuco.client.js';
import type { InbucoOrderCreatedPayload } from '@/modules/integrations/inbuco.order-payload.js';
import { LogestechsClient } from '@/modules/integrations/logestechs.client.js';
import { ProviderHttp } from '@/modules/integrations/provider-http.js';

const payload: InbucoOrderCreatedPayload = {
  event: 'order.created',
  order: {
    id: 'persistent-order-id', number: 'ORE-123', status: 'paid', currency: 'SAR', total: 102.5,
    customer: { name: 'Customer', email: 'test@example.com', phone: '+966500000000' },
    items: [{ product_id: 'inbuco-123', sku: 'SKU-1', name: 'Product', quantity: 2, price: 50 }],
    shipping: 5, discount: 2.5, order_type: 'delivery', branch_id: 'inbuco-branch', payment_method: 'online',
    payment_status: 'paid', created_at: '2026-11-04T10:00:00.000Z',
  },
};

function setup(body: unknown = { received: true, status: 'PROCESSED' }, status = 200) {
  const transport = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body), { status }));
  const http = new ProviderHttp('Inbuco', 'https://provider.invalid/api/v1', { 'x-webhook-token': 'private-secret' }, transport);
  const storefront = new ProviderHttp('Inbuco', 'https://provider.invalid/api/v1', { 'x-api-key': 'store-key' }, transport);
  return { transport, client: new InbucoClient(storefront, 'connection-id', http) };
}

describe('Documented provider contracts', () => {
  it('sends order.created to the documented webhook with the webhook token, never the storefront key', async () => {
    const { client, transport } = setup();
    await expect(client.submitOrder(payload)).resolves.toEqual({ providerStatus: 'PROCESSED' });
    const [url, options] = transport.mock.calls[0]!;
    expect(url).toBe('https://provider.invalid/api/v1/ecommerce/webhooks/connection-id');
    expect(options?.method).toBe('POST');
    expect(JSON.parse(options!.body as string)).toEqual(payload);
    expect(options?.redirect).toBe('error');
    expect(options?.headers).toMatchObject({ 'x-webhook-token': 'private-secret' });
    expect(options?.headers).not.toHaveProperty('x-api-key');
  });

  it.each([
    [{ received: false }, 'FAILED'],
    [{ received: true, ignored: 'invalid signature' }, 'FAILED'],
    [{ received: true, status: 'FAILED', reason: 'branch is not one of this store' }, 'FAILED'],
    [{ received: true }, 'UNKNOWN'],
    [{ received: true, status: 'QUEUED' }, 'UNKNOWN'],
    [{}, 'UNKNOWN'],
  ])('does not mistake HTTP 200 for ERP acceptance: %j -> %s', async (response, outcome) => {
    const error = await setup(response).client.submitOrder(payload).catch((value: unknown) => value);
    expect(error).toMatchObject({ statusCode: 503, details: expect.objectContaining({ outcome }) });
  });

  it('reports provider HTTP errors without echoing secrets or response bodies', async () => {
    const { client } = setup({ credential: 'private-secret' }, 403);
    const error = await client.submitOrder(payload).catch((value: Error) => value);
    expect(JSON.stringify(error)).not.toContain('private-secret'); expect((error as Error).message).toContain('403');
  });

  it('refuses to send without a configured connection id', async () => {
    const transport = vi.fn<typeof fetch>();
    const http = new ProviderHttp('Inbuco', 'https://provider.invalid/api/v1', { 'x-webhook-token': 'secret' }, transport);
    await expect(new InbucoClient(http, '  ', http).submitOrder(payload)).rejects.toThrow('connection ID');
    expect(transport).not.toHaveBeenCalled();
  });

  it('uses paginated products and validates the documented response', async () => {
    const { client, transport } = setup({ data: [], page: 1, pageSize: 100, total: 0, serverTime: '2026-11-04T10:00:00Z' });
    expect((await client.products(1, '2026-11-03T10:00:00Z')).total).toBe(0);
    expect(String(transport.mock.calls[0]![0])).toContain('updatedSince=2026-11-03T10%3A00%3A00Z');
    expect(transport.mock.calls[0]![1]?.headers).toMatchObject({ 'x-api-key': 'store-key' });
    expect(transport.mock.calls[0]![1]?.headers).not.toHaveProperty('x-webhook-token');
    await expect(setup({ products: [] }).client.products(1)).rejects.toThrow('contract');
  });

  it('uses the documented Logestechs return query with exactly one original package identifier', async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
    const client = new LogestechsClient(new ProviderHttp('Logestechs', 'https://shipping.invalid', { 'X-API-Key': 'secret' }, transport));
    await client.returnPackage({ barcode: 'original barcode' });
    expect(transport.mock.calls[0]![0]).toBe('https://shipping.invalid/secure/integration/packages/return?barcode=original+barcode');
    expect(transport.mock.calls[0]![1]?.method).toBe('PUT');
    await expect(client.createShipment()).rejects.toThrow('idempotency');
  });
});
