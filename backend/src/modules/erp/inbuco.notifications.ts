import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

import { z } from 'zod';

import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { ErpWebhookStatus } from '../../generated/prisma/enums.js';
import type { OrderEventBus } from '../orders/order-events.js';
import type { ErpOrderEventOutcome, ErpOrderNotification } from '../orders/orders.service.js';
import type { ErpSyncService } from './inbuco.sync.js';
import {
  categorySchema,
  productSchema,
  stockItemSchema,
  type InbucoCategory,
  type InbucoProduct,
  type InbucoStockItem,
} from './inbuco.types.js';

/**
 * INBUCO notifications ("3. Notifications <- INBUCO" in docs/integrations/inbuco.postman_collection.json).
 *
 * Contract (from the collection, nothing added):
 *  - INBUCO POSTs every notification to ONE address (the store's notifications URL) with JSON
 *    { event, storeId, sentAt, data: [...] } and headers x-webhook-event (= event), x-api-key (the key created for the
 *    notifications endpoint) and x-signature (= hex HMAC-SHA256 of the raw body with the webhook secret).
 *  - storeId is the connection id.
 *  - Events: product.updated, category.updated (the WHOLE list), stock.updated, order.confirmed, order.cancelled.
 * Not documented: an event id, the response INBUCO expects, and its retry policy (see docs/integrations/inbuco-phase3.md).
 */
export const NOTIFICATION_EVENTS = ['product.updated', 'category.updated', 'stock.updated', 'order.confirmed', 'order.cancelled'] as const;
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];

const envelopeSchema = z.object({
  event: z.string().min(1).max(40),
  storeId: z.string().min(1).max(191),
  sentAt: z.iso.datetime({ offset: true }),
  data: z.array(z.unknown()),
});

const orderRef = { orderId: z.string().trim().min(1).max(191), orderNumber: z.string().trim().max(30).nullable().optional() };
/** Only the invoice fields the collection documents are kept. */
const invoiceSchema = z.object({
  id: z.string().max(191).nullable().optional(),
  number: z.string().max(100).nullable().optional(),
  date: z.string().max(40).nullable().optional(),
  total: z.number().nullable().optional(),
  vatAmount: z.number().nullable().optional(),
  qrCode: z.string().max(4000).nullable().optional(),
});
const orderConfirmedSchema = z.object({ ...orderRef, branchId: z.string().max(191).nullable().optional(), invoice: invoiceSchema.nullable().optional() });
const orderCancelledSchema = z.object({ ...orderRef, reason: z.string().max(1000).nullable().optional() });

export interface NotificationConfig {
  /** INBUCO_NOTIFY_KEY: the key created for the notifications endpoint (x-api-key). */
  notifyKey?: string;
  /** INBUCO_WEBHOOK_SECRET: HMAC key of x-signature. */
  webhookSecret?: string;
  /** INBUCO_CONNECTION_ID: expected storeId. */
  connectionId?: string;
}

export function notificationConfigFromEnv(source: NodeJS.ProcessEnv = process.env): NotificationConfig {
  const read = (key: string) => source[key]?.trim() || undefined;
  return { notifyKey: read('INBUCO_NOTIFY_KEY'), webhookSecret: read('INBUCO_WEBHOOK_SECRET'), connectionId: read('INBUCO_CONNECTION_ID') };
}

export interface OrderNotificationTarget {
  applyErpConfirmation(input: ErpOrderNotification & { branchId?: string | null; invoice?: Prisma.InputJsonValue | null }): Promise<ErpOrderEventOutcome>;
  applyErpCancellation(input: ErpOrderNotification & { reason?: string | null }): Promise<ErpOrderEventOutcome>;
}

export interface NotificationResponse {
  httpStatus: number;
  body: Record<string, unknown>;
}

interface ItemResult {
  id: string | null;
  outcome: string;
  reason?: string;
  [key: string]: unknown;
}

const IN_PROGRESS_MS = 5 * 60 * 1000;
const header = (headers: Record<string, string | string[] | undefined>, name: string) => {
  const value = headers[name];
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? '';
};
const safeEqual = (a: string, b: string) => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};
const bounded = (value: string) => value.replace(/\s+/g, ' ').trim().slice(0, 900);

