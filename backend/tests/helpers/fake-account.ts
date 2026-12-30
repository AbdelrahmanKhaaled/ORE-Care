import { AsyncLocalStorage } from 'node:async_hooks';

import { vi } from 'vitest';

import { hashPasswordSync } from '@/common/utils/password.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';

import { createBiometricModels } from './fake-biometric.js';
import { createDeviceTokenModel, type DeviceTokenRow } from './fake-push.js';

export type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export const PASSWORD = 'Glow2026';

/** In-memory Prisma covering auth, users, device tokens, biometric keys and the tables account deletion touches. */
export function createAccountPrisma() {
  const users: Row[] = [];
  const profiles: Row[] = [];
  const refreshTokens: Row[] = [];
  const deviceTokens: DeviceTokenRow[] = [];
  const otps: Row[] = [];
  const orders: Row[] = [];
  const loyaltyAccounts: Row[] = [];
  const personal: Record<string, Row[]> = {
    address: [], cart: [], wishlistItem: [], notification: [], routine: [], skinProfile: [],
    aiAnalysisSession: [], skinQuestionnaireResponse: [],
    customerOwnedProduct: [], skinPersonalizationConsent: [], recommendationEvent: [], backgroundJob: [],
  };

  const whereMatches = (row: Row, where: Row = {}): boolean =>
    Object.entries(where).every(([key, condition]) => {
      if (key === 'OR') return (condition as Row[]).some((w) => whereMatches(row, w));
      return row[key] === condition;
    });
  const deleteWhere = (rows: Row[], where: Row) => {
    const removed = rows.filter((row) => whereMatches(row, where));
    for (const row of removed) rows.splice(rows.indexOf(row), 1);
    return { count: removed.length };
  };
  const withProfile = (user: Row | undefined) =>
    user ? { ...user, profile: profiles.find((p) => p.userId === user.id) ?? null } : null;
  const accountDeletionRequests: Row[] = [];
  const auditLogs: Row[] = [];
  const grantedPermissions = new Map<string, Set<string>>();

  // Serializable fake: transactions run one at a time and roll back by restoring a snapshot; statements that run
  // outside a transaction on the deletion tables wait for the running transaction.
  const txContext = new AsyncLocalStorage<boolean>();
  let tail: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(work: () => Promise<T>): Promise<T> => {
    const run = tail.then(work, work);
    tail = run.catch(() => undefined);
    return run;
  };
  const locked = <T>(work: () => Promise<T>): Promise<T> => (txContext.getStore() ? work() : exclusive(work));

  /** Where-matching for the deletion tables: equality, null, { in }, { not }, OR and one level of `is` relations. */
  const matches = (row: Row, where: Row = {}): boolean =>
    Object.entries(where).every(([key, cond]) => {
      if (key === 'OR') return (cond as Row[]).some((w) => matches(row, w));
      const value = row[key];
      if (cond === null) return value === null || value === undefined;
      if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
        const c = cond as Row;
        if ('is' in c) return value ? matches(value as Row, c.is as Row) : false;
        if ('in' in c) return (c.in as unknown[]).includes(value);
        if ('not' in c) return value !== c.not;
        return value ? matches(value as Row, c) : false;
      }
      return value === cond;
    });
  const byRequestedAtDesc = (a: Row, b: Row) =>
    b.requestedAt.getTime() - a.requestedAt.getTime() || (b.id < a.id ? -1 : 1);
  const withRequestUser = (row: Row, include?: Row) =>
    include?.user
      ? { ...row, user: (() => { const u = users.find((x) => x.id === row.userId)!; return { id: u.id, fullName: u.fullName, phoneE164: u.phoneE164, email: u.email ?? null, deletedAt: u.deletedAt ?? null }; })() }
      : { ...row };

  const biometric = createBiometricModels((userId) => withProfile(users.find((u) => u.id === userId)));

  const db: Row = {
    $queryRaw: vi.fn().mockResolvedValue([{ 1: 1 }]),
    user: {
      findUnique: vi.fn(async ({ where }: Row) => {
        const user = users.find((u) =>
          (where.id && u.id === where.id) || (where.phoneE164 && u.phoneE164 === where.phoneE164) || (where.email && u.email === where.email));
        return withProfile(user);
      }),
      update: vi.fn(async ({ where, data }: Row) => {
        const user = users.find((u) => u.id === where.id);
        if (!user) throw new Error('not found');
        Object.assign(user, data, { updatedAt: new Date() });
        return withProfile(user);
      }),
      updateMany: vi.fn(async ({ where, data }: Row) => {
        const rows = users.filter((u) => u.id === where.id && (where.deletedAt !== null || u.deletedAt === null));
        rows.forEach((u) => Object.assign(u, data, { updatedAt: new Date() }));
        return { count: rows.length };
      }),
    },
    userProfile: { deleteMany: vi.fn(async ({ where }: Row) => deleteWhere(profiles, where)) },
    refreshToken: {
      create: vi.fn(async ({ data }: Row) => {
        const { user, ...rest } = data;
        const row = { revokedAt: null, replacedById: null, createdAt: new Date(), ...rest, userId: user.connect.id };
        refreshTokens.push(row);
        return { ...row };
      }),
      findUnique: vi.fn(async ({ where }: Row) => {
        const row = refreshTokens.find((t) => t.tokenHash === where.tokenHash);
        return row ? { ...row, user: users.find((u) => u.id === row.userId) } : null;
      }),
      update: vi.fn(async ({ where, data }: Row) => {
        const row = refreshTokens.find((t) => t.id === where.id)!;
        Object.assign(row, data);
        return { ...row };
      }),
      // A single conditional UPDATE: every `where` field must match (null = IS NULL).
      updateMany: vi.fn(async ({ where, data }: Row) => {
        const rows = refreshTokens.filter((t) =>
          Object.entries(where as Row).every(([key, value]) => (value === null ? t[key] === null || t[key] === undefined : t[key] === value)));
        rows.forEach((t) => Object.assign(t, data));
        return { count: rows.length };
      }),
      deleteMany: vi.fn(async ({ where }: Row) => deleteWhere(refreshTokens, where)),
    },
    deviceToken: createDeviceTokenModel(users as never, deviceTokens).model,
    biometricCredential: biometric.biometricCredential,
    biometricChallenge: biometric.biometricChallenge,
    otpVerification: {
      deleteMany: vi.fn(async ({ where }: Row) => deleteWhere(otps, where)),
      updateMany: vi.fn(async () => ({ count: 0 })),
      create: vi.fn(async ({ data }: Row) => {
        otps.push({ ...data });
        return { ...data };
      }),
    },
    order: {
      findMany: vi.fn(async ({ where, select }: Row) => {
        const rows = orders.filter((o) => matches(o, where));
        return rows.map((o) => (select ? Object.fromEntries(Object.keys(select).map((k) => [k, o[k]])) : { ...o }));
      }),
    },
    adminPermission: {
      findFirst: vi.fn(async ({ where }: Row) =>
        grantedPermissions.get(where.userId)?.has(where.permission.code) ? { id: 'permission' } : null),
    },
    adminAuditLog: { create: vi.fn(async ({ data }: Row) => { auditLogs.push({ ...data, adminId: data.admin?.connect?.id ?? data.adminId }); return { ...data }; }) },
    accountDeletionRequest: {
      create: vi.fn(({ data }: Row) => locked(async () => {
        if (data.openUserId && accountDeletionRequests.some((r) => r.openUserId === data.openUserId)) {
          throw Object.assign(new Error('Unique constraint failed on uq_account_deletion_open_user'), { code: 'P2002' });
        }
        const now = new Date();
        const row = {
          status: 'PENDING', openUserId: null, blockingOrders: null, blockingOrderCount: 0, lastEvaluatedAt: null,
          requestedAt: now, requestedIp: null, approvedAt: null, approvedBy: null, resolvedAt: null, resolvedBy: null,
          resolutionReason: null, createdAt: now, updatedAt: now, ...data,
        };
        accountDeletionRequests.push(row);
        return { ...row };
      })),
      findFirst: vi.fn(async ({ where, orderBy }: Row) => {
        const rows = accountDeletionRequests.filter((r) => matches(r, where));
        if (orderBy) rows.sort(byRequestedAtDesc);
        return rows[0] ? { ...rows[0] } : null;
      }),
      findUnique: vi.fn(async ({ where, include }: Row) => {
        const row = accountDeletionRequests.find((r) => r.id === where.id);
        return row ? withRequestUser(row, include) : null;
      }),
      findMany: vi.fn(async ({ where, include, skip = 0, take }: Row) => {
        const rows = accountDeletionRequests.filter((r) => matches(r, where)).sort(byRequestedAtDesc);
        return rows.slice(skip, take === undefined ? undefined : skip + take).map((r) => withRequestUser(r, include));
      }),
      count: vi.fn(async ({ where }: Row = {}) => accountDeletionRequests.filter((r) => matches(r, where)).length),
      updateMany: vi.fn(({ where, data }: Row) => locked(async () => {
        const rows = accountDeletionRequests.filter((r) => matches(r, where));
        rows.forEach((r) => Object.assign(r, data, { updatedAt: new Date() }));
        return { count: rows.length };
      })),
    },
    ...Object.fromEntries(Object.entries(personal).map(([name, rows]) => [name, {
      findMany: vi.fn(async ({ where }: Row) => rows.filter((row) => Object.entries(where as Row).every(([key, value]) => (typeof value === 'object' ? row[key] : row[key] === value)))),
      deleteMany: vi.fn(async ({ where }: Row) => deleteWhere(rows, where)),
    }])),
  };
  const snapshotState = () => {
    const tables: Row[][] = [users, profiles, refreshTokens, deviceTokens, otps, orders, loyaltyAccounts, accountDeletionRequests,
      biometric.credentials, biometric.challenges, ...Object.values(personal)];
    return tables.map((table) => ({ table, rows: table.map((row) => ({ ...row })) }));
  };
  db.$transaction = vi.fn(async (work: ((tx: Row) => Promise<unknown>) | Promise<unknown>[]) => {
    if (Array.isArray(work)) return Promise.all(work);
    if (txContext.getStore()) return work(db);
    return exclusive(() =>
      txContext.run(true, async () => {
        const saved = snapshotState();
        try {
          return await work(db);
        } catch (error) {
          for (const { table, rows } of saved) table.splice(0, table.length, ...rows);
          throw error;
        }
      }));
  });

  return {
    db, users, profiles, refreshTokens, deviceTokens, otps, orders, loyaltyAccounts, personal, biometric,
    accountDeletionRequests, auditLogs, grantedPermissions,
  };
}

