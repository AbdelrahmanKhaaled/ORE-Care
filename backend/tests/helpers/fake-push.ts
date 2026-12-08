import type { BatchResponse, MulticastMessage } from 'firebase-admin/messaging';
import { vi } from 'vitest';

export interface DeviceTokenRow {
  id: string;
  userId: string;
  tokenHash: string;
  token: string;
  platform: 'ANDROID' | 'IOS';
  lastSeenAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

type Where = Record<string, unknown> | undefined;
type Users = Array<{ id: string; deletedAt?: Date | null }>;

function matchesIn(value: unknown, condition: unknown): boolean {
  if (condition === undefined) return true;
  if (condition && typeof condition === 'object' && 'in' in condition) return (condition as { in: unknown[] }).in.includes(value);
  if (condition && typeof condition === 'object' && 'gt' in condition) return String(value) > String((condition as { gt: unknown }).gt);
  return value === condition;
}

/**
 * In-memory `prisma.deviceToken` covering what DeviceTokensRepository uses. `users` backs the
 * `user: { deletedAt: null }` relation filter.
 */
export function createDeviceTokenModel(users: Users, rows: DeviceTokenRow[] = []) {
  const matches = (row: DeviceTokenRow, where: Where): boolean => {
    if (!where) return true;
    const { user, ...fields } = where as { user?: { deletedAt?: null } } & Record<string, unknown>;
    if (user && 'deletedAt' in user) {
      const owner = users.find((u) => u.id === row.userId);
      if (!owner || owner.deletedAt) return false;
    }
    return Object.entries(fields).every(([key, condition]) => matchesIn(row[key as keyof DeviceTokenRow], condition));
  };
  const pick = (row: DeviceTokenRow, select?: Record<string, boolean>) =>
    select ? Object.fromEntries(Object.keys(select).map((key) => [key, row[key as keyof DeviceTokenRow]])) : { ...row };

  const model = {
    findUnique: vi.fn(async ({ where, select }: { where: { tokenHash: string }; select?: Record<string, boolean> }) => {
      const row = rows.find((r) => r.tokenHash === where.tokenHash);
      return row ? pick(row, select) : null;
    }),
    upsert: vi.fn(async ({ where, create, update, select }: {
      where: { tokenHash: string };
      create: Omit<DeviceTokenRow, 'lastSeenAt' | 'createdAt' | 'updatedAt'>;
      update: Partial<DeviceTokenRow>;
      select?: Record<string, boolean>;
    }) => {
      const now = new Date();
      let row = rows.find((r) => r.tokenHash === where.tokenHash);
      if (row) Object.assign(row, update, { updatedAt: now });
      else {
        row = { ...create, lastSeenAt: now, createdAt: now, updatedAt: now };
        rows.push(row);
      }
      return pick(row, select);
    }),
    deleteMany: vi.fn(async ({ where }: { where?: Where }) => {
      const removed = rows.filter((row) => matches(row, where));
      for (const row of removed) rows.splice(rows.indexOf(row), 1);
      return { count: removed.length };
    }),
    findMany: vi.fn(async ({ where, take, select }: { where?: Where; take?: number; select?: Record<string, boolean> }) =>
      rows
        .filter((row) => matches(row, where))
        .sort((a, b) => a.id.localeCompare(b.id))
        .slice(0, take ?? rows.length)
        .map((row) => pick(row, select)),
    ),
  };
  return { rows, model };
}

/** Per-token FCM outcome: omitted = success; otherwise the firebase-admin error code returned for that token. */
export type FcmOutcome = Record<string, string>;

/** Stand-in for firebase-admin's Messaging: records every multicast and answers per token. */
export function createFakeMessaging(outcomes: FcmOutcome = {}) {
  const sent: MulticastMessage[] = [];
  const sendEachForMulticast = vi.fn(async (message: MulticastMessage): Promise<BatchResponse> => {
    sent.push(message);
    const responses = message.tokens.map((token) => {
      const code = outcomes[token];
      return code
        ? { success: false, error: Object.assign(new Error(`FCM error for token`), { code }) as never }
        : { success: true, messageId: `projects/test/messages/${sent.length}` };
    });
    const successCount = responses.filter((r) => r.success).length;
    return { responses, successCount, failureCount: responses.length - successCount };
  });
  return { sent, outcomes, sendEachForMulticast };
}
