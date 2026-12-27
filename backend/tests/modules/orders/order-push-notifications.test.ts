import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import type { JobQueue } from '@/modules/jobs/job-queue.js';
import { logger } from '@/common/utils/logger.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { OrderStatus } from '@/generated/prisma/enums.js';
import { createNotificationsModule } from '@/modules/notifications/notifications.module.js';
import type { CreateNotificationInput } from '@/modules/notifications/notifications.types.js';
import { buildOrderStatusNotification } from '@/modules/orders/orders.notifications.js';

import { createDeviceTokenModel, createFakeMessaging, type DeviceTokenRow } from '../../helpers/fake-push.js';
import {
  addToCart,
  createInMemoryOrdersPrisma,
  type MockPrisma,
  seedAddress,
  seedProduct,
  seedUser,
  approveInErp,
} from './orders.test-helpers.js';

describe('Order push notifications (FCM)', () => {
  let app: Express;
  let db: MockPrisma;
  let fcm: ReturnType<typeof createFakeMessaging>;
  let tokens: DeviceTokenRow[];
  let customer: { id: string; token: string };
  let otherCustomer: { id: string; token: string };
  let admin: { id: string; token: string };
  let addressId: string;
  let productId: string;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const registerDevice = (user: { token: string }, token: string, platform: 'android' | 'ios') =>
    request(app).post('/api/v1/notifications/device-token').set(auth(user.token)).send({ token, platform }).expect(200);
  const placeOrder = async () => {
    addToCart(db, customer.id, productId, 1);
    const res = await request(app).post('/api/orders').set(auth(customer.token)).send({ addressId });
    expect(res.status).toBe(201);
    return res.body.data as { id: string; orderNumber: string };
  };
  const confirm = (orderId: string) => request(app).patch(`/api/orders/${orderId}/confirm`).set(auth(admin.token));
  const advance = (orderId: string, status: string) =>
    request(app).patch(`/api/orders/${orderId}/status`).set(auth(admin.token)).send({ status });
  const buildApp = () =>
    createApp({
      config: env, appInfo, prisma: db as unknown as PrismaClient,
      orderIntegration: { async confirm() {}, async ensureShipment() {} },
      push: { messaging: fcm, awaitDelivery: true },
    });

  beforeEach(async () => {
    db = createInMemoryOrdersPrisma();
    tokens = [];
    (db as unknown as Record<string, unknown>).deviceToken = createDeviceTokenModel(db.state.users as never, tokens).model;
    fcm = createFakeMessaging();
    app = buildApp();
    customer = seedUser(db, 'CUSTOMER', 'Sarah Nour');
    otherCustomer = seedUser(db, 'CUSTOMER', 'Ahmed Ali');
    admin = seedUser(db, 'ADMIN');
    db.grants.push({ userId: admin.id, code: 'ORDERS_VIEW' }, { userId: admin.id, code: 'ORDERS_UPDATE_STATUS' });
    productId = seedProduct(db, { price: '100.00', stock: 10, name: 'Hydrating Serum' });
    addressId = seedAddress(db, customer.id);
    await registerDevice(customer, 'sarah-android', 'android');
    await registerDevice(customer, 'sarah-iphone', 'ios');
    await registerDevice(otherCustomer, 'ahmed-android', 'android');
  });

  it('pushes every delivery lifecycle event to the order owner\'s devices with the actual orderId', async () => {
    const order = await placeOrder();
    expect((await confirm(order.id)).status).toBe(200);
    approveInErp(db, order.id);
    for (const status of ['PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']) {
      expect((await advance(order.id, status)).status).toBe(200);
    }

    expect(fcm.sent.map((m) => m.notification?.title)).toEqual([
      'Order received', 'Order confirmed', 'Your order is being prepared', 'Your order is on the way', 'Order delivered',
    ]);
    for (const message of fcm.sent) {
      expect(message.tokens.sort()).toEqual(['sarah-android', 'sarah-iphone']);
      expect(message.data).toMatchObject({ orderId: order.id, type: 'ORDER_STATUS' });
    }
    expect(fcm.sent.map((m) => m.data?.status)).toEqual(['PENDING', 'CONFIRMED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']);
  });

  it('pushes the cancellation with the orderId', async () => {
    const order = await placeOrder();

    expect((await request(app).delete(`/api/orders/${order.id}`).set(auth(customer.token))).status).toBe(200);

    expect(fcm.sent.at(-1)).toMatchObject({ notification: { title: 'Order cancelled' }, data: { orderId: order.id, status: 'CANCELLED' } });
  });

  it('keeps personal data out of the push payload', async () => {
    const order = await placeOrder();
    await confirm(order.id);

    const payload = JSON.stringify(fcm.sent.map((m) => m.data));
    expect(payload).not.toContain('Sarah');
    expect(payload).not.toMatch(/\+2010\d+/);
    for (const message of fcm.sent) {
      expect(Object.values(message.data ?? {}).every((value) => typeof value === 'string')).toBe(true);
    }
  });

  it('does not push again when the same order event is processed twice', async () => {
    const order = await placeOrder();
    await confirm(order.id);
    const notifications = createNotificationsModule({
      database: db as unknown as PrismaClient,
      push: { messaging: fcm, awaitDelivery: true },
    }).service;
    const replay = buildOrderStatusNotification({ id: order.id, orderNumber: order.orderNumber, userId: customer.id }, OrderStatus.CONFIRMED);
    const pushesBefore = fcm.sent.length;

    await notifications.notifySafely(replay as CreateNotificationInput);
    await notifications.notifySafely(replay as CreateNotificationInput);

    expect(fcm.sent.length).toBe(pushesBefore);
    expect(fcm.sent.filter((m) => m.notification?.title === 'Order confirmed')).toHaveLength(1);
  });

  it('keeps creating, confirming and cancelling orders when Firebase fails', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    fcm.sendEachForMulticast.mockRejectedValue(Object.assign(new Error('FCM unavailable'), { code: 'app/network-error' }));

    const order = await placeOrder();
    const confirmed = await confirm(order.id);
    const second = await placeOrder();
    const cancelled = await request(app).delete(`/api/orders/${second.id}`).set(auth(customer.token));

    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data.status).toBe('CONFIRMED');
    expect(cancelled.status).toBe(200);
    expect(db.state.orders.find((o) => o.id === order.id)?.status).toBe('CONFIRMED');
    expect(db.state.orders.find((o) => o.id === second.id)?.status).toBe('CANCELLED');
    expect(db.state.notifications.filter((n) => n.userId === customer.id)).toHaveLength(4); // in-app copies still stored
    warn.mockRestore();
  });

  it('keeps the order flow working when the device-token lookup itself fails', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    (db as unknown as { deviceToken: { findMany: ReturnType<typeof vi.fn> } }).deviceToken.findMany.mockRejectedValue(new Error('table missing'));

    const order = await placeOrder();

    expect((await confirm(order.id)).status).toBe(200);
    expect(fcm.sent).toHaveLength(0);
    warn.mockRestore();
  });

  it('removes a device FCM reports as unregistered and stops sending to it', async () => {
    fcm.outcomes['sarah-iphone'] = 'messaging/registration-token-not-registered';

    const order = await placeOrder();
    await confirm(order.id);

    expect(tokens.map((t) => t.token).sort()).toEqual(['ahmed-android', 'sarah-android']);
    expect(fcm.sent[0]!.tokens.sort()).toEqual(['sarah-android', 'sarah-iphone']);
    expect(fcm.sent[1]!.tokens).toEqual(['sarah-android']);
  });

  describe('BG-17: targetUserId', () => {
    it('sends every order push with targetUserId = the order owner, next to the unchanged machine-readable keys', async () => {
      const order = await placeOrder();
      await confirm(order.id);
      approveInErp(db, order.id);
      await advance(order.id, 'PREPARING');

      expect(fcm.sent).toHaveLength(3);
      for (const message of fcm.sent) {
        expect(Object.keys(message.data ?? {}).sort()).toEqual(
          ['deepLink', 'event', 'notificationId', 'orderId', 'orderNumber', 'status', 'targetUserId', 'type'],
        );
        expect(message.data).toMatchObject({ orderId: order.id, orderNumber: order.orderNumber, type: 'ORDER_STATUS', targetUserId: customer.id });
        expect(message.data?.targetUserId).not.toBe(admin.id); // never the actor who changed the status
        expect(message.data?.targetUserId).not.toBe(order.id);
      }
    });

    it('gives each customer\'s devices their own targetUserId', async () => {
      const sarahOrder = await placeOrder();
      addToCart(db, otherCustomer.id, productId, 1);
      const ahmedPlaced = await request(app).post('/api/orders').set(auth(otherCustomer.token)).send({ addressId: seedAddress(db, otherCustomer.id) });
      expect(ahmedPlaced.status).toBe(201);
      await confirm(sarahOrder.id);
      await confirm(ahmedPlaced.body.data.id);

      const toSarah = fcm.sent.filter((m) => m.tokens.includes('sarah-android'));
      const toAhmed = fcm.sent.filter((m) => m.tokens.includes('ahmed-android'));
      expect(toSarah).toHaveLength(2);
      expect(toAhmed).toHaveLength(2);
      expect(toSarah.every((m) => m.data?.targetUserId === customer.id && !m.tokens.includes('ahmed-android'))).toBe(true);
      expect(toAhmed.every((m) => m.data?.targetUserId === otherCustomer.id && m.tokens.length === 1)).toBe(true);
    });

    it('does not push to a deleted account', async () => {
      const order = await placeOrder();
      db.state.users.find((u) => u.id === customer.id)!.deletedAt = new Date();

      expect((await confirm(order.id)).status).toBe(200);

      expect(fcm.sent).toHaveLength(1); // only the push sent before the account was deleted
    });
  });

  it('stops pushing to the previous account once a device is registered by another user', async () => {
    await registerDevice(otherCustomer, 'sarah-iphone', 'ios');

    await placeOrder();

    expect(fcm.sent[0]!.tokens).toEqual(['sarah-android']);
  });

  describe('durable push delivery (PUSH_DELIVERY jobs)', () => {
    it('retries a transient FCM failure without duplicating the logical notification, then delivers it', async () => {
      // Every targeted device fails with a transient error: the job keeps the notification and retries later.
      fcm.outcomes['sarah-android'] = 'messaging/internal-error';
      fcm.outcomes['sarah-iphone'] = 'messaging/server-unavailable';
      const order = await placeOrder();
      const job = db.state.backgroundJobs.find((j) => j.type === 'PUSH_DELIVERY')!;
      expect(job).toMatchObject({ status: 'PENDING', attempts: 1, lastError: expect.stringContaining('FCM delivery failed') });
      expect(db.state.notifications.filter((n) => n.data?.orderId === order.id)).toHaveLength(1);
      delete fcm.outcomes['sarah-android']; delete fcm.outcomes['sarah-iphone'];
      const jobs = app.locals.jobs as JobQueue;
      await jobs.runDue(10, new Date(job.runAt.getTime() + 1));
      expect(db.state.backgroundJobs.find((j) => j.id === job.id)).toMatchObject({ status: 'SUCCEEDED', result: expect.objectContaining({ successCount: 2 }) });
      expect(db.state.notifications.filter((n) => n.data?.orderId === order.id)).toHaveLength(1);
      expect(fcm.sent).toHaveLength(2); // one failed attempt + one successful retry, no extra push
    });

    it('a partial success is never retried (the devices that received it would get a duplicate) and invalid tokens are removed', async () => {
      fcm.outcomes['sarah-iphone'] = 'messaging/registration-token-not-registered';
      await placeOrder();
      expect(db.state.backgroundJobs.find((j) => j.type === 'PUSH_DELIVERY')).toMatchObject({ status: 'SUCCEEDED' });
      expect(tokens.map((t) => t.token)).not.toContain('sarah-iphone');
    });

    it('a user without devices is a successful no-op (the inbox remains the source of truth)', async () => {
      tokens.splice(0, tokens.length);
      await placeOrder();
      expect(db.state.backgroundJobs.find((j) => j.type === 'PUSH_DELIVERY')).toMatchObject({ status: 'SUCCEEDED', result: expect.objectContaining({ status: 'NO_TARGETS' }) });
      expect(db.state.notifications).toHaveLength(1);
    });
  });
});