export type AccountDb = ReturnType<typeof createAccountPrisma>;

export function seedCustomer(store: AccountDb, phoneE164: string, fullName = 'Sara Ahmed') {
  const id = generateUuidV7();
  const now = new Date();
  store.users.push({
    id, fullName, phoneCountryCode: '966', phoneNumber: phoneE164.slice(4), phoneE164, email: `${id.slice(0, 8)}@example.com`,
    passwordHash: hashPasswordSync(PASSWORD), role: 'CUSTOMER', status: 'ACTIVE', phoneVerifiedAt: now,
    termsAcceptedAt: now, lastLoginAt: null, createdAt: now, updatedAt: now, deletedAt: null,
  });
  store.profiles.push({ userId: id, avatarUrl: 'https://cdn.example.com/a.png', gender: 'FEMALE' });
  store.personal.address!.push({ id: generateUuidV7(), userId: id, street: 'King Fahd Rd', recipientPhone: phoneE164 });
  store.personal.cart!.push({ id: generateUuidV7(), userId: id });
  store.personal.wishlistItem!.push({ id: generateUuidV7(), userId: id });
  store.personal.notification!.push({ id: generateUuidV7(), userId: id, title: 'Order received' });
  store.personal.skinQuestionnaireResponse!.push({ id: generateUuidV7(), userId: id });
  store.personal.customerOwnedProduct!.push({ id: generateUuidV7(), userId: id });
  store.personal.recommendationEvent!.push({ id: generateUuidV7(), userId: id });
  store.personal.skinPersonalizationConsent!.push({ id: generateUuidV7(), userId: id });
  store.personal.aiAnalysisSession!.push({ id: generateUuidV7(), userId: id });
  store.otps.push({ id: generateUuidV7(), userId: null, phoneE164, purpose: 'REGISTRATION' });
  // Historical records owned by the account (not touched by deletion).
  store.orders.push({ id: generateUuidV7(), userId: id, orderNumber: `ORE-${id.slice(-6)}`, customerName: fullName, customerPhone: phoneE164 });
  store.loyaltyAccounts.push({ userId: id, balance: 120 });
  return id;
}


/** Adds an order owned by `userId`. `returnStatus` attaches an open/closed return request. */
export function seedOrder(
  store: AccountDb,
  userId: string,
  status: string,
  returnStatus?: string,
): { id: string; orderNumber: string } {
  const id = generateUuidV7();
  const orderNumber = `ORE-${id.slice(-8)}`;
  store.orders.push({
    id, userId, orderNumber, status, createdAt: new Date(Date.now() + store.orders.length),
    returnRequest: returnStatus ? { status: returnStatus } : null,
  });
  return { id, orderNumber };
}

/** An ADMIN (with the given permission codes) or SUPER_ADMIN user, returned with its access token. */
export function seedStaff(store: AccountDb, role: 'ADMIN' | 'SUPER_ADMIN', permissions: string[] = []): { id: string } {
  const id = generateUuidV7();
  store.users.push({
    id, fullName: `${role} user`, phoneE164: `+96655${Math.floor(1000000 + Math.random() * 8999999)}`, email: `${id.slice(0, 8)}@orecare.com`,
    role, status: 'ACTIVE', deletedAt: null,
  });
  store.grantedPermissions.set(id, new Set(permissions));
  return { id };
}
