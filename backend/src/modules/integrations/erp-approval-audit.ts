import { InventoryMovementType, OrderStatus } from '../../generated/prisma/enums.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { InventoryService } from '../inventory/inventory.service.js';
import { isLegacySystemNote } from '../orders/legacy-notes.js';

/**
 * Legacy ERP-approval reconciliation for orders that were CONFIRMED before the approval gate existed.
 *
 * Before the gate, INBUCO's authenticated `order.confirmed` webhook moved CONFIRMED orders to PREPARING by itself, so a
 * CONFIRMED order normally has NO approval. The only trustworthy evidence of an approval that was not persisted on the order is an
 * authenticated webhook delivery (signature, key and store were verified before the event row existed) that was matched to the order:
 *   - PROCESSED_UNPERSISTED: an event whose item for this order ended APPLIED / ALREADY_APPLIED / RECORDED but `erp_confirmed_at` is empty;
 *   - RECEIVED_WHILE_PENDING: an event that matched the order but failed with ORDER_NOT_CONFIRMED_LOCALLY (the old code refused to record an
 *     approval that arrived before the local confirmation committed).
 * A successful `order.created` submission is NEVER evidence. Orders without evidence are only reported. The utility never changes an order
 * status and never approves anything in bulk: each approval is backed by one stored event.
 */
export type ApprovalClassification =
  | 'ALREADY_APPROVED'
  | 'BACKFILLABLE_PROCESSED_UNPERSISTED'
  | 'BACKFILLABLE_RECEIVED_WHILE_PENDING'
  | 'NO_EVIDENCE'
  | 'NOT_SUBMITTED';

export interface ApprovalFinding {
  orderId: string;
  orderNumber: string;
  fulfillmentType: string;
  classification: ApprovalClassification;
  eventId?: string;
  evidenceAt?: string;
  applied?: boolean;
}

export interface LegacyNotesReport { total: number; hiddenAsSystemText: number; distinctVisible: Array<{ note: string; count: number }> }

export interface ApprovalAuditReport {
  mode: 'DRY_RUN' | 'APPLY';
  confirmedOrders: number;
  counts: Record<ApprovalClassification, number>;
  applied: number;
  findings: ApprovalFinding[];
  legacyNotes?: LegacyNotesReport;
}

interface ItemResult { id?: string; outcome?: string; reason?: string }

export async function auditLegacyErpApprovals(
  prisma: PrismaClient,
  inventory: Pick<InventoryService, 'releaseOrderReservation'>,
  options: { apply: boolean; includeNotes?: boolean },
): Promise<ApprovalAuditReport> {
  const orders = await prisma.order.findMany({
    where: { status: OrderStatus.CONFIRMED },
    select: { id: true, orderNumber: true, fulfillmentType: true, erpSubmission: { select: { status: true, erpConfirmedAt: true } } },
    orderBy: { placedAt: 'asc' },
  });
  const events = await prisma.erpWebhookEvent.findMany({
    where: { eventType: 'order.confirmed' },
    select: { id: true, status: true, sentAt: true, receivedAt: true, result: true },
    orderBy: { receivedAt: 'asc' },
  });
  // order id -> best evidence (earliest authenticated, matched event)
  const evidence = new Map<string, { eventId: string; at: Date; kind: 'PROCESSED' | 'PENDING' }>();
  for (const event of events) {
    const items = ((event.result as { items?: ItemResult[] } | null)?.items ?? []);
    for (const item of items) {
      if (!item.id || evidence.has(item.id)) continue;
      const at = event.sentAt ?? event.receivedAt;
      if (['APPLIED', 'ALREADY_APPLIED', 'RECORDED'].includes(item.outcome ?? '')) evidence.set(item.id, { eventId: event.id, at, kind: 'PROCESSED' });
      else if (item.outcome === 'FAILED' && item.reason === 'ORDER_NOT_CONFIRMED_LOCALLY') evidence.set(item.id, { eventId: event.id, at, kind: 'PENDING' });
    }
  }

  const counts: Record<ApprovalClassification, number> = { ALREADY_APPROVED: 0, BACKFILLABLE_PROCESSED_UNPERSISTED: 0, BACKFILLABLE_RECEIVED_WHILE_PENDING: 0, NO_EVIDENCE: 0, NOT_SUBMITTED: 0 };
  const findings: ApprovalFinding[] = [];
  let applied = 0;
  for (const order of orders) {
    const base = { orderId: order.id, orderNumber: order.orderNumber, fulfillmentType: order.fulfillmentType };
    const submission = order.erpSubmission;
    let finding: ApprovalFinding;
    if (!submission || !['SUCCEEDED', 'UNKNOWN'].includes(submission.status)) finding = { ...base, classification: 'NOT_SUBMITTED' };
    else if (submission.erpConfirmedAt) finding = { ...base, classification: 'ALREADY_APPROVED' };
    else {
      const proof = evidence.get(order.id);
      if (!proof) finding = { ...base, classification: 'NO_EVIDENCE' };
      else {
        finding = { ...base, classification: proof.kind === 'PROCESSED' ? 'BACKFILLABLE_PROCESSED_UNPERSISTED' : 'BACKFILLABLE_RECEIVED_WHILE_PENDING', eventId: proof.eventId, evidenceAt: proof.at.toISOString() };
        if (options.apply) {
          // Conditional and transactional: re-running (or racing a live webhook) changes nothing twice; the status is never touched.
          finding.applied = await prisma.$transaction(async (tx) => {
            const updated = await tx.erpOrderSubmission.updateMany({ where: { orderId: order.id, erpConfirmedAt: null }, data: { erpConfirmedAt: proof.at } });
            if (updated.count !== 1) return false;
            await inventory.releaseOrderReservation({ id: order.id, orderNumber: order.orderNumber }, InventoryMovementType.ERP_CONFIRMED, null,
              `Order ${order.orderNumber} confirmed by INBUCO (legacy approval backfill)`, tx);
            return true;
          });
          if (finding.applied) applied += 1;
        }
      }
    }
    counts[finding.classification] += 1;
    findings.push(finding);
  }

  let legacyNotes: LegacyNotesReport | undefined;
  if (options.includeNotes) {
    const rows = await prisma.orderStatusHistory.findMany({ where: { note: { not: null } }, select: { note: true } });
    const visible = new Map<string, number>();
    let hidden = 0;
    for (const { note } of rows) {
      if (note === null) continue;
      if (isLegacySystemNote(note)) hidden += 1;
      else visible.set(note, (visible.get(note) ?? 0) + 1);
    }
    legacyNotes = { total: rows.length, hiddenAsSystemText: hidden,
      distinctVisible: [...visible.entries()].sort((a, b) => b[1] - a[1]).slice(0, 100).map(([note, count]) => ({ note, count })) };
  }
  return { mode: options.apply ? 'APPLY' : 'DRY_RUN', confirmedOrders: orders.length, counts, applied, findings, ...(legacyNotes && { legacyNotes }) };
}
