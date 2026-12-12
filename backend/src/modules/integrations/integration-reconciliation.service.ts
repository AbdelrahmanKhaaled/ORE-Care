import { z } from 'zod';

import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import { sanitizeAuditValue } from '../audit/audit.sanitize.js';
import type { AuditActorContext } from '../audit/audit.types.js';

/**
 * Admin-driven reconciliation of INBUCO and Logestechs operations stuck in PROCESSING or UNKNOWN.
 *
 * Nothing here calls a provider and nothing is ever retried: neither provider documents a "look up what happened"
 * contract for INBUCO, and an UNKNOWN outcome may already exist at the provider. An administrator checks the provider
 * out of band and records the verified outcome here. Every transition is a compare-and-swap on the state that was read,
 * so two administrators (or an administrator and a late normal-flow completion) cannot both win.
 */
export const OPERATIONS = ['INBUCO_ORDER_CREATE', 'INBUCO_ORDER_CANCEL', 'SHIPMENT_CREATE', 'SHIPMENT_CANCEL'] as const;
export type IntegrationOperation = (typeof OPERATIONS)[number];
const STUCK = ['PROCESSING', 'UNKNOWN'] as const;

export const listOperationsQuerySchema = z.object({
  operation: z.enum(OPERATIONS).optional(),
  status: z.enum(STUCK).optional(),
  /** Caller-chosen age filter. The platform defines no timeout of its own. */
  olderThanMinutes: z.coerce.number().int().min(0).max(525_600).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict();
export type ListOperationsQuery = z.infer<typeof listOperationsQuerySchema>;

export const resolveOperationSchema = z.object({
  operation: z.enum(OPERATIONS),
  outcome: z.enum(['FAILED', 'SUCCEEDED']),
  note: z.string({ error: 'A note describing the provider-side check is required' }).trim().min(5).max(300),
  /** Required to resolve PROCESSING: the admin attests that no request of this operation is still running. */
  confirmNoInFlightRequest: z.boolean().optional(),
}).strict();
export type ResolveOperationInput = z.infer<typeof resolveOperationSchema>;

export interface StuckOperation {
  operation: IntegrationOperation;
  orderId: string;
  orderNumber: string | null;
  status: 'PROCESSING' | 'UNKNOWN';
  attempts: number | null;
  providerStatus: string | null;
  lastError: string | null;
  since: Date;
  ageSeconds: number;
  /** What an administrator may do next (no action is taken automatically). */
  allowedActions: string[];
}

export interface ResolveResult {
  changed: boolean;
  operation: IntegrationOperation;
  orderId: string;
  previousStatus: string;
  status: string;
}

interface Target {
  model: 'erpOrderSubmission' | 'shipment';
  field: 'status' | 'cancelStatus' | 'operationStatus';
  errorField: 'lastError' | 'cancelLastError';
}
const TARGETS: Record<IntegrationOperation, Target> = {
  INBUCO_ORDER_CREATE: { model: 'erpOrderSubmission', field: 'status', errorField: 'lastError' },
  INBUCO_ORDER_CANCEL: { model: 'erpOrderSubmission', field: 'cancelStatus', errorField: 'cancelLastError' },
  SHIPMENT_CREATE: { model: 'shipment', field: 'operationStatus', errorField: 'lastError' },
  SHIPMENT_CANCEL: { model: 'shipment', field: 'cancelStatus', errorField: 'cancelLastError' },
};

type Row = Record<string, unknown>;
const text = (value: unknown, max = 500) => (typeof value === 'string' ? value.slice(0, max) : null);

export class IntegrationReconciliationService {
  constructor(private readonly db: PrismaClient, private readonly audit: AuditRepository) {}

  /** Read-only. Selects named columns only: request/response payloads and credentials are never loaded. */
  async list(query: ListOperationsQuery, now = new Date()): Promise<{ items: StuckOperation[]; pagination: { page: number; limit: number; total: number; totalPages: number } }> {
    const cutoff = query.olderThanMinutes === undefined ? undefined : new Date(now.getTime() - query.olderThanMinutes * 60_000);
    const wanted = query.operation ? [query.operation] : [...OPERATIONS];
    const states = query.status ? [query.status] : [...STUCK];
    const rows: StuckOperation[] = [];
    for (const operation of wanted) {
      const target = TARGETS[operation];
      const where: Row = { [target.field]: { in: states }, ...(cutoff && { updatedAt: { lte: cutoff } }) };
      const select = { orderId: true, [target.field]: true, [target.errorField]: true, updatedAt: true, createdAt: true,
        providerStatus: true, ...(operation === 'INBUCO_ORDER_CREATE' && { attempts: true }), ...(operation === 'SHIPMENT_CREATE' && { createAttempts: true }) };
      const found = (await (this.db[target.model] as unknown as { findMany(args: unknown): Promise<Row[]> })
        .findMany({ where, select, orderBy: { updatedAt: 'asc' }, take: 1000 }));
      for (const row of found) {
        const since = (row.updatedAt ?? row.createdAt) as Date;
        const status = row[target.field] as 'PROCESSING' | 'UNKNOWN';
        rows.push({
          operation, orderId: row.orderId as string, orderNumber: null, status,
          attempts: (row.attempts ?? row.createAttempts ?? null) as number | null,
          providerStatus: operation === 'INBUCO_ORDER_CANCEL' ? null : text(row.providerStatus, 40),
          lastError: text(row[target.errorField]), since,
          ageSeconds: Math.max(0, Math.floor((now.getTime() - since.getTime()) / 1000)),
          allowedActions: allowedActions(operation, status),
        });
      }
    }
    rows.sort((a, b) => a.since.getTime() - b.since.getTime() || a.orderId.localeCompare(b.orderId));
    const total = rows.length;
    const items = rows.slice((query.page - 1) * query.limit, query.page * query.limit);
    if (items.length) {
      const orders = await this.db.order.findMany({ where: { id: { in: [...new Set(items.map((i) => i.orderId))] } }, select: { id: true, orderNumber: true } });
      const numbers = new Map(orders.map((o) => [o.id, o.orderNumber]));
      for (const item of items) item.orderNumber = numbers.get(item.orderId) ?? null;
    }
    return { items, pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) } };
  }

  /**
   * Records an administrator-verified outcome for a stuck operation. Local only: no provider call, no retry.
   * The compare-and-swap and its single audit row commit in ONE transaction: a failed audit write rolls the change back,
   * so an effective action is never unaudited and a repeat never adds a second row.
   * `changed:false` means nothing was written (identical repeat or lost race to the same outcome).
   */
  async resolve(orderId: string, input: ResolveOperationInput, actor: AuditActorContext): Promise<ResolveResult> {
    const { operation, outcome } = input;
    const target = TARGETS[operation];
    const readState = async (client: PrismaClient | Prisma.TransactionClient) => {
      const store = client[target.model] as unknown as { findUnique(args: unknown): Promise<Row | null> };
      const row = await store.findUnique({ where: { orderId }, select: { [target.field]: true } });
      return row ? ((row[target.field] ?? null) as string | null) : undefined;
    };
    const result = (previousStatus: string, changed: boolean): ResolveResult => ({ changed, operation, orderId, previousStatus, status: outcome });

    const attempt = await this.db.$transaction(async (tx) => {
      const current = await readState(tx);
      if (current === undefined) throw AppError.notFound('The order has no record of this integration operation', { reason: 'OPERATION_NOT_FOUND' });
      if (current === outcome) return result(current, false); // identical repeat
      if (current === 'SUCCEEDED') {
        throw AppError.conflict('This operation already succeeded and is never reopened', { reason: 'ALREADY_SUCCEEDED', status: current });
      }
      if (current !== 'UNKNOWN' && current !== 'PROCESSING') {
        throw AppError.conflict('Only an operation stuck in UNKNOWN or PROCESSING can be reconciled', { reason: 'NOTHING_TO_RECONCILE', status: current });
      }
      if (current === 'PROCESSING' && input.confirmNoInFlightRequest !== true) {
        throw AppError.conflict('The operation is PROCESSING. Confirm that no request is still in flight to resolve it',
          { reason: 'IN_FLIGHT_CONFIRMATION_REQUIRED' });
      }
      if (outcome === 'SUCCEEDED' && operation.startsWith('SHIPMENT')) {
        // A shipment is only ever marked successful by linking a package that Logestechs confirms through its status endpoint.
        throw AppError.badRequest(operation === 'SHIPMENT_CREATE'
          ? 'A created shipment is recorded by linking the existing Logestechs package (POST /orders/:id/shipment/link)'
          : 'A shipment cancellation cannot be recorded without provider confirmation; retry it so Logestechs answers', { reason: 'USE_PROVIDER_VERIFIED_PATH' });
      }
      const note = `Resolved by administrator: ${input.note}`.slice(0, 500);
      const data: Row = outcome === 'FAILED'
        ? { [target.field]: 'FAILED', [target.errorField]: note }
        : { [target.field]: 'SUCCEEDED', [target.errorField]: null, ...(operation === 'INBUCO_ORDER_CREATE' ? { acceptedAt: new Date() } : { cancelAcceptedAt: new Date() }) };
      // Compare-and-swap on the state just read: exactly one caller can leave it.
      const store = tx[target.model] as unknown as { updateMany(args: unknown): Promise<{ count: number }> };
      const claim = await store.updateMany({ where: { orderId, [target.field]: current }, data });
      if (!claim.count) return null; // lost the race; judged below against the committed row
      await this.audit.create({
        ...actor, action: 'INTEGRATION_RESOLVED', module: 'ORDERS', entityType: 'Order', entityId: orderId,
        oldValue: sanitizeAuditValue({ operation, status: current }) as Prisma.InputJsonValue,
        newValue: sanitizeAuditValue({ operation, status: outcome, note: input.note, confirmNoInFlightRequest: input.confirmNoInFlightRequest ?? false }) as Prisma.InputJsonValue,
      }, tx);
      return result(current, true);
    });
    if (attempt) {
      if (attempt.changed) logger.info(`Integration ${operation} of order ${orderId} resolved ${attempt.previousStatus} -> ${outcome}`);
      return attempt;
    }
    const latest = await readState(this.db);
    if (latest === outcome) return result(latest, false); // another administrator recorded the same outcome first
    throw AppError.conflict('The operation changed while it was being reconciled; review its current state', { reason: 'STATE_CHANGED', status: latest ?? null });
  }
}

function allowedActions(operation: IntegrationOperation, status: 'PROCESSING' | 'UNKNOWN'): string[] {
  if (status === 'PROCESSING') return ['RESOLVE_WITH_NO_IN_FLIGHT_CONFIRMATION'];
  switch (operation) {
    case 'INBUCO_ORDER_CREATE': return ['RESOLVE_FAILED', 'RESOLVE_SUCCEEDED', 'RETRY_CONFIRM'];
    case 'INBUCO_ORDER_CANCEL': return ['RESOLVE_FAILED', 'RESOLVE_SUCCEEDED', 'RETRY_CANCEL'];
    case 'SHIPMENT_CREATE': return ['LINK_EXISTING_PACKAGE', 'RESOLVE_FAILED'];
    case 'SHIPMENT_CANCEL': return ['RESOLVE_FAILED', 'RETRY_CANCEL'];
  }
}
