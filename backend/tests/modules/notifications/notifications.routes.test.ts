import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateAccessToken } from '@/common/utils/jwt.js';
import { logger } from '@/common/utils/logger.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import {
  MockNotificationProvider,
  type NotificationProvider,
  type OutgoingNotification,
} from '@/modules/notifications/notification.provider.js';
import { notificationEventKey, notificationIdFromEventKey } from '@/modules/notifications/notification-events.js';
import type { NotificationRealtimeChannel } from '@/modules/notifications/notification-realtime.js';
import { createNotificationsModule } from '@/modules/notifications/notifications.module.js';

interface NotificationFixture {
  id: string;
  userId: string;
  type: string;
  title: string;
  body: string;
  data: unknown;
  readAt: Date | null;
  createdAt: Date;
}

interface NotificationWhere {
  id?: string;
  userId?: string;
  type?: string;
  readAt?: null | { not: null };
}

function createInMemoryNotificationsPrisma() {
  const users: Array<{ id: string; fullName: string; phoneE164: string; role: string; status: string; deletedAt: null }> =
    [];
  const notifications: NotificationFixture[] = [];
  let clock = 0;
  const tick = () => new Date(Date.UTC(2026, 8, 28, 12, 0, 0) + clock++ * 1000);

  const matches = (n: NotificationFixture, where: NotificationWhere) =>
    (where.id === undefined || n.id === where.id) &&
    (where.userId === undefined || n.userId === where.userId) &&
    (where.type === undefined || n.type === where.type) &&
    (where.readAt === undefined || (where.readAt === null ? n.readAt === null : n.readAt !== null));

  const mockPrisma = {
    $queryRaw: vi.fn().mockResolvedValue([{ 1: 1 }]),
    user: {
      findUnique: vi.fn(async ({ where }) => users.find((u) => u.id === where.id) ?? null),
    },
    notification: {
      create: vi.fn(async ({ data }) => {
        if (notifications.some((n) => n.id === data.id)) {
          throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
        }
        const row: NotificationFixture = { data: null, readAt: null, ...data, createdAt: tick() };
        notifications.push(row);
        return { ...row };
      }),
      findMany: vi.fn(async ({ where, skip, take }) =>
        notifications
          .filter((n) => matches(n, where))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
          .slice(skip, skip + take)
          .map((n) => ({ ...n })),
      ),
      count: vi.fn(async ({ where }) => notifications.filter((n) => matches(n, where)).length),
      findUnique: vi.fn(async ({ where }) => {
        const n = notifications.find((x) => x.id === where.id);
        return n ? { ...n } : null;
      }),
      updateMany: vi.fn(async ({ where, data }) => {
        const rows = notifications.filter((n) => matches(n, where));
        for (const row of rows) Object.assign(row, data);
        return { count: rows.length };
      }),
    },
    fixtures: { users, notifications, tick },
  };

  return mockPrisma;
}

type MockPrisma = ReturnType<typeof createInMemoryNotificationsPrisma>;

function seedUser(db: MockPrisma, name: string) {
  const id = generateUuidV7();
  const phoneE164 = `+2010${Math.floor(10000000 + Math.random() * 89999999)}`;
  db.fixtures.users.push({ id, fullName: name, phoneE164, role: 'CUSTOMER', status: 'ACTIVE', deletedAt: null });
  return { id, token: generateAccessToken({ userId: id, phoneE164, email: null, role: 'CUSTOMER' }) };
}

function seedNotification(
  db: MockPrisma,
  userId: string,
  overrides: Partial<Omit<NotificationFixture, 'id' | 'userId'>> = {},
) {
  const row: NotificationFixture = {
    id: generateUuidV7(),
    userId,
    type: 'ORDER_STATUS',
    title: 'Order update',
    body: 'Your order is on the way',
    data: null,
    readAt: null,
    createdAt: db.fixtures.tick(),
    ...overrides,
  };
  db.fixtures.notifications.push(row);
  return row;
}

