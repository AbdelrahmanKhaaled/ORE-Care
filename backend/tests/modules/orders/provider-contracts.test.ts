import { describe, expect, it, vi } from 'vitest';
import { InbucoClient } from '@/modules/integrations/inbuco.client.js';
import { LogestechsClient } from '@/modules/integrations/logestechs.client.js';
import { ProviderHttp } from '@/modules/integrations/provider-http.js';
import type { OrderDetail } from '@/modules/orders/orders.repository.js';

const order = {
  id: 'persistent-order-id', orderNumber: 'ORE-123', currency: 'SAR', totalAmount: '102.50',
  customerName: 'Customer', customerPhone: '+966500000000', user: { email: 'test@example.com' },
  items: [{ sku: 'SKU-1', productName: 'Product', quantity: 2, unitPrice: '50', product: { erpExternalId: 'inbuco-123' } }],
  deliveryFee: '5', discountAmount: '1.5', loyaltyDiscountAmount: '1', placedAt: new Date('2026-11-04T10:00:00Z'),
  payments: [{ status: 'PAID' }],
} as unknown as OrderDetail;

function setup(body: unknown = { received: true }, status = 200) {
  const transport = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body), { status }));
  const http = new ProviderHttp('Inbuco', 'https://provider.invalid/api/v1', { 'x-webhook-token': 'private-secret' }, transport);
  const storefront = new ProviderHttp('Inbuco', 'https://provider.invalid/api/v1', { 'x-api-key': 'store-key' }, transport);
  return { transport, client: new InbucoClient(storefront, 'connection-id', http) };
}

describe('Documented provider contracts', () => {
  it('sends order.created outbound using stable ERP IDs, the same order ID and backend credentials', async () => {
    const { client, transport } = setup(); await client.submitOrder(order);
    const [url, options] = transport.mock.calls[0]!;
    expect(url).toBe('https://provider.invalid/api/v1/ecommerce/webhooks/connection-id');
    const payload = JSON.parse(options!.body as string);
    expect(payload.order).toMatchObject({ id: order.id, shipping: 5, discount: 2.5, total: 102.5 });
    expect(payload.order.items[0]).toMatchObject({ product_id: 'inbuco-123', sku: 'SKU-1', price: 50, quantity: 2 });
    expect(options?.redirect).toBe('error');
    expect(options?.headers).toMatchObject({ 'x-webhook-token': 'private-secret' });
    expect(options?.headers).not.toHaveProperty('x-api-key');
  });

  it.each([{ received: false }, { received: true, ignored: 'invalid signature' }, {}])(
    'does not mistake HTTP 200 for ERP acceptance: %j', async (response) => {
      await expect(setup(response).client.submitOrder(order)).rejects.toThrow('did not accept');
    },
  );

  it('refuses to fabricate a COD payment status', async () => {
    const { client, transport } = setup();
    await expect(client.submitOrder({ ...order, payments: [{ ...order.payments[0]!, status: 'PENDING' }] })).rejects.toThrow('cash-on-delivery');
    expect(transport).not.toHaveBeenCalled();
  });

  it('reports provider HTTP errors without echoing secrets or response bodies', async () => {
    const { client } = setup({ credential: 'private-secret' }, 403);
    const error = await client.submitOrder(order).catch((value: Error) => value);
    expect(JSON.stringify(error)).not.toContain('private-secret'); expect((error as Error).message).toContain('403');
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
    await expect(client.calculateCost()).rejects.toThrow('missing');
    await expect(client.createShipment()).rejects.toThrow('idempotency');
  });
});
