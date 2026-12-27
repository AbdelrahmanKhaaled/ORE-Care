import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { AppError } from '../../common/errors/AppError.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { RefundOrder } from '../refund-requests/refund-requests.repository.js';
import { detectImageType, MAX_IMAGE_BYTES } from '../uploads/uploads.service.js';
import {
  evaluateOrder,
  POLICY_SETTING_KEY,
  resolvePolicy,
  type OrderEligibility,
  type PolicyConfig,
  type PolicyOrder,
} from './after-sales-policy.js';

const num = (value: { toString(): string } | number | null | undefined) => (value === null || value === undefined ? 0 : Number(value.toString()));

/**
 * Maps the order (read with `refundOrderInclude`, ideally under the order row lock) to the policy engine input. The receipt
 * anchor is the lifecycle `received_at`; for orders delivered before it existed, the really recorded delivery / collection /
 * completion time is used and labelled as such (never `updated_at`, never invented). No timestamp at all -> manual review.
 */
export function toPolicyOrder(order: RefundOrder): PolicyOrder {
  const o = order as RefundOrder & {
    shipment?: { handedOverAt: Date | null; expectedDeliveryAt: Date | null } | null;
    delivery?: { deliveredAt: Date | null } | null;
    pickup?: { pickedUpAt: Date | null } | null;
    statusHistory?: Array<{ toStatus: string; createdAt: Date }>;
  };
  const received = ['DELIVERED', 'PICKED_UP'].includes(order.status);
  let receivedAt: Date | null = null;
  let receivedAtSource: PolicyOrder['receivedAtSource'] = null;
  if (order.receivedAt) { receivedAt = order.receivedAt; receivedAtSource = 'RECEIVED_AT'; }
  else if (received && o.pickup?.pickedUpAt) { receivedAt = o.pickup.pickedUpAt; receivedAtSource = 'PICKUP_COLLECTION'; }
  else if (received && o.delivery?.deliveredAt) { receivedAt = o.delivery.deliveredAt; receivedAtSource = 'RECORDED_DELIVERY'; }
  else if (received && order.completedAt) { receivedAt = order.completedAt; receivedAtSource = 'LEGACY_COMPLETED_AT'; }
  const confirmed = (o.statusHistory ?? []).filter((h) => h.toStatus === 'CONFIRMED').sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0];
  const payment = order.payments[0];
  return {
    id: order.id,
    status: order.status,
    fulfillmentType: order.fulfillmentType,
    currency: order.currency,
    placedAt: order.placedAt,
    confirmedAt: confirmed?.createdAt ?? null,
    receivedAt,
    receivedAtSource,
    handedOverAt: o.shipment?.handedOverAt ?? null,
    expectedDeliveryAt: o.shipment?.expectedDeliveryAt ?? null,
    finalizedAt: order.finalizedAt ?? null,
    canConfirmReceipt: order.fulfillmentType === 'DELIVERY' && !order.finalizedAt
      && (order.status === 'OUT_FOR_DELIVERY' || (order.status === 'DELIVERED' && !!order.autoCompleteDueAt)),
    payment: payment ? { method: payment.method, status: payment.status, amount: num(payment.amount) } : null,
    subtotalAmount: num(order.subtotalAmount),
    discountAmount: num(order.discountAmount),
    loyaltyDiscountAmount: num(order.loyaltyDiscountAmount),
    items: order.items.map((item) => ({ id: item.id, productName: item.productName, sizeLabel: item.sizeLabel, imageUrl: item.imageUrl,
      unitPrice: num(item.unitPrice), quantity: item.quantity })),
    requests: order.refundRequests.map((r) => ({ id: r.id, status: r.status, requestType: (r as { requestType?: string }).requestType ?? 'REFUND', items: r.items })),
    liveLegacyReturn: !!order.returnRequest && order.returnRequest.status !== 'REJECTED',
  };
}

export const MAX_EVIDENCE_PER_ORDER = 10;

export interface AfterSalesServiceOptions {
  /** Private evidence directory (NOT served statically). PRIVATE_UPLOADS_DIR, default `private-uploads`. */
  privateDirectory?: string;
  now?: () => Date;
}

/**
 * Customer eligibility API, policy configuration and private evidence storage. Request submission itself stays in the
 * existing refund-request workflow (RefundRequestsService), which re-runs this same engine under the order row lock.
 */
