import { z } from 'zod';

import { AppError } from '../../common/errors/AppError.js';
import type { InbucoOrderCreatedPayload } from './inbuco.order-payload.js';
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

/** The INBUCO answer to an order.created submission (documented: PROCESSED = taken, FAILED + reason = not taken). */
export interface ErpSubmissionResult {
  providerStatus: string;
}

export interface ErpOrderGateway {
  submitOrder(payload: InbucoOrderCreatedPayload): Promise<ErpSubmissionResult>;
  /** Outgoing order.cancelled for an order INBUCO accepted. Optional so read-only test doubles stay valid. */
  submitCancellation?(orderId: string): Promise<ErpSubmissionResult>;
}

const submissionResponseSchema = z.object({
  received: z.boolean(),
  status: z.string().max(40).optional(),
  reason: z.unknown().optional(),
  ignored: z.unknown().optional(),
});

const bounded = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 300) : undefined);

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

  /**
   * POST /ecommerce/webhooks/{connectionId} with the documented x-webhook-token. HTTP 200 alone is NOT success:
   *  - { received: true, status: "PROCESSED" }        -> accepted
   *  - { received: true, status: "FAILED", reason }    -> rejected (outcome FAILED, reason shown to the admin)
   *  - received false / an "ignored" marker            -> rejected (outcome FAILED)
   *  - anything else (unknown status, malformed body)  -> outcome UNKNOWN: INBUCO may or may not have taken it
   * Transport errors come from ProviderHttp: 4xx = FAILED, 5xx/timeout/network/invalid JSON = UNKNOWN. Never retried
   * automatically; a retry is a new admin confirmation that resends the SAME order id and number.
   */
  async submitOrder(payload: InbucoOrderCreatedPayload): Promise<ErpSubmissionResult> {
    return this.send(payload, 'order');
  }

  /**
   * Documented outgoing order.cancelled: `{ event: "order.cancelled", order: { id } }` to the same webhook, same
   * authentication and the same answer handling as order.created (only PROCESSED means INBUCO cancelled it).
   */
  async submitCancellation(orderId: string): Promise<ErpSubmissionResult> {
    return this.send({ event: 'order.cancelled', order: { id: orderId } }, 'cancellation');
  }

  private async send(body: unknown, subject: 'order' | 'cancellation'): Promise<ErpSubmissionResult> {
    if (!this.connectionId?.trim()) throw AppError.serviceUnavailable('Inbuco connection ID is not configured', { outcome: 'FAILED' });
    const response = await this.orderHttp.request(`/ecommerce/webhooks/${encodeURIComponent(this.connectionId.trim())}`, 'POST', body);
    const parsed = submissionResponseSchema.safeParse(response);
    if (!parsed.success) {
      throw AppError.serviceUnavailable(`Inbuco returned an unrecognised response; it is unknown whether the ${subject} was taken`, { outcome: 'UNKNOWN' });
    }
    const { received, status, reason, ignored } = parsed.data;
    if (!received) throw AppError.serviceUnavailable(`Inbuco did not receive the ${subject}`, { outcome: 'FAILED', providerStatus: status ?? null });
    if (ignored !== undefined) {
      throw AppError.serviceUnavailable(`Inbuco ignored the ${subject}${bounded(ignored) ? `: ${bounded(ignored)}` : ''}`, { outcome: 'FAILED', providerStatus: 'IGNORED' });
    }
    if (status === 'PROCESSED') return { providerStatus: status };
    if (status === 'FAILED') {
      const why = bounded(reason);
      throw AppError.serviceUnavailable(`Inbuco did not take the ${subject}${why ? `: ${why}` : ''}`, { outcome: 'FAILED', providerStatus: status, ...(why && { providerReason: why }) });
    }
    throw AppError.serviceUnavailable(`Inbuco returned an unknown result (${status ?? 'no status'}); it is unknown whether the ${subject} was taken`,
      { outcome: 'UNKNOWN', providerStatus: status ?? null });
  }
}
