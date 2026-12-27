import { createHash, timingSafeEqual } from 'node:crypto';

import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { JobType, NonRetryableJobError, type JobQueue, type JobRecord } from '../jobs/job-queue.js';
import type { ShipmentService } from './shipment.service.js';

/**
 * Inbound Logestechs webhook (shipment status updates).
 *
 * Verified contract (provider documentation screenshot "Update your webhook URL and token"): PUT /secure/integration/webhook
 * with X-API-Key registers `webhookUrl` and `webhookPassword` ("the token sent with every webhook call"). NOT documented in the
 * material supplied: HOW the token is transmitted on the inbound call (header name or body member) and the payload schema
 * ("Package Status Webhook" page not supplied). Therefore:
 *  - activation requires LOGESTECHS_WEBHOOK_ENABLED=true, LOGESTECHS_WEBHOOK_TOKEN and EXACTLY ONE of
 *    LOGESTECHS_WEBHOOK_TOKEN_HEADER (header name) / LOGESTECHS_WEBHOOK_TOKEN_FIELD (top-level JSON member). Nothing is
 *    defaulted: until Logestechs confirms the transport, the endpoint answers 503 and accepts nothing;
 *  - the body is a TRIGGER, not a source of truth: only the documented identifier names (`id`, `barcode`, `invoice`, the
 *    parameters of GET /packages/status) are read from it, and the authoritative status is fetched from GET /packages/status.
 *    Duplicates, delays and out-of-order deliveries therefore converge on the provider's current status;
 *  - every authenticated delivery is persisted (with its processing job, in one transaction) BEFORE it is acknowledged.
 */

export interface LogestechsWebhookConfig {
  enabled: boolean;
  token?: string;
  tokenHeader?: string;
  tokenField?: string;
}

export function logestechsWebhookConfigFromEnv(source: NodeJS.ProcessEnv = process.env): LogestechsWebhookConfig {
  const read = (key: string) => source[key]?.trim() || undefined;
  return {
    enabled: read('LOGESTECHS_WEBHOOK_ENABLED')?.toLowerCase() === 'true',
    token: read('LOGESTECHS_WEBHOOK_TOKEN'),
    tokenHeader: read('LOGESTECHS_WEBHOOK_TOKEN_HEADER')?.toLowerCase(),
    tokenField: read('LOGESTECHS_WEBHOOK_TOKEN_FIELD'),
  };
}

export interface WebhookResponse {
  httpStatus: number;
  body: Record<string, unknown>;
}

/** Status values of logestechs_webhook_events.status. */
export const WebhookEventStatus = {
  RECEIVED: 'RECEIVED', PROCESSED: 'PROCESSED', UNRESOLVED: 'UNRESOLVED', IGNORED: 'IGNORED', FAILED: 'FAILED',
} as const;

const SECRET_KEY = /pass(word)?|token|secret|api[-_]?key|authorization|signature/i;
const UNRESOLVED_RETRIES = 6;

const safeEqual = (a: string, b: string) => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};
const header = (headers: Record<string, string | string[] | undefined>, name: string) => {
  const value = headers[name];
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? '';
};
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null => {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) return String(value);
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 191) : null;
};

/**
 * Removes credentials before the body is stored (database only; never returned by the API): the configured token member is
 * dropped explicitly (its name may not look secret, e.g. `customProof`), credential-like members are dropped by name, and the
 * token value itself is scrubbed from every remaining string (recursively, bounded).
 */
export function redactWebhookPayload(value: unknown, options: { tokenField?: string; token?: string } = {}, depth = 0): unknown {
  if (depth > 6) return '[truncated]';
  if (typeof value === 'string') return options.token && value.includes(options.token) ? value.split(options.token).join('[redacted]') : value;
  if (Array.isArray(value)) return value.slice(0, 100).map((item) => redactWebhookPayload(item, options, depth + 1));
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !(depth === 0 && options.tokenField && key === options.tokenField) && !SECRET_KEY.test(key))
    .map(([key, item]) => [key, redactWebhookPayload(item, options, depth + 1)]));
}

/** Documented package identifiers (the GET /packages/status parameters) found at the top level of a delivery. */
export function extractWebhookIdentifiers(body: Record<string, unknown>): { id: string | null; barcode: string | null; invoice: string | null } {
  return { id: text(body.id), barcode: text(body.barcode), invoice: text(body.invoice) };
}

export class LogestechsWebhookService {
  constructor(
    private readonly db: PrismaClient,
    private readonly shipments: Pick<ShipmentService, 'syncStatus'>,
    private readonly jobs: JobQueue,
    /** Injected configuration (tests); otherwise read from the environment on every delivery. */
    private readonly config?: LogestechsWebhookConfig,
  ) {}

