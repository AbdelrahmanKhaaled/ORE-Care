import { z } from 'zod';

import { AppError } from '../../common/errors/AppError.js';
import type { OrderDetail } from '../orders/orders.repository.js';
import type { ProviderHttp } from './provider-http.js';

const productSchema = z.object({
  id: z.string().min(1).max(191), sku: z.string().min(1).max(64),
  nameAr: z.string().min(1).max(200), nameEn: z.string().max(200).nullable(),
  descriptionAr: z.string().nullable(), descriptionEn: z.string().nullable(),
  brand: z.string().min(1).max(100), categoryId: z.string().nullable(),
  imageUrl: z.string().nullable(), price: z.number().nonnegative(), currency: z.string().length(3),
  pricesIncludeVat: z.boolean(), vatRate: z.number().nonnegative(), available: z.number().int().nonnegative(),
  active: z.boolean(), updatedAt: z.iso.datetime({ offset: true }),
});
const productPageSchema = z.object({
  data: z.array(productSchema), page: z.number().int().positive(), pageSize: z.number().int().min(1).max(200),
  total: z.number().int().nonnegative(), serverTime: z.iso.datetime({ offset: true }),
});
export type InbucoProduct = z.infer<typeof productSchema>;
export type InbucoProductPage = z.infer<typeof productPageSchema>;

export interface ErpOrderGateway {
  submitOrder(order: OrderDetail): Promise<void>;
}

export class InbucoClient implements ErpOrderGateway {
  constructor(private readonly http: ProviderHttp, private readonly connectionId?: string,
    private readonly orderHttp: ProviderHttp = http) {}

  async products(page: number, updatedSince?: string): Promise<InbucoProductPage> {
    const query = new URLSearchParams({ page: String(page), pageSize: '100' });
    if (updatedSince) query.set('updatedSince', updatedSince);
    const result = productPageSchema.safeParse(await this.http.request(`/storefront/products?${query}`));
    if (!result.success) throw AppError.serviceUnavailable('Inbuco product response does not match the supplied contract');
    if (result.data.page !== page) throw AppError.serviceUnavailable('Inbuco returned the wrong product page');
    return result.data;
  }

  /** Raw reads only: supplied guide has no category or stock response schema. */
  categories(updatedSince?: string): Promise<unknown> {
    return this.http.request(`/storefront/categories${updatedSince ? `?updatedSince=${encodeURIComponent(updatedSince)}` : ''}`);
  }
  stock(page = 1): Promise<unknown> {
    return this.http.request(`/storefront/stock?page=${page}&pageSize=100`);
  }

  async submitOrder(order: OrderDetail): Promise<void> {
    if (!this.connectionId) throw AppError.serviceUnavailable('Inbuco connection ID is not configured');
    // The supplied contract documents only "paid". Never report an unpaid COD order as paid.
    if (order.payments[0]?.status !== 'PAID') {
      throw AppError.serviceUnavailable('Inbuco cash-on-delivery status mapping is not documented; confirmation requires the provider contract');
    }
    const response = await this.orderHttp.request(`/ecommerce/webhooks/${encodeURIComponent(this.connectionId)}`, 'POST', {
      event: 'order.created',
      order: {
        id: order.id, number: order.orderNumber, status: 'paid', currency: order.currency,
        total: Number(order.totalAmount),
        customer: { name: order.customerName, phone: order.customerPhone, email: order.user?.email ?? null },
        items: order.items.map((item) => ({
          ...(item.product?.erpExternalId && { product_id: item.product.erpExternalId }),
          sku: item.sku, name: item.productName, quantity: item.quantity, price: Number(item.unitPrice),
        })),
        shipping: Number(order.deliveryFee),
        discount: Number(order.discountAmount) + Number(order.loyaltyDiscountAmount),
        created_at: order.placedAt.toISOString(),
      },
    });
    const accepted = z.object({ received: z.literal(true), ignored: z.unknown().optional() }).safeParse(response);
    if (!accepted.success || accepted.data.ignored !== undefined) {
      throw AppError.serviceUnavailable('Inbuco did not accept the order (received/ignored response)', { outcome: 'FAILED' });
    }
  }
}
