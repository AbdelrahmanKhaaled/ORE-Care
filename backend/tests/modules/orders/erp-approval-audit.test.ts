/** Legacy ERP approval audit / backfill: evidence based, dry run by default, idempotent, never changes a status. */
import { describe, expect, it, vi } from 'vitest';

import type { PrismaClient } from '@/database/prisma.js';
import { auditLegacyErpApprovals } from '@/modules/integrations/erp-approval-audit.js';
import { isLegacySystemNote } from '@/modules/orders/legacy-notes.js';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function fake(orders: Row[], events: Row[], history: Row[] = []) {
  const subs = new Map<string, Row>(orders.filter((o) => o.sub).map((o) => [o.id, o.sub]));
  const prisma = {
    order: { findMany: vi.fn(async () => orders.map((o) => ({ id: o.id, orderNumber: o.number, fulfillmentType: o.type ?? 'DELIVERY', erpSubmission: o.sub ?? null }))) },
    erpWebhookEvent: { findMany: vi.fn(async () => events) },
    orderStatusHistory: { findMany: vi.fn(async () => history) },
    erpOrderSubmission: { updateMany: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
      const sub = subs.get(where.orderId);
      if (!sub || sub.erpConfirmedAt !== null) return { count: 0 };
      Object.assign(sub, data); return { count: 1 };
    }) },
    $transaction: vi.fn(async (cb: (tx: unknown) => unknown) => cb(prisma)),
  };
  return prisma;
}
const sub = (over: Row = {}) => ({ status: 'SUCCEEDED', erpConfirmedAt: null, ...over });
const event = (id: string, items: Row[], over: Row = {}) => ({ id, status: 'PROCESSED', sentAt: new Date('2026-12-01T10:00:00Z'), receivedAt: new Date('2026-12-01T10:00:05Z'), result: { items }, ...over });

describe('legacy ERP approval audit', () => {
  const inventory = { releaseOrderReservation: vi.fn(async () => new Map<string, number>()) };
  const build = () => fake([
    { id: 'o-approved', number: 'ORE-1', sub: sub({ erpConfirmedAt: new Date() }) },
    { id: 'o-processed', number: 'ORE-2', sub: sub() },
    { id: 'o-pending', number: 'ORE-3', sub: sub(), type: 'PICKUP' },
    { id: 'o-none', number: 'ORE-4', sub: sub() },
    { id: 'o-notsub', number: 'ORE-5', sub: sub({ status: 'FAILED' }) },
    { id: 'o-nosub', number: 'ORE-6' },
    { id: 'o-badevent', number: 'ORE-7', sub: sub() },
  ], [
    event('e1', [{ id: 'o-processed', outcome: 'APPLIED' }]),
    event('e2', [{ id: 'o-pending', outcome: 'FAILED', reason: 'ORDER_NOT_CONFIRMED_LOCALLY' }], { status: 'FAILED' }),
    event('e3', [{ id: 'o-badevent', outcome: 'FAILED', reason: 'ORDER_MISMATCH' }], { status: 'FAILED' }),
    event('e4', [{ id: 'o-none', outcome: 'INVALID' }], { status: 'FAILED' }),
  ]);

  it('dry run classifies every CONFIRMED order and writes nothing', async () => {
    const db = build();
    const report = await auditLegacyErpApprovals(db as unknown as PrismaClient, inventory, { apply: false });
    expect(report.mode).toBe('DRY_RUN');
    expect(report.confirmedOrders).toBe(7);
    expect(report.counts).toEqual({ ALREADY_APPROVED: 1, BACKFILLABLE_PROCESSED_UNPERSISTED: 1, BACKFILLABLE_RECEIVED_WHILE_PENDING: 1, NO_EVIDENCE: 2, NOT_SUBMITTED: 2 });
    const by = Object.fromEntries(report.findings.map((f) => [f.orderNumber, f.classification]));
    expect(by).toMatchObject({ 'ORE-1': 'ALREADY_APPROVED', 'ORE-2': 'BACKFILLABLE_PROCESSED_UNPERSISTED', 'ORE-3': 'BACKFILLABLE_RECEIVED_WHILE_PENDING', 'ORE-4': 'NO_EVIDENCE', 'ORE-5': 'NOT_SUBMITTED', 'ORE-6': 'NOT_SUBMITTED', 'ORE-7': 'NO_EVIDENCE' });
    expect(db.erpOrderSubmission.updateMany).not.toHaveBeenCalled();
    expect(inventory.releaseOrderReservation).not.toHaveBeenCalled();
  });

  it('a successful order.created submission alone is never treated as approval', async () => {
    const report = await auditLegacyErpApprovals(fake([{ id: 'o', number: 'ORE-9', sub: sub({ status: 'SUCCEEDED' }) }], []) as unknown as PrismaClient, inventory, { apply: true });
    expect(report.counts.NO_EVIDENCE).toBe(1);
    expect(report.applied).toBe(0);
  });

  it('apply records only the evidence-backed approvals, releases their reservation, is idempotent, and never touches statuses', async () => {
    const db = build();
    const first = await auditLegacyErpApprovals(db as unknown as PrismaClient, inventory, { apply: true });
    expect(first.applied).toBe(2);
    expect(first.findings.filter((f) => f.applied).map((f) => f.orderNumber).sort()).toEqual(['ORE-2', 'ORE-3']);
    expect(db.erpOrderSubmission.updateMany).toHaveBeenCalledTimes(2);
    expect(inventory.releaseOrderReservation).toHaveBeenCalledTimes(2);
    const second = await auditLegacyErpApprovals(db as unknown as PrismaClient, inventory, { apply: true });
    expect(second.applied).toBe(0);
    expect(second.counts.ALREADY_APPROVED).toBe(3); // the two backfilled + the one that was already approved
    expect(second.counts.NO_EVIDENCE).toBe(2);
    expect(JSON.stringify(db.order)).not.toContain('update'); // the order table has no write method here at all
  });

  it('reports legacy notes: system texts are hidden, human notes stay visible and are listed for review', async () => {
    const history = [{ note: 'Confirmed by INBUCO' }, { note: 'Customer confirmed receipt' }, { note: 'Delivered (Logestechs: DELIVERED_TO_RECIPIENT)' }, { note: 'Cancelled by INBUCO: out of stock' },
      { note: 'Courier will call you' }, { note: 'Courier will call you' }, { note: 'Packed with a free sample' }];
    const report = await auditLegacyErpApprovals(fake([], [], history) as unknown as PrismaClient, inventory, { apply: false, includeNotes: true });
    expect(report.legacyNotes).toEqual({ total: 7, hiddenAsSystemText: 4, distinctVisible: [{ note: 'Courier will call you', count: 2 }, { note: 'Packed with a free sample', count: 1 }] });
    expect(isLegacySystemNote('  Confirmed by INBUCO ')).toBe(true);
    expect(isLegacySystemNote('Confirmed by INBUCO and shipped today')).toBe(false); // only the exact system strings
    expect(isLegacySystemNote(null)).toBe(false);
  });
});
