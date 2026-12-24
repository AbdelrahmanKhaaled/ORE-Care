import { createHash } from 'node:crypto';

import { AppError } from '../errors/AppError.js';

/** HTTP header carrying the client-generated key of one logical create attempt. */
export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';

/** Server-defined scopes. A client can never choose or influence the scope. */
export const IdempotencyScope = {
  ORDERS_CREATE: 'orders.create',
  ORDERS_CANCEL: 'orders.cancel',
  RETURNS_CREATE: 'returns.create',
  REFUND_REQUESTS_CREATE: 'refund-requests.create',
} as const;
export type IdempotencyScope = (typeof IdempotencyScope)[keyof typeof IdempotencyScope];

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const headerIssue = (message: string) =>
  AppError.validation([{ location: 'headers', path: IDEMPOTENCY_KEY_HEADER, message }]);

/**
 * Reads and normalizes the Idempotency-Key header: a single UUID, trimmed and lower-cased (the stored form, so the same
 * key in a different letter case is the same key). Returns undefined when the header is absent and `required` is false.
 * A repeated header (which Express joins with a comma), an empty value or a non-UUID is a validation error.
 */
export function parseIdempotencyKey(raw: string | string[] | undefined, required: boolean): string | undefined {
  if (raw === undefined) {
    if (required) throw headerIssue(`The ${IDEMPOTENCY_KEY_HEADER} header is required`);
    return undefined;
  }
  const value = Array.isArray(raw) ? raw.join(',') : raw;
  const key = value.trim().toLowerCase();
  if (!UUID_PATTERN.test(key)) throw headerIssue(`${IDEMPOTENCY_KEY_HEADER} must be a single UUID`);
  return key;
}

/** Deterministic JSON: object keys sorted recursively, `undefined` members dropped (they are "not sent"). */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, member]) => member !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, member]) => `${JSON.stringify(key)}:${canonicalJson(member)}`).join(',')}}`;
}

/** SHA-256 (hex) of the canonical form of an already validated and normalized request payload. */
export function hashRequestPayload(payload: unknown): string {
  return createHash('sha256').update(canonicalJson(payload)).digest('hex');
}

/** 409 for a key that was already used with a different payload. Carries no data of the first request. */
export function idempotencyKeyConflict(subject = 'order'): AppError {
  return AppError.conflict(`This Idempotency-Key was already used with a different request. Use a new key for a new ${subject}.`, {
    reason: 'IDEMPOTENCY_KEY_CONFLICT',
  });
}
