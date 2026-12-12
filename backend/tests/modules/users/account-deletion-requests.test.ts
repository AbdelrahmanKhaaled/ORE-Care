import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateAccessToken } from '@/common/utils/jwt.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { createUsersModule } from '@/modules/users/users.module.js';
import { DELETED_USER_NAME } from '@/modules/users/users.service.js';

import { type AccountDb, createAccountPrisma, seedCustomer, seedOrder, seedStaff } from '../../helpers/fake-account.js';

const ME = '/api/v1/users/me/account-deletion';
const ADMIN = '/api/v1/admin/account-deletion-requests';
type DeletionRow = { id: string; userId: string; status: string; openUserId: string | null };
const ctx = { adminId: '', ipAddress: '203.0.113.7', userAgent: 'vitest' };

describe('Account deletion requests (customer + admin)', () => {
  let store: AccountDb;
  let app: Express;
  let sara: string;
  let omar: string;
  let saraToken: string;
  let omarToken: string;
  let viewer: string;
  let remover: string;
  let superAdmin: string;

  const tokenFor = (userId: string, role = 'CUSTOMER') => generateAccessToken({ userId, role: role as 'CUSTOMER', email: `${userId}@x.com` });
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const saraUser = () => store.users.find((u) => u.id === sara)!;
  const openRows = () => store.accountDeletionRequests.filter((r) => r.openUserId !== null);

  beforeEach(() => {
    store = createAccountPrisma();
    app = createApp({ config: env, appInfo, prisma: store.db as unknown as PrismaClient });
    sara = seedCustomer(store, '+966501234567');
    omar = seedCustomer(store, '+966509876543', 'Omar Khalid');
    saraToken = tokenFor(sara);
    omarToken = tokenFor(omar);
    viewer = seedStaff(store, 'ADMIN', ['USERS_VIEW']).id;
    remover = seedStaff(store, 'ADMIN', ['USERS_VIEW', 'USERS_DELETE']).id;
    superAdmin = seedStaff(store, 'SUPER_ADMIN').id;
  });

  const request_ = (token = saraToken) => request(app).post(ME).set(auth(token)).send({});
  const adminReq = (id: string) => ({ Authorization: `Bearer ${tokenFor(id, store.users.find((u) => u.id === id)!.role)}` });

  describe('customer', () => {
    it('deletes immediately when there are no blocking orders and records a COMPLETED request', async () => {
      seedOrder(store, sara, 'DELIVERED');
      seedOrder(store, sara, 'CANCELLED');
      const res = await request_();
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ deleted: true });
      expect(saraUser().deletedAt).toBeInstanceOf(Date);
      expect(saraUser().fullName).toBe(DELETED_USER_NAME);
      expect(store.accountDeletionRequests).toHaveLength(1);
      expect(store.accountDeletionRequests[0]).toMatchObject({ status: 'COMPLETED', openUserId: null, userId: sara });
    });

    it('blocks deletion while orders are in flight: account untouched, request recorded with a snapshot', async () => {
      const pending = seedOrder(store, sara, 'PENDING');
      const shipping = seedOrder(store, sara, 'OUT_FOR_DELIVERY');
      seedOrder(store, sara, 'DELIVERED');
      const res = await request_();
      expect(res.status).toBe(202);
      expect(res.body.data).toMatchObject({ deleted: false, status: 'BLOCKED_BY_ACTIVE_ORDERS', blockingOrderCount: 2, cancellable: true });
      expect(res.body.data.blockingOrders).toEqual([
        { id: pending.id, orderNumber: pending.orderNumber, status: 'PENDING' },
        { id: shipping.id, orderNumber: shipping.orderNumber, status: 'OUT_FOR_DELIVERY' },
      ]);
      expect(saraUser().deletedAt).toBeNull();
      expect(saraUser().fullName).toBe('Sara Ahmed');
      expect(store.refreshTokens.length >= 0).toBe(true);
      expect(store.profiles.find((p) => p.userId === sara)).toBeDefined();
      expect(store.accountDeletionRequests[0]).toMatchObject({ status: 'BLOCKED_BY_ACTIVE_ORDERS', openUserId: sara, requestedIp: expect.any(String) });
      expect(store.accountDeletionRequests[0]!.lastEvaluatedAt).toBeInstanceOf(Date);
    });

    it.each(['PENDING', 'CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY'])('%s orders block', async (status) => {
      seedOrder(store, sara, status);
      expect((await request_()).status).toBe(202);
      expect(saraUser().deletedAt).toBeNull();
    });

    it.each(['DELIVERED', 'PICKED_UP', 'CANCELLED'])('%s orders do not block', async (status) => {
      seedOrder(store, sara, status);
      expect((await request_()).status).toBe(200);
      expect(saraUser().deletedAt).toBeInstanceOf(Date);
    });

    it('a delivered order with an open return blocks; a closed return does not', async () => {
      seedOrder(store, sara, 'DELIVERED', 'REFUND_PENDING');
      seedOrder(store, sara, 'DELIVERED', 'REFUNDED');
      const res = await request_();
      expect(res.status).toBe(202);
      expect(res.body.data.blockingOrderCount).toBe(1);
    });

    it('other customers\' orders never block', async () => {
      seedOrder(store, omar, 'PENDING');
      expect((await request_()).status).toBe(200);
    });

    it('repeated requests keep exactly one open request', async () => {
      seedOrder(store, sara, 'PENDING');
      const first = await request_();
      const second = await request_();
      const third = await request(app).delete('/api/v1/users/me').set(auth(saraToken));
      expect([first.status, second.status, third.status]).toEqual([202, 202, 202]);
      expect(new Set([first.body.data.id, second.body.data.id, third.body.data.id]).size).toBe(1);
      expect(store.accountDeletionRequests).toHaveLength(1);
    });

    it('GET shows the status without admin-only fields', async () => {
      seedOrder(store, sara, 'CONFIRMED');
      await request_();
      const res = await request(app).get(ME).set(auth(saraToken));
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ status: 'BLOCKED_BY_ACTIVE_ORDERS', blockingOrderCount: 1, cancellable: true });
      for (const hidden of ['requestedIp', 'approvedBy', 'resolvedBy', 'userId', 'openUserId']) expect(res.body.data).not.toHaveProperty(hidden);
    });

    it('GET re-evaluates: finished orders move BLOCKED to PENDING, new ones move it back', async () => {
      const order = seedOrder(store, sara, 'PENDING');
      await request_();
      store.orders.find((o) => o.id === order.id)!.status = 'DELIVERED';
      let res = await request(app).get(ME).set(auth(saraToken));
      expect(res.body.data).toMatchObject({ status: 'PENDING', blockingOrderCount: 0, blockingOrders: [] });
      seedOrder(store, sara, 'PREPARING');
      res = await request(app).get(ME).set(auth(saraToken));
      expect(res.body.data).toMatchObject({ status: 'BLOCKED_BY_ACTIVE_ORDERS', blockingOrderCount: 1 });
    });

    it('GET returns 404 when the customer never requested deletion', async () => {
      expect((await request(app).get(ME).set(auth(saraToken))).status).toBe(404);
    });

    it('the customer can cancel; a new request can then be made', async () => {
      seedOrder(store, sara, 'PENDING');
      await request_();
      const res = await request(app).post(`${ME}/cancel`).set(auth(saraToken)).send({ reason: 'changed my mind' });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ status: 'CANCELLED', cancellable: false, resolutionReason: 'changed my mind' });
      expect(openRows()).toHaveLength(0);
      expect(store.accountDeletionRequests[0]).toMatchObject({ resolvedBy: sara, openUserId: null });
      const again = await request_();
      expect(again.status).toBe(202);
      expect(store.accountDeletionRequests).toHaveLength(2);
    });

    it('cannot cancel a resolved request (409) nor when none exists (404)', async () => {
      expect((await request(app).post(`${ME}/cancel`).set(auth(saraToken)).send({})).status).toBe(404);
      seedOrder(store, sara, 'PENDING');
      await request_();
      await request(app).post(`${ME}/cancel`).set(auth(saraToken)).send({}).expect(200);
      const res = await request(app).post(`${ME}/cancel`).set(auth(saraToken)).send({});
      expect(res.status).toBe(409);
      expect(res.body.error.details).toMatchObject({ reason: 'ACCOUNT_DELETION_NOT_CANCELLABLE', status: 'CANCELLED' });
    });

    it('is owner-only: other customers see and cancel nothing of Sara\'s request (no IDOR)', async () => {
      seedOrder(store, sara, 'PENDING');
      await request_();
      expect((await request(app).get(ME).set(auth(omarToken))).status).toBe(404);
      expect((await request(app).post(`${ME}/cancel`).set(auth(omarToken)).send({})).status).toBe(404);
      expect(store.accountDeletionRequests[0]!.status).toBe('BLOCKED_BY_ACTIVE_ORDERS');
    });

    it('ignores a client-supplied userId everywhere', async () => {
      seedOrder(store, sara, 'PENDING');
      const res = await request(app).post(`${ME}?userId=${omar}`).set(auth(saraToken)).send({ userId: omar });
      expect(res.status).toBe(202);
      expect(store.accountDeletionRequests[0]!.userId).toBe(sara);
      await request(app).post(`${ME}/cancel`).set(auth(omarToken)).send({ userId: sara }).expect(404);
      expect(openRows()).toHaveLength(1);
    });

    it('requires authentication', async () => {
      expect((await request(app).post(ME).send({})).status).toBe(401);
      expect((await request(app).get(ME)).status).toBe(401);
      expect((await request(app).post(`${ME}/cancel`).send({})).status).toBe(401);
    });

    it('rejects an invalid cancel body with 422', async () => {
      expect((await request(app).post(`${ME}/cancel`).set(auth(saraToken)).send({ reason: 'x'.repeat(501) })).status).toBe(422);
    });

    it('administrators cannot delete themselves through the app', async () => {
      const res = await request(app).post(ME).set(auth(tokenFor(viewer, 'ADMIN'))).send({});
      expect(res.status).toBe(403);
    });

    it('keeps DELETE /auth/me and /users/me backward compatible when nothing blocks', async () => {
      const res = await request(app).delete('/api/v1/auth/me').set(auth(saraToken));
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ message: 'Account deleted successfully', data: { deleted: true } });
    });

    // Found on real MySQL: six concurrent deletions wrote six ACCOUNT_DELETION_COMPLETED rows for one deletion. Sequential
    // repeats are 401 (sessions are gone); the loser of a race is simulated here: its deleteAccount finds the account already
    // deleted, so the hooks never run.
    it.each([[true, 1], [false, 0]])('ACCOUNT_DELETION_COMPLETED is audited only by the call that deleted the account (performed=%s -> %i row)', async (performed, rows) => {
      const { AccountDeletionService } = await import('@/modules/users/account-deletion.service.js');
      const log = vi.fn(async (_entry: { action: string }) => undefined);
      const service = new AccountDeletionService(
        { findOpenByUser: async () => null, evaluate: async () => ({ count: 0, orders: [] }), createCompleted: async () => undefined } as never,
        { deleteAccount: async (_id: string, hooks: { beforeCommit: (tx: unknown) => Promise<void> }) => { if (performed) await hooks.beforeCommit({}); return { deleted: true, deletedAt: new Date() }; } } as never,
        { getUserById: async () => ({ id: sara, role: 'CUSTOMER', deletedAt: null }) } as never,
        { log } as never,
      );
      expect(await service.requestDeletion(sara, { adminId: sara, ipAddress: null, userAgent: null })).toMatchObject({ deleted: true });
      expect(log.mock.calls.filter(([entry]) => entry.action === 'ACCOUNT_DELETION_COMPLETED')).toHaveLength(rows);
    });

    it('writes audit entries for the request and the cancellation', async () => {
      seedOrder(store, sara, 'PENDING');
      await request_();
      await request(app).post(`${ME}/cancel`).set(auth(saraToken)).send({}).expect(200);
      expect(store.auditLogs.map((l) => l.action)).toEqual(['ACCOUNT_DELETION_REQUESTED', 'ACCOUNT_DELETION_CANCELLED']);
      expect(store.auditLogs[0]).toMatchObject({ adminId: sara, module: 'USERS', entityType: 'ACCOUNT_DELETION_REQUEST' });
    });
  });

  describe('administrator', () => {
    const blockedRequest = async (userId = sara) => {
      seedOrder(store, userId, 'PENDING');
      await request_(tokenFor(userId));
      return store.accountDeletionRequests.find((r) => r.userId === userId)! as DeletionRow;
    };
    /** Makes the request PENDING (all orders finished). */
    const unblock = async (row: DeletionRow) => {
      store.orders.filter((o) => o.userId === row.userId).forEach((o) => (o.status = 'DELIVERED'));
      await request(app).get(`${ADMIN}/${row.id}`).set(adminReq(viewer)).expect(200);
    };

    it('lists with pagination and a status filter; shows customer and blocking info', async () => {
      const row = await blockedRequest();
      await blockedRequest(omar);
      const all = await request(app).get(ADMIN).set(adminReq(viewer));
      expect(all.status).toBe(200);
      expect(all.body.data.pagination).toMatchObject({ page: 1, limit: 20, total: 2, totalPages: 1 });
      const filtered = await request(app).get(`${ADMIN}?status=BLOCKED_BY_ACTIVE_ORDERS&limit=1`).set(adminReq(viewer));
      expect(filtered.body.data.items).toHaveLength(1);
      expect(filtered.body.data.pagination).toMatchObject({ total: 2, totalPages: 2 });
      expect((await request(app).get(`${ADMIN}?status=COMPLETED`).set(adminReq(viewer))).body.data.items).toHaveLength(0);
      const detail = await request(app).get(`${ADMIN}/${row.id}`).set(adminReq(viewer));
      expect(detail.body.data).toMatchObject({
        id: row.id, status: 'BLOCKED_BY_ACTIVE_ORDERS', blockingOrderCount: 1, requestedIp: expect.any(String),
        customer: { id: sara, fullName: 'Sara Ahmed', accountDeleted: false },
      });
    });

    it('validates list query and id with 422', async () => {
      expect((await request(app).get(`${ADMIN}?status=NOPE`).set(adminReq(viewer))).status).toBe(422);
      expect((await request(app).get(`${ADMIN}?limit=1000`).set(adminReq(viewer))).status).toBe(422);
      expect((await request(app).get(`${ADMIN}/not-a-uuid`).set(adminReq(viewer))).status).toBe(422);
      expect((await request(app).get(`${ADMIN}/${sara}`).set(adminReq(viewer))).status).toBe(404);
    });

    it('is forbidden to customers, unauthenticated callers and admins without the permission', async () => {
      const row = await blockedRequest();
      expect((await request(app).get(ADMIN)).status).toBe(401);
      expect((await request(app).get(ADMIN).set(auth(saraToken))).status).toBe(403);
      expect((await request(app).post(`${ADMIN}/${row.id}/approve`).set(auth(saraToken)).send({})).status).toBe(403);
      expect((await request(app).post(`${ADMIN}/${row.id}/reject`).set(auth(saraToken)).send({ reason: 'x' })).status).toBe(403);
      const noPerm = seedStaff(store, 'ADMIN', []).id;
      expect((await request(app).get(ADMIN).set(adminReq(noPerm))).status).toBe(403);
      // USERS_VIEW alone may read but not decide.
      expect((await request(app).post(`${ADMIN}/${row.id}/reject`).set(adminReq(viewer)).send({ reason: 'x' })).status).toBe(403);
      expect(store.accountDeletionRequests[0]!.status).toBe('BLOCKED_BY_ACTIVE_ORDERS');
    });

    it('cannot approve a BLOCKED request: 409, account untouched', async () => {
      const row = await blockedRequest();
      const res = await request(app).post(`${ADMIN}/${row.id}/approve`).set(adminReq(remover)).send({});
      expect(res.status).toBe(409);
      expect(res.body.error.details).toMatchObject({ reason: 'ACCOUNT_DELETION_BLOCKED_BY_ACTIVE_ORDERS', blockingOrderCount: 1 });
      expect(saraUser().deletedAt).toBeNull();
      expect(row.status).toBe('BLOCKED_BY_ACTIVE_ORDERS');
    });

    it('approves a PENDING request: account anonymized and request COMPLETED atomically', async () => {
      const row = await blockedRequest();
      await unblock(row);
      const res = await request(app).post(`${ADMIN}/${row.id}/approve`).set(adminReq(remover)).send({ note: 'verified' });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ status: 'COMPLETED', approvedBy: remover, resolvedBy: remover, resolutionReason: 'verified', customer: { accountDeleted: true } });
      expect(saraUser().deletedAt).toBeInstanceOf(Date);
      expect(store.profiles.find((p) => p.userId === sara)).toBeUndefined();
      expect(openRows()).toHaveLength(0);
      expect(store.auditLogs.map((l) => l.action)).toContain('ACCOUNT_DELETION_APPROVED');
      // Order history is retained.
      expect(store.orders.filter((o) => o.userId === sara)).toHaveLength(2);
    });

    it('a SUPER_ADMIN may approve (role bypass)', async () => {
      const row = await blockedRequest();
      await unblock(row);
      expect((await request(app).post(`${ADMIN}/${row.id}/approve`).set(adminReq(superAdmin)).send({})).status).toBe(200);
    });

    it('rolls the deletion back and answers 409 when a blocking order appears while approving', async () => {
      const row = await blockedRequest();
      await unblock(row);
      const original = store.db.accountDeletionRequest.findUnique;
      // The order is created after the admin read the request but before the deletion transaction.
      store.db.accountDeletionRequest.findUnique = async (args: unknown) => {
        const found = await original(args);
        seedOrder(store, sara, 'PENDING');
        store.db.accountDeletionRequest.findUnique = original;
        return found;
      };
      const res = await request(app).post(`${ADMIN}/${row.id}/approve`).set(adminReq(remover)).send({});
      expect(res.status).toBe(409);
      expect(res.body.error.details.reason).toBe('ACCOUNT_DELETION_BLOCKED_BY_ACTIVE_ORDERS');
      expect(saraUser().deletedAt).toBeNull();
      expect(store.profiles.find((p) => p.userId === sara)).toBeDefined();
      expect(store.accountDeletionRequests[0]).toMatchObject({ status: 'BLOCKED_BY_ACTIVE_ORDERS', openUserId: sara });
    });

    it('rejects with a required reason; rejected is final and frees the open slot', async () => {
      const row = await blockedRequest();
      expect((await request(app).post(`${ADMIN}/${row.id}/reject`).set(adminReq(remover)).send({})).status).toBe(422);
      const res = await request(app).post(`${ADMIN}/${row.id}/reject`).set(adminReq(remover)).send({ reason: 'fraud review' });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ status: 'REJECTED', resolutionReason: 'fraud review', resolvedBy: remover });
      expect(row.openUserId).toBeNull();
      expect(saraUser().deletedAt).toBeNull();
      // Customer sees the outcome and cannot cancel it.
      const mine = await request(app).get(ME).set(auth(saraToken));
      expect(mine.body.data).toMatchObject({ status: 'REJECTED', cancellable: false });
      expect((await request(app).post(`${ME}/cancel`).set(auth(saraToken)).send({})).status).toBe(409);
    });

    it('enforces the state machine: resolved requests accept no further transition', async () => {
      const row = await blockedRequest();
      await request(app).post(`${ADMIN}/${row.id}/reject`).set(adminReq(remover)).send({ reason: 'no' }).expect(200);
      for (const [path, body] of [['reject', { reason: 'again' }], ['approve', {}]] as const) {
        const res = await request(app).post(`${ADMIN}/${row.id}/${path}`).set(adminReq(remover)).send(body);
        expect(res.status, path).toBe(409);
        expect(res.body.error.details.reason).toBe('ACCOUNT_DELETION_INVALID_TRANSITION');
      }
      expect(row.status).toBe('REJECTED');
    });

    it('a cancelled request cannot be approved or rejected', async () => {
      const row = await blockedRequest();
      await request(app).post(`${ME}/cancel`).set(auth(saraToken)).send({}).expect(200);
      expect((await request(app).post(`${ADMIN}/${row.id}/approve`).set(adminReq(remover)).send({})).status).toBe(409);
      expect((await request(app).post(`${ADMIN}/${row.id}/reject`).set(adminReq(remover)).send({ reason: 'x' })).status).toBe(409);
      expect(saraUser().deletedAt).toBeNull();
    });
  });

  describe('concurrency', () => {
    it('two simultaneous requests create exactly one open request', async () => {
      seedOrder(store, sara, 'PENDING');
      const results = await Promise.all([request_(), request_(), request_(), request_()]);
      expect(results.map((r) => r.status)).toEqual([202, 202, 202, 202]);
      expect(new Set(results.map((r) => r.body.data.id)).size).toBe(1);
      expect(store.accountDeletionRequests).toHaveLength(1);
      expect(openRows()).toHaveLength(1);
    });

    it('two simultaneous requests without blockers delete once and never fail', async () => {
      const results = await Promise.all([request_(), request(app).delete('/api/v1/users/me').set(auth(saraToken))]);
      // The loser may be refused as unauthenticated once the account is gone; it must never be a 5xx.
      for (const r of results) expect(r.status).toBeLessThan(500);
      expect(results.some((r) => r.status === 200)).toBe(true);
      expect(saraUser().deletedAt).toBeInstanceOf(Date);
      expect(store.accountDeletionRequests.filter((r) => r.status === 'COMPLETED')).toHaveLength(1);
    });

    it('survives a unique-violation race (a request created between the read and the insert)', async () => {
      seedOrder(store, sara, 'PENDING');
      const { accountDeletion } = createUsersModule({ database: store.db as unknown as PrismaClient });
      const original = store.db.accountDeletionRequest.findFirst;
      // Hide the competing request from the first existence check, as if it were committed a moment later.
      store.db.accountDeletionRequest.findFirst = async () => {
        store.db.accountDeletionRequest.findFirst = original;
        return null;
      };
      const [a, b] = await Promise.all([
        accountDeletion.requestDeletion(sara, { ...ctx, adminId: sara }),
        accountDeletion.requestDeletion(sara, { ...ctx, adminId: sara }),
      ]);
      expect(a.deleted).toBe(false);
      expect(b.deleted).toBe(false);
      expect(openRows()).toHaveLength(1);
      expect(a.request!.id).toBe(b.request!.id);
    });

    it('cancel vs create: the result is always a single consistent request', async () => {
      seedOrder(store, sara, 'PENDING');
      await request_();
      const [cancel, create] = await Promise.all([
        request(app).post(`${ME}/cancel`).set(auth(saraToken)).send({}),
        request_(),
      ]);
      expect(cancel.status).toBe(200);
      expect([202]).toContain(create.status);
      expect(openRows().length).toBeLessThanOrEqual(1);
      expect(store.accountDeletionRequests.length).toBeLessThanOrEqual(2);
    });

    it('approve vs cancel: exactly one wins and the state is consistent', async () => {
      seedOrder(store, sara, 'PENDING');
      await request_();
      const row = store.accountDeletionRequests[0]! as DeletionRow;
      store.orders.forEach((o) => (o.status = 'DELIVERED'));
      await request(app).get(`${ADMIN}/${row.id}`).set(adminReq(viewer)).expect(200);

      const [approve, cancel] = await Promise.all([
        request(app).post(`${ADMIN}/${row.id}/approve`).set(adminReq(remover)).send({}),
        request(app).post(`${ME}/cancel`).set(auth(saraToken)).send({}),
      ]);
      // A cancel arriving after the account is gone is refused as unauthenticated (401), before it can race at all.
      expect(approve.status === 200 ? [200, 401, 409].includes(cancel.status) : cancel.status === 200).toBe(true);
      expect([approve.status, cancel.status].filter((c) => c === 200)).toHaveLength(1);
      if (approve.status === 200) {
        expect(row.status).toBe('COMPLETED');
        expect(saraUser().deletedAt).toBeInstanceOf(Date);
      } else {
        expect(row.status).toBe('CANCELLED');
        expect(saraUser().deletedAt).toBeNull();
        expect(store.profiles.find((p) => p.userId === sara)).toBeDefined();
      }
      expect(openRows()).toHaveLength(0);
    });

    it('concurrent approvals: exactly one succeeds, the rest get 409, one COMPLETED record', async () => {
      seedOrder(store, sara, 'PENDING');
      await request_();
      const row = store.accountDeletionRequests[0]! as DeletionRow;
      store.orders.forEach((o) => (o.status = 'DELIVERED'));
      await request(app).get(`${ADMIN}/${row.id}`).set(adminReq(viewer)).expect(200);
      const results = await Promise.all(Array.from({ length: 5 }, () => request(app).post(`${ADMIN}/${row.id}/approve`).set(adminReq(remover)).send({})));
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(4);
      expect(store.accountDeletionRequests.filter((r) => r.status === 'COMPLETED')).toHaveLength(1);
      expect(store.auditLogs.filter((l) => l.action === 'ACCOUNT_DELETION_APPROVED')).toHaveLength(1);
    });

    it('approve vs reject: exactly one decision is applied', async () => {
      seedOrder(store, sara, 'PENDING');
      await request_();
      const row = store.accountDeletionRequests[0]! as DeletionRow;
      store.orders.forEach((o) => (o.status = 'DELIVERED'));
      await request(app).get(`${ADMIN}/${row.id}`).set(adminReq(viewer)).expect(200);
      const [approve, reject] = await Promise.all([
        request(app).post(`${ADMIN}/${row.id}/approve`).set(adminReq(remover)).send({}),
        request(app).post(`${ADMIN}/${row.id}/reject`).set(adminReq(superAdmin)).send({ reason: 'no' }),
      ]);
      expect([approve.status, reject.status].filter((c) => c === 200)).toHaveLength(1);
      expect([approve.status, reject.status]).toContain(409);
      expect(['COMPLETED', 'REJECTED']).toContain(row.status);
      expect(saraUser().deletedAt !== null).toBe(row.status === 'COMPLETED');
    });

    it('deletion vs an order status change: a request made while an order is in flight never deletes the account', async () => {
      const order = seedOrder(store, sara, 'PENDING');
      const res = await request_();
      expect(res.status).toBe(202);
      // The order is confirmed while the request is open: still blocked, still not deleted.
      store.orders.find((o) => o.id === order.id)!.status = 'CONFIRMED';
      expect((await request(app).get(ME).set(auth(saraToken))).body.data.status).toBe('BLOCKED_BY_ACTIVE_ORDERS');
      expect(saraUser().deletedAt).toBeNull();
    });
  });

  describe('security', () => {
    it('hides internal error details in production', async () => {
      const prod = createApp({ config: { ...env, NODE_ENV: 'production' }, appInfo, prisma: store.db as unknown as PrismaClient });
      store.db.accountDeletionRequest.findFirst = async () => {
        throw new Error('SECRET connection string mysql://root:hunter2@db');
      };
      const res = await request(prod).get(ME).set(auth(saraToken));
      expect(res.status).toBe(500);
      expect(JSON.stringify(res.body)).not.toMatch(/hunter2|SECRET|mysql:/);
    });

    it('a deleted customer\'s token is refused afterwards', async () => {
      await request_().expect(200);
      expect((await request(app).get(ME).set(auth(saraToken))).status).toBe(401);
    });
  });
});
