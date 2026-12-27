import { OrderStatus } from '../../generated/prisma/enums.js';
import { isLegacySystemNote } from './legacy-notes.js';

/** `order_status_history.event_type` values. STATUS_CHANGED rows are real transitions; the others keep the status. */
export const OrderEventType = {
  STATUS_CHANGED: 'STATUS_CHANGED',
  ORDER_COMPLETED: 'ORDER_COMPLETED',
  EXPECTED_DELIVERY_UPDATED: 'EXPECTED_DELIVERY_UPDATED',
  SHIPMENT_CREATED: 'SHIPMENT_CREATED',
  SHIPMENT_UPDATE: 'SHIPMENT_UPDATE',
  SHIPMENT_EXCEPTION: 'SHIPMENT_EXCEPTION',
  SHIPMENT_CREATION_FAILED: 'SHIPMENT_CREATION_FAILED',
  ERP_INVOICE_APPROVED: 'ERP_INVOICE_APPROVED',
  AFTER_SALES_REQUESTED: 'AFTER_SALES_REQUESTED',
  AFTER_SALES_UPDATED: 'AFTER_SALES_UPDATED',
  COMPLETION_BLOCKED: 'COMPLETION_BLOCKED',
} as const;
export type OrderEventType = (typeof OrderEventType)[keyof typeof OrderEventType];

export const EventSource = {
  ADMIN: 'ADMIN', CUSTOMER: 'CUSTOMER', INBUCO: 'INBUCO', LOGESTECHS: 'LOGESTECHS', SCHEDULER: 'SCHEDULER', SYSTEM: 'SYSTEM',
} as const;
export type EventSource = (typeof EventSource)[keyof typeof EventSource];

export const ActorType = { ADMIN: 'ADMIN', CUSTOMER: 'CUSTOMER', PROVIDER: 'PROVIDER', SYSTEM: 'SYSTEM' } as const;
export type ActorType = (typeof ActorType)[keyof typeof ActorType];

export const CompletionSource = {
  CUSTOMER_CONFIRMATION: 'CUSTOMER_CONFIRMATION',
  AUTO_TIMEOUT: 'AUTO_TIMEOUT',
  PICKUP_COLLECTION: 'PICKUP_COLLECTION',
  ADMIN: 'ADMIN',
} as const;
export type CompletionSource = (typeof CompletionSource)[keyof typeof CompletionSource];

type Label = { en: string; ar: string };

export const ORDER_STATUS_LABELS: Record<OrderStatus, Label> = {
  [OrderStatus.PENDING]: { en: 'Order placed', ar: 'تم استلام الطلب' },
  [OrderStatus.CONFIRMED]: { en: 'Order confirmed', ar: 'تم تأكيد الطلب' },
  [OrderStatus.PREPARING]: { en: 'Being prepared', ar: 'جارٍ التجهيز' },
  [OrderStatus.READY_FOR_PICKUP]: { en: 'Ready for pickup', ar: 'جاهز للاستلام' },
  [OrderStatus.OUT_FOR_DELIVERY]: { en: 'Out for delivery', ar: 'خرج للتوصيل' },
  [OrderStatus.DELIVERED]: { en: 'Delivered', ar: 'تم التوصيل' },
  [OrderStatus.PICKED_UP]: { en: 'Collected', ar: 'تم الاستلام من الفرع' },
  [OrderStatus.CANCELLED]: { en: 'Cancelled', ar: 'تم الإلغاء' },
};

/** Customer-facing same-status events and their labels. Anything not listed here is never shown to customers. */
const CUSTOMER_EVENT_LABELS: Partial<Record<string, Label>> = {
  [OrderEventType.ORDER_COMPLETED]: { en: 'Order completed', ar: 'اكتمل الطلب' },
  [OrderEventType.EXPECTED_DELIVERY_UPDATED]: { en: 'Expected delivery date', ar: 'موعد التوصيل المتوقع' },
  [OrderEventType.SHIPMENT_UPDATE]: { en: 'Shipment update', ar: 'تحديث الشحنة' },
  [OrderEventType.AFTER_SALES_REQUESTED]: { en: 'After-sales request submitted', ar: 'تم تقديم طلب ما بعد البيع' },
  [OrderEventType.AFTER_SALES_UPDATED]: { en: 'After-sales request updated', ar: 'تم تحديث طلب ما بعد البيع' },
};