  /** Authenticates, validates, persists (with its processing job) and only then acknowledges one delivery. */
  async handle(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): Promise<WebhookResponse> {
    const { enabled, token, tokenHeader, tokenField } = this.config ?? logestechsWebhookConfigFromEnv();
    if (!enabled || !token || (!tokenHeader === !tokenField)) {
      logger.warn('Logestechs webhook rejected: disabled or the inbound token transport is not configured');
      return { httpStatus: 503, body: { received: false, error: 'Webhook is not enabled' } };
    }
    if (tokenHeader && !safeEqual(header(headers, tokenHeader), token)) {
      logger.warn('Logestechs webhook rejected: invalid token');
      return { httpStatus: 401, body: { received: false, error: 'Invalid webhook credentials' } };
    }
    let json: unknown;
    try {
      json = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return { httpStatus: tokenField ? 401 : 400, body: { received: false, error: tokenField ? 'Invalid webhook credentials' : 'Body is not valid JSON' } };
    }
    if (tokenField && !(isRecord(json) && typeof json[tokenField] === 'string' && safeEqual(json[tokenField] as string, token))) {
      logger.warn('Logestechs webhook rejected: invalid token');
      return { httpStatus: 401, body: { received: false, error: 'Invalid webhook credentials' } };
    }
    if (!isRecord(json)) return { httpStatus: 400, body: { received: false, error: 'Body must be a JSON object' } };

    const bodyHash = createHash('sha256').update(rawBody).digest('hex');
    const existing = await this.db.logestechsWebhookEvent.findUnique({ where: { bodyHash } });
    if (existing) {
      // Identical re-delivery: already durably accepted. Unfinished work is re-queued (idempotent: closes a lost-job gap) and
      // re-triggered; nothing is applied twice.
      if (existing.status === WebhookEventStatus.RECEIVED || existing.status === WebhookEventStatus.FAILED) {
        const key = `logestechs-webhook:${existing.id}`;
        await this.jobs.enqueue(JobType.LOGESTECHS_WEBHOOK, key, { webhookEventId: existing.id }, { maxAttempts: UNRESOLVED_RETRIES });
        this.jobs.kick(key);
      }
      return { httpStatus: 200, body: { received: true, duplicate: true, id: existing.id } };
    }
    const identifiers = extractWebhookIdentifiers(json);
    const rawStatus = text(json.status)?.slice(0, 100) ?? null;
    const id = generateUuidV7();
    try {
      await this.db.$transaction(async (tx) => {
        await tx.logestechsWebhookEvent.create({ data: {
          id, bodyHash, status: WebhookEventStatus.RECEIVED, identifiers: identifiers as unknown as Prisma.InputJsonValue, rawStatus,
          payload: redactWebhookPayload(json, { tokenField, token }) as Prisma.InputJsonValue, receivedAt: new Date(),
        } });
        await this.jobs.enqueue(JobType.LOGESTECHS_WEBHOOK, `logestechs-webhook:${id}`, { webhookEventId: id }, { maxAttempts: UNRESOLVED_RETRIES }, tx);
      });
    } catch (error) {
      const again = await this.db.logestechsWebhookEvent.findUnique({ where: { bodyHash } }).catch(() => null);
      if (again) return { httpStatus: 200, body: { received: true, duplicate: true, id: again.id } };
      logger.error('Logestechs webhook could not be persisted', error instanceof Error ? error.message : undefined);
      // Not acknowledged: the provider may deliver it again.
      return { httpStatus: 500, body: { received: false, error: 'The delivery could not be stored; deliver it again' } };
    }
    this.jobs.kick(`logestechs-webhook:${id}`);
    return { httpStatus: 200, body: { received: true, id } };
  }