export class InbucoNotificationService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly sync: Pick<ErpSyncService, 'applyProductNotification' | 'applyCategoryList' | 'applyStockNotification'>,
    private readonly orders: OrderNotificationTarget,
    private readonly events: OrderEventBus,
    private readonly config: NotificationConfig = notificationConfigFromEnv(),
  ) {}

  /** Authenticates, validates, de-duplicates, applies and records one notification delivery. */
  async handle(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): Promise<NotificationResponse> {
    const { notifyKey, webhookSecret, connectionId } = this.config;
    if (!notifyKey || !webhookSecret || !connectionId) {
      logger.error('INBUCO notification rejected: INBUCO_NOTIFY_KEY, INBUCO_WEBHOOK_SECRET or INBUCO_CONNECTION_ID is not configured');
      return { httpStatus: 503, body: { received: false, error: 'Notifications are not configured' } };
    }
    // Both documented credentials: the notifications key and the body signature. Compared in constant time.
    const signature = header(headers, 'x-signature').toLowerCase();
    const expected = createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
    if (!safeEqual(header(headers, 'x-api-key'), notifyKey) || !safeEqual(signature, expected)) {
      logger.warn('INBUCO notification rejected: invalid x-api-key or x-signature');
      return { httpStatus: 401, body: { received: false, error: 'Invalid notification credentials' } };
    }

    let json: unknown;
    try {
      json = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return { httpStatus: 400, body: { received: false, error: 'Body is not valid JSON' } };
    }
    const envelope = envelopeSchema.safeParse(json);
    if (!envelope.success) return { httpStatus: 400, body: { received: false, error: 'Body does not match the notification contract' } };
    const { event, storeId, sentAt, data } = envelope.data;
    if (header(headers, 'x-webhook-event') !== event) {
      return { httpStatus: 400, body: { received: false, error: 'x-webhook-event does not match the body event' } };
    }
    if (storeId !== connectionId) {
      logger.warn(`INBUCO notification rejected: unexpected storeId for ${event}`);
      return { httpStatus: 403, body: { received: false, error: 'Unknown store' } };
    }

    const bodyHash = createHash('sha256').update(rawBody).digest('hex');
    const entityIds = data.map((item) => {
      const record = item as { id?: unknown; orderId?: unknown } | null;
      const id = record?.id ?? record?.orderId;
      return typeof id === 'string' ? id.slice(0, 191) : null;
    });
    const claim = await this.claim(bodyHash, event, storeId, new Date(sentAt), entityIds);
    if (claim.kind === 'duplicate') {
      logger.info(`INBUCO ${event} duplicate delivery (${claim.status})`);
      return { httpStatus: 200, body: { received: true, status: claim.status === ErpWebhookStatus.IGNORED ? 'IGNORED' : 'PROCESSED', duplicate: true } };
    }
    if (claim.kind === 'in-progress') return { httpStatus: 409, body: { received: true, status: 'IN_PROGRESS' } };

    try {
      const { status, results, reason } = await this.dispatch(event, data, new Date(sentAt));
      await this.prisma.erpWebhookEvent.update({
        where: { id: claim.id },
        data: { status, processedAt: new Date(), result: { items: results } as unknown as Prisma.InputJsonValue, error: reason ? bounded(reason) : null },
      });
      logger.info(`INBUCO ${event} ${status} (${results.length} record(s))`);
      const answer = status === ErpWebhookStatus.FAILED ? 'FAILED' : status === ErpWebhookStatus.IGNORED ? 'IGNORED' : 'PROCESSED';
      return { httpStatus: 200, body: { received: true, status: answer, ...(reason && { reason: bounded(reason) }), results } };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unexpected failure';
      await this.prisma.erpWebhookEvent
        .update({ where: { id: claim.id }, data: { status: ErpWebhookStatus.FAILED, processedAt: new Date(), error: bounded(message) } })
        .catch(() => logger.error(`Could not record the failed INBUCO ${event} notification`));
      logger.error(`INBUCO ${event} processing failed: ${bounded(message)}`);
      // Not applied (every write is transactional): a re-delivery of the same body is processed again.
      return { httpStatus: 500, body: { received: true, status: 'FAILED', reason: 'Processing failed; it can be delivered again' } };
    }
  }

  /** A body already PROCESSED/IGNORED is a duplicate; FAILED (or a stale RECEIVED) is processed again. */
  private async claim(bodyHash: string, eventType: string, storeId: string, sentAt: Date, entityIds: (string | null)[]) {
    const existing = await this.prisma.erpWebhookEvent.findUnique({ where: { bodyHash } });
    if (existing) {
      if (existing.status === ErpWebhookStatus.PROCESSED || existing.status === ErpWebhookStatus.IGNORED) {
        return { kind: 'duplicate' as const, status: existing.status };
      }
      if (existing.status === ErpWebhookStatus.RECEIVED && Date.now() - existing.receivedAt.getTime() < IN_PROGRESS_MS) {
        return { kind: 'in-progress' as const };
      }
      const claimed = await this.prisma.erpWebhookEvent.updateMany({
        where: { id: existing.id, status: existing.status, attempts: existing.attempts },
        data: { status: ErpWebhookStatus.RECEIVED, attempts: existing.attempts + 1, receivedAt: new Date(), error: null },
      });
      return claimed.count ? { kind: 'claimed' as const, id: existing.id } : { kind: 'in-progress' as const };
    }
    const id = generateUuidV7();
    try {
      await this.prisma.erpWebhookEvent.create({
        data: { id, eventType, storeId, sentAt, bodyHash, status: ErpWebhookStatus.RECEIVED, receivedAt: new Date(),
          entityIds: entityIds as Prisma.InputJsonValue },
      });
    } catch {
      return { kind: 'in-progress' as const }; // the same body arrived concurrently
    }
    return { kind: 'claimed' as const, id };
  }

  private async dispatch(event: string, data: unknown[], sentAt: Date): Promise<{ status: ErpWebhookStatus; results: ItemResult[]; reason?: string }> {
    switch (event as NotificationEvent) {
      case 'product.updated':
        return this.products(data);
      case 'category.updated':
        return this.categories(data);
      case 'order.confirmed':
        return this.orderEvents(data, orderConfirmedSchema, (item) => this.confirmOrder(item));
      case 'order.cancelled':
        return this.orderEvents(data, orderCancelledSchema, (item) => this.cancelOrder(item));
      case 'stock.updated':
        return this.stock(data, sentAt);
      default:
        return { status: ErpWebhookStatus.IGNORED, results: [], reason: `Event ${event} is not handled` };
    }
  }

  private async products(data: unknown[]) {
    const { valid, results } = this.validate<InbucoProduct>(data, productSchema);
    if (valid.length) {
      const summary = await this.sync.applyProductNotification(valid);
      results.push({ id: null, outcome: 'APPLIED', ...summary });
    }
    const invalid = results.filter((r) => r.outcome === 'INVALID').length;
    return invalid
      ? { status: ErpWebhookStatus.FAILED, results, reason: `${invalid} invalid product record(s) were not applied` }
      : { status: ErpWebhookStatus.PROCESSED, results };
  }

  /** The collection's examples show stock changing through stock.updated alone (12 -> 11 without a product.updated). */
  private async stock(data: unknown[], sentAt: Date) {
    const { valid, results } = this.validate<InbucoStockItem>(data, stockItemSchema);
    if (valid.length) {
      const summary = await this.sync.applyStockNotification(valid, sentAt);
      results.push({ id: null, outcome: 'APPLIED', ...summary });
    }
    const invalid = results.filter((r) => r.outcome === 'INVALID').length;
    return invalid
      ? { status: ErpWebhookStatus.FAILED, results, reason: `${invalid} invalid stock record(s) were not applied` }
      : { status: ErpWebhookStatus.PROCESSED, results };
  }

  private async categories(data: unknown[]) {
    if (data.length === 0) {
      return { status: ErpWebhookStatus.FAILED, results: [], reason: 'Empty category list refused: it would deactivate every category' };
    }
    const { valid, results } = this.validate<InbucoCategory>(data, categorySchema);
    const seen = new Set(data.map((item) => (item as { id?: unknown } | null)?.id).filter((id): id is string => typeof id === 'string'));
    const summary = await this.sync.applyCategoryList(valid, seen);
    results.push({ id: null, outcome: 'APPLIED', ...summary });
    const invalid = results.filter((r) => r.outcome === 'INVALID').length;
    return invalid
      ? { status: ErpWebhookStatus.FAILED, results, reason: `${invalid} invalid category record(s) were not applied` }
      : { status: ErpWebhookStatus.PROCESSED, results };
  }

  /** Each order record is applied in its own transaction; one bad record never blocks the others. */
  private async orderEvents<S extends z.ZodType>(data: unknown[], schema: S, apply: (item: z.infer<S>) => Promise<ItemResult>) {
    if (data.length === 0) return { status: ErpWebhookStatus.FAILED, results: [], reason: 'No order in the notification' };
    const results: ItemResult[] = [];
    for (const item of data) {
      const parsed = schema.safeParse(item);
      if (!parsed.success) {
        const id = (item as { orderId?: unknown } | null)?.orderId;
        results.push({ id: typeof id === 'string' ? id : null, outcome: 'INVALID', reason: parsed.error.issues[0]?.message ?? 'invalid' });
        continue;
      }
      try {
        results.push(await apply(parsed.data));
      } catch (error) {
        if (!(error instanceof AppError) || error.statusCode >= 500) throw error;
        const reason = (error.details as { reason?: string } | undefined)?.reason ?? 'REJECTED';
        results.push({ id: (parsed.data as { orderId: string }).orderId, outcome: 'FAILED', reason, message: error.message });
      }
    }
    const failed = results.filter((r) => r.outcome === 'FAILED' || r.outcome === 'INVALID');
    return failed.length
      ? { status: ErpWebhookStatus.FAILED, results, reason: failed.map((r) => `${r.id ?? '?'}: ${r.reason}`).join('; ') }
      : { status: ErpWebhookStatus.PROCESSED, results };
  }

  private async confirmOrder(item: z.infer<typeof orderConfirmedSchema>): Promise<ItemResult> {
    const outcome = await this.orders.applyErpConfirmation({
      orderId: item.orderId, orderNumber: item.orderNumber ?? null, branchId: item.branchId ?? null,
      invoice: item.invoice ? (item.invoice as Prisma.InputJsonValue) : null,
    });
    if (outcome.outcome === 'APPLIED') {
      await this.events.publishOrderPreparing({
        type: 'order.preparing', orderId: item.orderId, orderNumber: outcome.orderNumber,
        fulfillmentType: outcome.fulfillmentType ?? 'DELIVERY', source: 'INBUCO_ORDER_CONFIRMED',
        erpInvoiceNumber: item.invoice?.number ?? null, occurredAt: new Date(),
      });
    }
    return { id: item.orderId, outcome: outcome.outcome, status: outcome.status, released: outcome.released ?? 0,
      ...(outcome.reason && { reason: outcome.reason }), branchId: item.branchId ?? null };
  }

  private async cancelOrder(item: z.infer<typeof orderCancelledSchema>): Promise<ItemResult> {
    const outcome = await this.orders.applyErpCancellation({ orderId: item.orderId, orderNumber: item.orderNumber ?? null, reason: item.reason ?? null });
    return { id: item.orderId, outcome: outcome.outcome, status: outcome.status, released: outcome.released ?? 0,
      ...(outcome.reason && { reason: outcome.reason }) };
  }

  private validate<T>(data: unknown[], schema: z.ZodType): { valid: T[]; results: ItemResult[] } {
    const valid: T[] = [];
    const results: ItemResult[] = [];
    for (const item of data) {
      const parsed = schema.safeParse(item);
      if (parsed.success) valid.push(parsed.data as T);
      else {
        const id = (item as { id?: unknown } | null)?.id;
        const issue = parsed.error.issues[0];
        results.push({ id: typeof id === 'string' ? id : null, outcome: 'INVALID', reason: `${issue?.path.join('.') || 'record'}: ${issue?.message ?? 'invalid'}` });
      }
    }
    return { valid, results };
  }
}