describe('Notifications Module Integration Tests', () => {
  let app: Express;
  let db: MockPrisma;
  let alice: { id: string; token: string };
  let bob: { id: string; token: string };

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const list = (token: string, query = '') => request(app).get(`/api/notifications${query}`).set(auth(token));

  beforeEach(() => {
    db = createInMemoryNotificationsPrisma();
    app = createApp({ config: env, appInfo, prisma: db as unknown as PrismaClient });
    alice = seedUser(db, 'Alice');
    bob = seedUser(db, 'Bob');
  });

  // ===========================================================================
  // 1. RETRIEVAL
  // ===========================================================================
  describe('Retrieval', () => {
    it('returns an empty list and zero unread count for a new user', async () => {
      const res = await list(alice.token);
      const count = await request(app).get('/api/notifications/unread-count').set(auth(alice.token));

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ items: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } });
      expect(count.body.data).toEqual({ unreadCount: 0 });
    });

    it('returns notifications newest first without internal fields', async () => {
      seedNotification(db, alice.id, { title: 'Older', data: { orderId: 'ORD-1' } });
      seedNotification(db, alice.id, { title: 'Newer', type: 'PROMOTION', readAt: new Date() });

      const res = await list(alice.token);

      expect(res.body.data.items.map((n: { title: string }) => n.title)).toEqual(['Newer', 'Older']);
      expect(res.body.data.items[1]).toEqual({
        id: expect.any(String),
        type: 'ORDER_STATUS',
        title: 'Older',
        message: 'Your order is on the way',
        data: { orderId: 'ORD-1' },
        isRead: false,
        readAt: null,
        createdAt: expect.any(String),
      });
      expect(res.body.data.items[0].isRead).toBe(true);
      expect(res.body.data.items[0].userId).toBeUndefined();
      expect(res.body.data.items[0].body).toBeUndefined();
    });

    it('paginates', async () => {
      for (let i = 0; i < 5; i++) seedNotification(db, alice.id, { title: `N${i}` });

      const res = await list(alice.token, '?page=2&limit=2');

      expect(res.body.data.items.map((n: { title: string }) => n.title)).toEqual(['N2', 'N1']);
      expect(res.body.data.pagination).toEqual({ page: 2, limit: 2, total: 5, totalPages: 3 });
    });

    it('filters by unread status and type', async () => {
      seedNotification(db, alice.id, { title: 'Unread order' });
      seedNotification(db, alice.id, { title: 'Read order', readAt: new Date() });
      seedNotification(db, alice.id, { title: 'Unread promo', type: 'PROMOTION' });

      const unread = await list(alice.token, '?unread=true');
      const read = await list(alice.token, '?unread=false');
      const unreadPromo = await list(alice.token, '?unread=true&type=PROMOTION');

      expect(unread.body.data.items.map((n: { title: string }) => n.title)).toEqual(['Unread promo', 'Unread order']);
      expect(read.body.data.items.map((n: { title: string }) => n.title)).toEqual(['Read order']);
      expect(unreadPromo.body.data.items.map((n: { title: string }) => n.title)).toEqual(['Unread promo']);
    });

    it("isolates users' notifications", async () => {
      seedNotification(db, alice.id, { title: 'For Alice' });
      seedNotification(db, bob.id, { title: 'For Bob' });
      seedNotification(db, bob.id, { title: 'For Bob 2' });

      const aliceRes = await list(alice.token);
      const bobCount = await request(app).get('/api/notifications/unread-count').set(auth(bob.token));

      expect(aliceRes.body.data.items.map((n: { title: string }) => n.title)).toEqual(['For Alice']);
      expect(bobCount.body.data).toEqual({ unreadCount: 2 });
    });

    it('ignores a userId passed in the query', async () => {
      seedNotification(db, bob.id, { title: 'For Bob' });

      const res = await list(alice.token, `?userId=${bob.id}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items).toEqual([]);
    });

    it.each(['?page=0', '?limit=101', '?unread=yes', '?type=EMAIL'])('rejects invalid query %s with 422', async (query) => {
      const res = await list(alice.token, query);

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });
  });

  // ===========================================================================
  // 2. READ STATUS
  // ===========================================================================
  describe('Read status', () => {
    it('marks a single notification as read', async () => {
      const target = seedNotification(db, alice.id);
      const other = seedNotification(db, alice.id);

      const res = await request(app).patch(`/api/notifications/${target.id}/read`).set(auth(alice.token));

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ id: target.id, isRead: true, readAt: expect.any(String) });
      expect(other.readAt).toBeNull();
      const count = await request(app).get('/api/notifications/unread-count').set(auth(alice.token));
      expect(count.body.data.unreadCount).toBe(1);
    });

    it('is idempotent and keeps the original read time', async () => {
      const readAt = new Date(Date.UTC(2026, 0, 1));
      const target = seedNotification(db, alice.id, { readAt });

      const res = await request(app).patch(`/api/notifications/${target.id}/read`).set(auth(alice.token));

      expect(res.status).toBe(200);
      expect(res.body.data.readAt).toBe(readAt.toISOString());
      expect(db.notification.updateMany).not.toHaveBeenCalled();
    });

    it("marks all of the user's unread notifications as read", async () => {
      seedNotification(db, alice.id);
      seedNotification(db, alice.id);
      seedNotification(db, alice.id, { readAt: new Date() });
      const bobs = seedNotification(db, bob.id);

      const res = await request(app).patch('/api/notifications/read-all').set(auth(alice.token));

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ updatedCount: 2 });
      expect(db.fixtures.notifications.filter((n) => n.userId === alice.id && n.readAt === null)).toHaveLength(0);
      expect(bobs.readAt).toBeNull();
    });

    it('returns zero when nothing is unread', async () => {
      const res = await request(app).patch('/api/notifications/read-all').set(auth(alice.token));

      expect(res.body.data).toEqual({ updatedCount: 0 });
    });

    it("cannot modify another user's notification", async () => {
      const bobs = seedNotification(db, bob.id);

      const res = await request(app).patch(`/api/notifications/${bobs.id}/read`).set(auth(alice.token));

      expect(res.status).toBe(404);
      expect(bobs.readAt).toBeNull();
    });

    it('returns 404 for a non-existing notification', async () => {
      const res = await request(app).patch(`/api/notifications/${generateUuidV7()}/read`).set(auth(alice.token));

      expect(res.status).toBe(404);
    });
  });

  // ===========================================================================
  // 3. SECURITY
  // ===========================================================================
  describe('Security', () => {
    it('rejects all routes without authentication with 401', async () => {
      const responses = await Promise.all([
        request(app).get('/api/notifications'),
        request(app).get('/api/notifications/unread-count'),
        request(app).patch('/api/notifications/read-all'),
        request(app).patch(`/api/notifications/${generateUuidV7()}/read`),
      ]);

      for (const res of responses) {
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('UNAUTHORIZED');
      }
    });

    it('rejects an invalid token with 401', async () => {
      const res = await request(app).get('/api/notifications').set('Authorization', 'Bearer invalid.token.value');

      expect(res.status).toBe(401);
    });

    it('rejects an invalid notification UUID with 422', async () => {
      const res = await request(app).patch('/api/notifications/not-a-uuid/read').set(auth(alice.token));

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it('is also reachable under the configured API prefix', async () => {
      const res = await request(app).get(`${env.API_PREFIX}/notifications/unread-count`).set(auth(alice.token));

      expect(res.status).toBe(200);
    });
  });

  // ===========================================================================
  // 4. PROVIDER / INTERNAL SERVICE
  // ===========================================================================
  describe('Provider', () => {
    const outgoing: OutgoingNotification = {
      id: generateUuidV7(),
      userId: generateUuidV7(),
      type: 'SYSTEM',
      title: 'Hello',
      message: 'World',
      data: null,
    };

    it('mock provider simulates delivery', async () => {
      const provider = new MockNotificationProvider();

      await expect(provider.send(outgoing)).resolves.toEqual({
        provider: 'mock',
        delivered: true,
        externalId: `mock-${outgoing.id}`,
      });
    });

    it('notify() stores the notification and dispatches it through the default mock provider', async () => {
      const sendSpy = vi.spyOn(MockNotificationProvider.prototype, 'send');
      const { service } = createNotificationsModule({ database: db as unknown as PrismaClient });

      const created = await service.notify({
        userId: alice.id,
        type: 'ORDER_STATUS',
        title: '  Order delivered  ',
        message: 'Enjoy your products!',
        data: { orderNumber: 'ORE-1001' },
      });

      expect(created).toMatchObject({ title: 'Order delivered', message: 'Enjoy your products!', isRead: false });
      expect(sendSpy).toHaveBeenCalledWith(expect.objectContaining({ id: created.id, userId: alice.id }));
      sendSpy.mockRestore();

      const res = await list(alice.token);
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0]).toMatchObject({ id: created.id, data: { orderNumber: 'ORE-1001' } });
    });

    it('allows replacing and combining providers', async () => {
      const sent: string[] = [];
      const push: NotificationProvider = {
        name: 'push',
        send: vi.fn(async (n) => {
          sent.push(`push:${n.title}`);
          return { provider: 'push', delivered: true };
        }),
      };
      const email: NotificationProvider = {
        name: 'email',
        send: vi.fn(async (n) => {
          sent.push(`email:${n.title}`);
          return { provider: 'email', delivered: true };
        }),
      };
      const { service } = createNotificationsModule({ database: db as unknown as PrismaClient, providers: [push, email] });

      await service.notify({ userId: alice.id, type: 'PROMOTION', title: 'Sale', message: '20% off' });

      expect(sent).toEqual(['push:Sale', 'email:Sale']);
    });

    it('keeps the stored notification when a provider fails', async () => {
      const failing: NotificationProvider = {
        name: 'broken',
        send: vi.fn(async () => {
          throw new Error('Provider down');
        }),
      };
      const { service } = createNotificationsModule({ database: db as unknown as PrismaClient, providers: [failing] });

      const created = await service.notify({ userId: alice.id, type: 'SYSTEM', title: 'Hi', message: 'Welcome' });

      expect(failing.send).toHaveBeenCalled();
      expect(db.fixtures.notifications.map((n) => n.id)).toEqual([created.id]);
    });

    it('rejects invalid internal payloads before storing', async () => {
      const { service } = createNotificationsModule({ database: db as unknown as PrismaClient, providers: [] });

      await expect(
        service.notify({ userId: alice.id, type: 'SYSTEM', title: 'x'.repeat(151), message: 'Too long title' }),
      ).rejects.toMatchObject({ statusCode: 500 });
      await expect(
        service.notify({ userId: 'not-a-uuid', type: 'SYSTEM', title: 'Hi', message: 'Hello' }),
      ).rejects.toBeDefined();
      expect(db.fixtures.notifications).toHaveLength(0);
    });

    it('deduplicates by eventKey: a repeated event returns the stored notification without redelivery', async () => {
      const provider: NotificationProvider = {
        name: 'push',
        send: vi.fn(async () => ({ provider: 'push', delivered: true })),
      };
      const { service } = createNotificationsModule({ database: db as unknown as PrismaClient, providers: [provider] });
      const input = {
        userId: alice.id,
        type: 'ORDER_STATUS' as const,
        title: 'Order confirmed',
        message: 'Your order ORE-1 has been confirmed.',
        eventKey: `ORDER_CONFIRMED:order-1:${alice.id}`,
      };

      const first = await service.notify(input);
      const second = await service.notify(input);

      expect(second.id).toBe(first.id);
      expect(first.id).toBe(notificationIdFromEventKey(input.eventKey));
      expect(db.fixtures.notifications).toHaveLength(1);
      expect(provider.send).toHaveBeenCalledTimes(1);
    });

    it('keeps event keys recipient-scoped', async () => {
      const { service } = createNotificationsModule({ database: db as unknown as PrismaClient, providers: [] });
      const base = { type: 'SYSTEM' as const, title: 'Hi', message: 'Hello' };

      await service.notify({ ...base, userId: alice.id, eventKey: notificationEventKey('REVIEW_HIDDEN', 'r1', alice.id) });
      await service.notify({ ...base, userId: bob.id, eventKey: notificationEventKey('REVIEW_HIDDEN', 'r1', bob.id) });

      expect(db.fixtures.notifications.map((n) => n.userId).sort()).toEqual([alice.id, bob.id].sort());
    });

    it('pushes a new notification and the unread count to the realtime channel', async () => {
      const realtime: NotificationRealtimeChannel = { publishNotification: vi.fn(), publishUnreadCount: vi.fn() };
      const { service } = createNotificationsModule({ database: db as unknown as PrismaClient, providers: [], realtime });

      const created = await service.notify({ userId: alice.id, type: 'PROMOTION', title: 'Sale', message: '20% off' });

      expect(realtime.publishNotification).toHaveBeenCalledWith(alice.id, created, 1);
      expect(realtime.publishUnreadCount).not.toHaveBeenCalled();
    });

    it('does not push a deduplicated event twice', async () => {
      const realtime: NotificationRealtimeChannel = { publishNotification: vi.fn(), publishUnreadCount: vi.fn() };
      const { service } = createNotificationsModule({ database: db as unknown as PrismaClient, providers: [], realtime });
      const input = { userId: alice.id, type: 'SYSTEM' as const, title: 'Hi', message: 'Hello', eventKey: 'X:1:alice' };

      await service.notify(input);
      await service.notify(input);

      expect(realtime.publishNotification).toHaveBeenCalledTimes(1);
    });

    it('pushes the new unread count when notifications are read', async () => {
      const realtime: NotificationRealtimeChannel = { publishNotification: vi.fn(), publishUnreadCount: vi.fn() };
      const { service } = createNotificationsModule({ database: db as unknown as PrismaClient, providers: [], realtime });
      const first = await service.notify({ userId: alice.id, type: 'SYSTEM', title: 'One', message: 'First' });
      await service.notify({ userId: alice.id, type: 'SYSTEM', title: 'Two', message: 'Second' });

      await service.markAsRead(alice.id, first.id);
      expect(realtime.publishUnreadCount).toHaveBeenLastCalledWith(alice.id, 1);

      await service.markAsRead(alice.id, first.id);
      expect(realtime.publishUnreadCount).toHaveBeenCalledTimes(1);

      await service.markAllAsRead(alice.id);
      expect(realtime.publishUnreadCount).toHaveBeenLastCalledWith(alice.id, 0);

      await service.markAllAsRead(alice.id);
      expect(realtime.publishUnreadCount).toHaveBeenCalledTimes(2);
    });

    it('keeps the notification when the realtime push fails', async () => {
      const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
      const realtime: NotificationRealtimeChannel = {
        publishNotification: vi.fn(() => {
          throw new Error('socket down');
        }),
        publishUnreadCount: vi.fn(),
      };
      const { service } = createNotificationsModule({ database: db as unknown as PrismaClient, providers: [], realtime });

      const created = await service.notify({ userId: alice.id, type: 'SYSTEM', title: 'Hi', message: 'Welcome' });

      expect(db.fixtures.notifications.map((n) => n.id)).toEqual([created.id]);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Realtime notification update'), expect.any(Error));
      warn.mockRestore();
    });

    it('notifySafely() never throws and logs the failure', async () => {
      const errorLog = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
      db.notification.create.mockRejectedValueOnce(new Error('db down'));
      const { service } = createNotificationsModule({ database: db as unknown as PrismaClient, providers: [] });

      await expect(
        service.notifySafely({ userId: alice.id, type: 'SYSTEM', title: 'Hi', message: 'Hello', eventKey: 'X:1:2' }),
      ).resolves.toBeUndefined();
      await expect(
        service.notifySafely({ userId: 'not-a-uuid', type: 'SYSTEM', title: 'Hi', message: 'Hello' }),
      ).resolves.toBeUndefined();

      expect(errorLog).toHaveBeenCalledTimes(2);
      expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('X:1:2'), expect.any(Error));
      errorLog.mockRestore();
    });
  });
});
