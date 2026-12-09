import { vi } from 'vitest';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface BiometricCredentialRow {
  id: string;
  userId: string;
  deviceId: string;
  publicKey: string;
  algorithm: string;
  createdAt: Date;
  updatedAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

export interface BiometricChallengeRow {
  id: string;
  credentialId: string;
  challenge: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

/** Optional pauses, to force a precise interleaving of concurrent requests in race tests. */
export interface BiometricHooks {
  /** Awaited by `biometricChallenge.findUnique` before it returns its snapshot. */
  beforeChallengeRead?: () => Promise<void>;
}

/** Ordered record of the writes that decide sign-ins, for race assertions. */
export type BiometricWriteLog = string[];

/**
 * Prisma-style `where` matching for the operators the biometric repository uses: equality, `null` (IS NULL),
 * `{ not: null }` (IS NOT NULL) and `{ gt: Date }`.
 */
export function matchesWhere(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, condition]) => {
    const value = row[key];
    if (condition === null) return value === null || value === undefined;
    if (condition instanceof Date) return value instanceof Date && value.getTime() === condition.getTime();
    if (typeof condition === 'object') {
      if ('not' in condition && condition.not === null) return value !== null && value !== undefined;
      if ('gt' in condition) return value instanceof Date && value.getTime() > (condition.gt as Date).getTime();
      throw new Error(`fake-biometric: unsupported condition on ${key}: ${JSON.stringify(condition)}`);
    }
    return value === condition;
  });
}

/**
 * In-memory `biometricCredential` / `biometricChallenge` models. Conditional writes (`updateMany`, `deleteMany`)
 * match and write without yielding, like one SQL UPDATE under a row lock; deleting a credential cascades to its
 * challenges (the foreign key's ON DELETE CASCADE); `deviceId` is unique (P2002).
 */
export function createBiometricModels(
  findUserWithProfile: (userId: string) => Row | null,
  hooks: BiometricHooks = {},
  log: BiometricWriteLog = [],
) {
  const credentials: BiometricCredentialRow[] = [];
  const challenges: BiometricChallengeRow[] = [];

  const removeWhere = <T extends Row>(rows: T[], predicate: (row: T) => boolean): T[] => {
    const removed = rows.filter(predicate);
    for (const row of removed) rows.splice(rows.indexOf(row), 1);
    return removed;
  };
  const cascade = (removedCredentials: BiometricCredentialRow[]) => {
    const ids = new Set(removedCredentials.map((c) => c.id));
    removeWhere(challenges, (c) => ids.has(c.credentialId));
  };
  const withInclude = (row: BiometricCredentialRow, include?: Row) =>
    include?.user ? { ...row, user: findUserWithProfile(row.userId) } : { ...row };

  const biometricCredential = {
    findUnique: vi.fn(async ({ where, include }: { where: Row; include?: Row }) => {
      const row = credentials.find((c) => (where.id !== undefined ? c.id === where.id : c.deviceId === where.deviceId));
      return row ? withInclude(row, include) : null;
    }),
    create: vi.fn(async ({ data }: { data: Row }) => {
      if (credentials.some((c) => c.deviceId === data.deviceId)) {
        throw Object.assign(new Error('Unique constraint failed on uq_biometric_credentials_device_id'), { code: 'P2002' });
      }
      const now = new Date();
      const row: BiometricCredentialRow = {
        createdAt: now, updatedAt: now, lastUsedAt: null, revokedAt: null, ...(data as Partial<BiometricCredentialRow>),
      } as BiometricCredentialRow;
      credentials.push(row);
      log.push(`credential.create:${row.deviceId}`);
      return { ...row };
    }),
    updateMany: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
      const matched = credentials.filter((c) => matchesWhere(c, where));
      matched.forEach((c) => Object.assign(c, data, { updatedAt: new Date() }));
      if (matched.length > 0) {
        if ('revokedAt' in data && data.revokedAt !== null) log.push('credential.revoke');
        else if ('lastUsedAt' in data) log.push('credential.touch');
        else log.push('credential.update');
      }
      return { count: matched.length };
    }),
    deleteMany: vi.fn(async ({ where }: { where?: Row }) => {
      const removed = removeWhere(credentials, (c) => matchesWhere(c, where));
      cascade(removed);
      if (removed.length > 0) log.push('credential.delete');
      return { count: removed.length };
    }),
  };

  const biometricChallenge = {
    create: vi.fn(async ({ data }: { data: Row }) => {
      const row = { usedAt: null, createdAt: new Date(), ...(data as Partial<BiometricChallengeRow>) } as BiometricChallengeRow;
      challenges.push(row);
      return { ...row };
    }),
    // Returns a snapshot, like a real query, so later writes don't change what the caller read.
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
      const row = challenges.find((c) => c.id === where.id);
      const snapshot = row ? { ...row } : null;
      await hooks.beforeChallengeRead?.();
      return snapshot;
    }),
    updateMany: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
      const matched = challenges.filter((c) => matchesWhere(c, where));
      matched.forEach((c) => Object.assign(c, data));
      if (matched.length > 0) log.push('challenge.consume');
      return { count: matched.length };
    }),
    deleteMany: vi.fn(async ({ where }: { where?: Row }) => ({
      count: removeWhere(challenges, (c) => matchesWhere(c, where)).length,
    })),
  };

  return { biometricCredential, biometricChallenge, credentials, challenges, log };
}

/** A promise gate: `wait()` blocks until `count` callers are waiting, then releases them all together. */
export function barrier(count: number): () => Promise<void> {
  let arrived = 0;
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  return async () => {
    arrived += 1;
    if (arrived >= count) release();
    await released;
  };
}