export class AfterSalesService {
  private readonly directory: string;
  private readonly clock: () => Date;

  constructor(
    private readonly db: PrismaClient,
    private readonly loadOrder: (orderId: string) => Promise<RefundOrder | null>,
    options: AfterSalesServiceOptions = {},
  ) {
    this.directory = path.resolve(options.privateDirectory ?? process.env.PRIVATE_UPLOADS_DIR ?? 'private-uploads');
    this.clock = options.now ?? (() => new Date());
  }

  /** Current policy: the versioned defaults merged with the validated `after_sales.policy` override (if any). */
  async policy(): Promise<PolicyConfig> {
    try {
      const row = await this.db.appSetting.findUnique({ where: { key: POLICY_SETTING_KEY } });
      return resolvePolicy(row?.value);
    } catch {
      return resolvePolicy(null);
    }
  }

  async eligibility(userId: string, orderId: string): Promise<OrderEligibility> {
    const order = await this.loadOrder(orderId);
    if (!order || order.userId !== userId) throw AppError.notFound('Order not found');
    return evaluateOrder(toPolicyOrder(order), await this.policy(), this.clock());
  }

  /** Administrator view of the same evaluation (any order). */
  async eligibilityForAdmin(orderId: string): Promise<OrderEligibility> {
    const order = await this.loadOrder(orderId);
    if (!order) throw AppError.notFound('Order not found');
    return evaluateOrder(toPolicyOrder(order), await this.policy(), this.clock());
  }

  /**
   * Stores one evidence photo for the customer's own received order. Format is read from the file signature (JPG, PNG, WebP,
   * GIF, AVIF; never SVG), size <= 5 MB, at most 10 photos per order. Stored outside the public uploads directory.
   */
  async uploadEvidence(userId: string, orderId: string, file: { buffer: Buffer; size: number }) {
    const order = await this.loadOrder(orderId);
    if (!order || order.userId !== userId) throw AppError.notFound('Order not found');
    if (!['DELIVERED', 'PICKED_UP', 'OUT_FOR_DELIVERY'].includes(order.status)) {
      throw AppError.conflict('Evidence can be added only to a received order', { reason: 'ORDER_NOT_RECEIVED' });
    }
    const type = detectImageType(file.buffer);
    if (!type) throw AppError.validation([{ location: 'body', path: 'file', message: 'Upload a JPG, PNG, WebP, GIF or AVIF image' }], 'Unsupported image format');
    if (file.size > MAX_IMAGE_BYTES) throw AppError.validation([{ location: 'body', path: 'file', message: 'Image must be 5 MB or smaller' }]);
    const existing = await this.db.afterSalesEvidence.count({ where: { orderId, userId } });
    if (existing >= MAX_EVIDENCE_PER_ORDER) throw AppError.conflict(`At most ${MAX_EVIDENCE_PER_ORDER} photos can be attached to one order`, { reason: 'EVIDENCE_LIMIT' });
    const id = generateUuidV7();
    const storageKey = `evidence/${orderId}/${id}.${type.extension}`;
    const target = path.join(this.directory, storageKey);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, file.buffer, { flag: 'wx' });
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const row = await this.db.afterSalesEvidence.create({
      data: { id, orderId, userId, storageKey, mimeType: type.mimeType, sizeBytes: file.size, sha256 },
      select: { id: true, mimeType: true, sizeBytes: true, createdAt: true },
    });
    return row;
  }

  /** Reads one evidence file; `ownerId` restricts to the customer's own evidence (administrators pass null after their permission check). */
  async readEvidence(orderId: string, evidenceId: string, ownerId: string | null): Promise<{ mimeType: string; content: Buffer }> {
    const row = await this.db.afterSalesEvidence.findFirst({ where: { id: evidenceId, orderId, ...(ownerId && { userId: ownerId }) } });
    if (!row) throw AppError.notFound('Evidence not found');
    const resolved = path.resolve(this.directory, row.storageKey);
    if (!resolved.startsWith(this.directory + path.sep)) throw AppError.notFound('Evidence not found');
    try {
      return { mimeType: row.mimeType, content: await readFile(resolved) };
    } catch {
      throw AppError.notFound('Evidence file is no longer available');
    }
  }
}
