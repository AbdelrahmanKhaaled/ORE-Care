import type { Prisma } from '../../generated/prisma/client.js';

export const REDACTED = '[REDACTED]';

const MAX_DEPTH = 6;
const MAX_ARRAY_ITEMS = 100;
const MAX_STRING_LENGTH = 1000;

/** Keys whose values must never be stored in or returned from the audit trail. */
const SENSITIVE_KEY =
  /pass(word|wd|code)?|secret|token|otp|pin$|hash|salt|authorization|cookie|session|api[-_]?key|private[-_]?key|credential|cvv|card[-_]?number|^(payout)?destination$|iban/i;

export function isSensitiveAuditKey(key: string): boolean {
  return SENSITIVE_KEY.test(key);
}

/**
 * Deep-copies an audit payload, replacing sensitive fields with a marker and bounding
 * depth, array length and string length. Applied on write and again on read so legacy
 * rows are protected too.
 */
export function sanitizeAuditValue(value: Prisma.JsonValue | Prisma.InputJsonValue | null | undefined): Prisma.JsonValue {
  return sanitize(value, 0);
}

function sanitize(value: unknown, depth: number): Prisma.JsonValue {
  if (value === null || value === undefined) return null;

  if (typeof value === 'string') {
    return value.length > MAX_STRING_LENGTH ? `${value.slice(0, MAX_STRING_LENGTH)}…` : value;
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return value.toString();

  if (depth >= MAX_DEPTH) return '[TRUNCATED]';

  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY_ITEMS).map((item) => sanitize(item, depth + 1));
  }

  if (typeof value === 'object') {
    const result: Record<string, Prisma.JsonValue> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (nested === undefined) continue;
      result[key] = isSensitiveAuditKey(key) ? REDACTED : sanitize(nested, depth + 1);
    }
    return result;
  }

  return null;
}