  /**
   * LOGESTECHS_WEBHOOK job. Unknown identifiers are retried a few times (the creation answer may not be stored yet), then left
   * UNRESOLVED for an administrator; a provider failure while reading the status is retried.
   */
  async process(job: JobRecord): Promise<{ kind: 'done'; result: Prisma.InputJsonValue }> {
    const { webhookEventId } = job.payload as { webhookEventId: string };
    const event = await this.db.logestechsWebhookEvent.findUnique({ where: { id: webhookEventId } });
    if (!event) return { kind: 'done', result: { skipped: 'EVENT_NOT_FOUND' } };
    if (event.status === WebhookEventStatus.PROCESSED || event.status === WebhookEventStatus.IGNORED) return { kind: 'done', result: { skipped: event.status } };
    const ids = (event.identifiers ?? {}) as { id?: string | null; barcode?: string | null; invoice?: string | null };
    const or: Prisma.ShipmentWhereInput[] = [
      ...(ids.id ? [{ externalId: ids.id }] : []), ...(ids.barcode ? [{ barcode: ids.barcode }] : []), ...(ids.invoice ? [{ invoice: ids.invoice }] : []),
    ];
    if (or.length === 0) {
      await this.mark(event.id, WebhookEventStatus.IGNORED, { error: 'No documented package identifier (id, barcode, invoice) in the delivery' });
      return { kind: 'done', result: { outcome: 'IGNORED', reason: 'NO_IDENTIFIER' } };
    }
    const shipment = await this.db.shipment.findFirst({ where: { provider: 'LOGESTECHS', OR: or }, select: { id: true, orderId: true } });
    if (!shipment) {
      const final = job.attempts >= job.maxAttempts;
      await this.mark(event.id, WebhookEventStatus.UNRESOLVED, { error: 'No shipment matches the delivery identifiers', attempts: job.attempts });
      if (final) return { kind: 'done', result: { outcome: 'UNRESOLVED' } };
      throw new Error('No shipment matches the webhook identifiers yet; retrying');
    }
    await this.db.logestechsWebhookEvent.update({ where: { id: event.id }, data: { shipmentId: shipment.id, orderId: shipment.orderId } });
    try {
      const result = await this.shipments.syncStatus(shipment.orderId, { source: 'WEBHOOK', webhookEventId: event.id });
      await this.mark(event.id, WebhookEventStatus.PROCESSED, { error: null, attempts: job.attempts });
      return { kind: 'done', result: { outcome: 'PROCESSED', providerStatus: result.providerStatus, changed: result.changed ?? false } };
    } catch (error) {
      const reason = error instanceof AppError ? (error.details as { reason?: string } | undefined)?.reason : undefined;
      await this.mark(event.id, WebhookEventStatus.FAILED, { error: error instanceof Error ? error.message : 'Status read failed', attempts: job.attempts });
      if (reason === 'NO_SHIPMENT') throw new NonRetryableJobError('The matched shipment has no trackable package');
      throw error;
    }
  }

  /** Administrator reprocessing of an UNRESOLVED / FAILED / IGNORED delivery (e.g. after linking the package). */
  async reprocess(id: string): Promise<{ id: string; status: string }> {
    const event = await this.db.logestechsWebhookEvent.findUnique({ where: { id } });
    if (!event) throw AppError.notFound('Webhook event not found');
    if (event.status === WebhookEventStatus.PROCESSED) throw AppError.conflict('This delivery was already processed', { reason: 'ALREADY_PROCESSED' });
    await this.db.logestechsWebhookEvent.update({ where: { id }, data: { status: WebhookEventStatus.RECEIVED, error: null } });
    const key = `logestechs-webhook:${id}`;
    const job = await this.db.backgroundJob.findUnique({ where: { dedupeKey: key } });
    if (job && (job.status === 'DEAD' || job.status === 'CANCELLED' || job.status === 'SUCCEEDED')) {
      await this.db.backgroundJob.update({ where: { id: job.id }, data: { status: 'PENDING', attempts: 0, runAt: new Date(), completedAt: null } });
    } else if (!job) {
      await this.jobs.enqueue(JobType.LOGESTECHS_WEBHOOK, key, { webhookEventId: id }, { maxAttempts: UNRESOLVED_RETRIES });
    }
    this.jobs.kick(key);
    return { id, status: WebhookEventStatus.RECEIVED };
  }

  async list(filter: { status?: string; page: number; limit: number }) {
    const where: Prisma.LogestechsWebhookEventWhereInput = filter.status ? { status: filter.status } : {};
    const [items, total] = await Promise.all([
      // Minimal administrator view: the stored body is never returned (schema discovery happens in the database only).
      this.db.logestechsWebhookEvent.findMany({ where, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }], skip: (filter.page - 1) * filter.limit, take: filter.limit,
        select: { id: true, status: true, attempts: true, identifiers: true, rawStatus: true, shipmentId: true, orderId: true, error: true, receivedAt: true, processedAt: true } }),
      this.db.logestechsWebhookEvent.count({ where }),
    ]);
    return { items, pagination: { page: filter.page, limit: filter.limit, total, totalPages: Math.ceil(total / filter.limit) } };
  }

  private async mark(id: string, status: string, data: { error?: string | null; attempts?: number }): Promise<void> {
    await this.db.logestechsWebhookEvent.update({ where: { id }, data: {
      status, processedAt: new Date(), ...(data.error !== undefined && { error: data.error?.replace(/\s+/g, ' ').slice(0, 900) ?? null }),
      ...(data.attempts !== undefined && { attempts: data.attempts }),
    } });
  }
}