export interface HistoryRow {
  id?: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  note: string | null;
  internalNote?: string | null;
  eventType?: string | null;
  source?: string | null;
  actorType?: string | null;
  reasonCode?: string | null;
  providerEventId?: string | null;
  correlationId?: string | null;
  relatedRequestId?: string | null;
  customerVisible?: boolean | null;
  metadata?: unknown;
  changedBy?: string | null;
  createdAt: Date | string;
}

export interface CustomerTimelineEntry {
  type: string;
  status: OrderStatus;
  fromStatus: OrderStatus | null;
  label: Label;
  /** Customer-visible note of this entry (never an internal note). */
  note: string | null;
  occurredAt: Date | string;
  /** EXPECTED_DELIVERY_UPDATED only: the announced calendar date (YYYY-MM-DD). */
  expectedDeliveryDate?: string | null;
}

/** Only these metadata members may reach customers (everything else in `metadata` is operational). */
function publicMetadata(row: HistoryRow): { expectedDeliveryDate?: string | null } {
  const metadata = row.metadata as { expectedDeliveryDate?: unknown } | null | undefined;
  return typeof metadata?.expectedDeliveryDate === 'string' ? { expectedDeliveryDate: metadata.expectedDeliveryDate } : {};
}

/** Sanitized, chronological timeline for the customer: status changes and whitelisted lifecycle events, customer notes only. */
export function buildCustomerTimeline(history: HistoryRow[]): CustomerTimelineEntry[] {
  return history
    .filter((row) => row.customerVisible !== false)
    .filter((row) => (row.eventType ?? OrderEventType.STATUS_CHANGED) === OrderEventType.STATUS_CHANGED || CUSTOMER_EVENT_LABELS[row.eventType ?? ''])
    .map((row) => {
      const type = row.eventType ?? OrderEventType.STATUS_CHANGED;
      return {
        type,
        status: row.toStatus,
        fromStatus: row.fromStatus,
        label: type === OrderEventType.STATUS_CHANGED ? ORDER_STATUS_LABELS[row.toStatus] : CUSTOMER_EVENT_LABELS[type]!,
        note: isLegacySystemNote(row.note) ? null : row.note,
        occurredAt: row.createdAt,
        ...publicMetadata(row),
      };
    });
}

/** Legacy `statusHistory` contract: real transitions only (same-status events would look like duplicates to old clients). */
export function legacyStatusHistory(history: HistoryRow[]) {
  return history
    .filter((row) => (row.eventType ?? OrderEventType.STATUS_CHANGED) === OrderEventType.STATUS_CHANGED && row.customerVisible !== false)
    .map((row) => ({ fromStatus: row.fromStatus, toStatus: row.toStatus, note: isLegacySystemNote(row.note) ? null : row.note, createdAt: row.createdAt }));
}

export interface OperationalTimelineEntry {
  kind: 'ORDER_EVENT' | 'SHIPMENT_EVENT' | 'WEBHOOK' | 'JOB';
  type: string;
  occurredAt: Date | string;
  fromStatus?: OrderStatus | null;
  status?: string | null;
  source?: string | null;
  actorType?: string | null;
  actorId?: string | null;
  customerNote?: string | null;
  internalNote?: string | null;
  reasonCode?: string | null;
  providerEventId?: string | null;
  correlationId?: string | null;
  relatedRequestId?: string | null;
  customerVisible?: boolean;
  details?: unknown;
}

/** Administrator timeline of the order events (shipment events, webhooks and jobs are merged in by the caller). */
export function buildOperationalTimeline(history: HistoryRow[]): OperationalTimelineEntry[] {
  return history.map((row) => ({
    kind: 'ORDER_EVENT' as const,
    type: row.eventType ?? OrderEventType.STATUS_CHANGED,
    occurredAt: row.createdAt,
    fromStatus: row.fromStatus,
    status: row.toStatus,
    source: row.source ?? null,
    actorType: row.actorType ?? null,
    actorId: row.changedBy ?? null,
    customerNote: row.note,
    internalNote: row.internalNote ?? null,
    reasonCode: row.reasonCode ?? null,
    providerEventId: row.providerEventId ?? null,
    correlationId: row.correlationId ?? null,
    relatedRequestId: row.relatedRequestId ?? null,
    customerVisible: row.customerVisible !== false,
    details: row.metadata ?? null,
  }));
}

/** 24-hour confirmation window after a verified delivery (ORDER_AUTO_COMPLETE_HOURS overrides for staging only). */
export function autoCompleteWindowMs(source: NodeJS.ProcessEnv = process.env): number {
  const hours = Number(source.ORDER_AUTO_COMPLETE_HOURS ?? 24);
  return (Number.isFinite(hours) && hours > 0 ? hours : 24) * 3_600_000;
}
