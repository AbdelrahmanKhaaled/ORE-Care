/**
 * Arabic / English notification text: every order event in each language, the English fallback, and the same
 * localization for order notifications raised by the app and by INBUCO order.confirmed / order.cancelled.
 */
import { createHmac } from 'node:crypto';

import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { logger } from '@/common/utils/logger.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { OrderStatus } from '@/generated/prisma/enums.js';
import type { InbucoCatalogSource } from '@/modules/erp/inbuco.client.js';
import { OrderIntegrationService } from '@/modules/integrations/order-integration.service.js';
import type { NotificationProvider, OutgoingNotification } from '@/modules/notifications/notification.provider.js';
import type { NotificationsRepository } from '@/modules/notifications/notifications.repository.js';
import { NotificationsService } from '@/modules/notifications/notifications.service.js';
import { buildOrderStatusNotification, type OrderNotificationSubject } from '@/modules/orders/orders.notifications.js';

import { createDeviceTokenModel, createFakeMessaging, type DeviceTokenRow } from '../../helpers/fake-push.js';
import { addToCart, approveInErp, createInMemoryOrdersPrisma, seedBranchStock, seedProduct, seedUser } from '../orders/orders.test-helpers.js';

const N = 'ORE-20261209-ABCD1234';
const ETA = new Date(Date.UTC(2026, 11, 10, 15, 0, 0));

/** Expected text, written out in full (not derived from the template catalog). */
const EXPECTED: Record<string, { en: [string, string]; ar: [string, string] }> = {
  PENDING: {
    en: ['Order received', `We have received your order ${N} and will confirm it shortly.`],
    ar: ['استلمنا طلبك', `استلمنا طلبك رقم ${N} وسنقوم بتأكيده قريبًا.`],
  },
  CONFIRMED_DELIVERY: {
    en: ['Order confirmed', `Your order ${N} has been confirmed. Delivery: 0.00 SAR. Total: 100.00 SAR.`],
    ar: ['تم تأكيد طلبك', `تم تأكيد طلبك رقم ${N}. رسوم التوصيل: 0.00 SAR. الإجمالي: 100.00 SAR.`],
  },
  CONFIRMED_PICKUP: {
    en: ['Order confirmed', `Your order ${N} has been confirmed. Collect from Olaya Branch, King Fahd Road. Expected ready: ${ETA.toISOString()}.`],
    ar: ['تم تأكيد طلبك', `تم تأكيد طلبك رقم ${N}. يمكنك استلامه من Olaya Branch، King Fahd Road. الموعد المتوقع لجاهزية الطلب: ${ETA.toISOString()}.`],
  },
  PREPARING: {
    en: ['Your order is being prepared', `We are preparing your order ${N}.`],
    ar: ['جارٍ تجهيز طلبك', `نقوم الآن بتجهيز طلبك رقم ${N}.`],
  },
  OUT_FOR_DELIVERY: {
    en: ['Your order is on the way', `Your order ${N} is out for delivery.`],
    ar: ['طلبك في الطريق إليك', `طلبك رقم ${N} خرج للتوصيل.`],
  },
  DELIVERED: {
    en: ['Order delivered', `Your order ${N} has been delivered. Enjoy!`],
    ar: ['تم توصيل طلبك', `تم توصيل طلبك رقم ${N}. نتمنى أن ينال إعجابك!`],
  },
  READY_FOR_PICKUP: {
    en: ['Ready for pickup', `Your order ${N} is ready for collection at your confirmed branch.`],
    ar: ['طلبك جاهز للاستلام', `طلبك رقم ${N} جاهز للاستلام من الفرع المؤكد.`],
  },
  PICKED_UP: {
    en: ['Order collected', `Your order ${N} has been collected. Enjoy!`],
    ar: ['تم استلام طلبك من الفرع', `تم استلام طلبك رقم ${N}. نتمنى أن ينال إعجابك!`],
  },
  CANCELLED: {
    en: ['Order cancelled', `Your order ${N} has been cancelled.`],
    ar: ['تم إلغاء طلبك', `تم إلغاء طلبك رقم ${N}.`],
  },
};

/** Every notified order event: [label, status, whether the order has pickup details]. */
const EVENTS: Array<[keyof typeof EXPECTED, OrderStatus, boolean]> = [
  ['PENDING', OrderStatus.PENDING, false],
  ['CONFIRMED_DELIVERY', OrderStatus.CONFIRMED, false],
  ['CONFIRMED_PICKUP', OrderStatus.CONFIRMED, true],
  ['PREPARING', OrderStatus.PREPARING, false],
  ['OUT_FOR_DELIVERY', OrderStatus.OUT_FOR_DELIVERY, false],
  ['DELIVERED', OrderStatus.DELIVERED, false],
  ['READY_FOR_PICKUP', OrderStatus.READY_FOR_PICKUP, true],
  ['PICKED_UP', OrderStatus.PICKED_UP, true],
  ['CANCELLED', OrderStatus.CANCELLED, false],
];

/** Real NotificationsService over a minimal in-memory store; the user's stored language is `language`. */
function serviceFor(language: () => Promise<string | null>) {
  const rows: Array<Record<string, unknown>> = [];
  const pushed: OutgoingNotification[] = [];
  const repository = {
    createNotification: vi.fn(async (data: Record<string, unknown>) => {
      const row = { data: null, readAt: null, createdAt: new Date(), ...data };
      rows.push(row);
      return row;
    }),
    getNotificationById: vi.fn(async (id: string) => rows.find((row) => row.id === id) ?? null),
    getPreferredLanguage: vi.fn(language),
    getUnreadCount: vi.fn(async () => 0),
  };
  const provider: NotificationProvider = {
    name: 'recording',
    send: vi.fn(async (notification: OutgoingNotification) => {
      pushed.push(notification);
      return { provider: 'recording', delivered: true };
    }),
  };
  return { service: new NotificationsService(repository as unknown as NotificationsRepository, [provider]), rows, pushed, repository };
}

function subject(userId: string, withPickup: boolean): OrderNotificationSubject {
  return {
    id: '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b', orderNumber: N, userId, deliveryFee: '0.00', totalAmount: '100.00', currency: 'SAR',
    pickup: withPickup ? { branchName: 'Olaya Branch', branchAddress: 'King Fahd Road', estimatedReadyAt: ETA } : null,
  };
}

describe('Notification localization: every order event', () => {
  const userId = generateUuidV7();

  async function deliver(language: () => Promise<string | null>, status: OrderStatus, withPickup: boolean) {
    const { service, rows, pushed } = serviceFor(language);
    const input = buildOrderStatusNotification(subject(userId, withPickup), status)!;
    await service.notify(input);
    return { input, stored: rows[0]!, pushed: pushed[0]! };
  }

  describe.each(EVENTS)('%s', (label, status, withPickup) => {
    it('English user: English title and body (stored and pushed)', async () => {
      const { stored, pushed } = await deliver(async () => 'en', status, withPickup);

      expect([stored.title, stored.body]).toEqual(EXPECTED[label]!.en);
      expect([pushed.title, pushed.message]).toEqual(EXPECTED[label]!.en);
    });

    it('Arabic user: Arabic title and body (stored and pushed)', async () => {
      const { stored, pushed } = await deliver(async () => 'ar', status, withPickup);

      expect([stored.title, stored.body]).toEqual(EXPECTED[label]!.ar);
      expect([pushed.title, pushed.message]).toEqual(EXPECTED[label]!.ar);
    });

    it('no profile / no language: English fallback', async () => {
      const { stored } = await deliver(async () => null, status, withPickup);

      expect([stored.title, stored.body]).toEqual(EXPECTED[label]!.en);
    });

    it('keeps the machine-readable data identical in both languages', async () => {
      const english = await deliver(async () => 'en', status, withPickup);
      const arabic = await deliver(async () => 'ar', status, withPickup);

      expect(arabic.stored.data).toEqual(english.stored.data);
      expect(arabic.stored.data).toEqual(english.input.data);
      expect(arabic.stored.data).toMatchObject({ orderId: subject(userId, false).id, orderNumber: N, status });
      expect(arabic.stored.type).toBe('ORDER_STATUS');
      expect(arabic.stored.id).toBe(english.stored.id); // same event key -> same idempotent notification id
    });
  });

  it.each([['an unsupported value', 'fr'], ['an empty value', ''], ['a region tag', 'ar-SA']])(
    'falls back to English for %s', async (_label, value) => {
      const { stored } = await deliver(async () => value, OrderStatus.CANCELLED, false);

      expect([stored.title, stored.body]).toEqual(EXPECTED.CANCELLED!.en);
    },
  );

  it('falls back to English (and still delivers) when the language lookup fails', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);

    const { stored, pushed } = await deliver(async () => { throw new Error('database unavailable'); }, OrderStatus.PREPARING, false);

    expect([stored.title, stored.body]).toEqual(EXPECTED.PREPARING!.en);
    expect(pushed).toBeDefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('leaves notifications without a template exactly as given', async () => {
    const { service, rows, repository } = serviceFor(async () => 'ar');

    await service.notify({ userId, type: 'SYSTEM', title: 'Plain title', message: 'Plain message' });

    expect(rows[0]).toMatchObject({ title: 'Plain title', body: 'Plain message' });
    expect(repository.getPreferredLanguage).not.toHaveBeenCalled();
  });
});

/** In-memory `userProfile` with only what NotificationsRepository.getPreferredLanguage reads. */
function addProfiles(db: ReturnType<typeof createInMemoryOrdersPrisma>) {
  const languages = new Map<string, string>();
  (db as unknown as Record<string, unknown>).userProfile = {
    findUnique: vi.fn(async ({ where }: { where: { userId: string } }) =>
      languages.has(where.userId) ? { preferredLanguage: languages.get(where.userId) } : null),
  };
  return languages;
}

describe('Notification localization through the app (order lifecycle and FCM)', () => {
  let db: ReturnType<typeof createInMemoryOrdersPrisma>;
  let app: ReturnType<typeof createApp>;
  let fcm: ReturnType<typeof createFakeMessaging>;
  let languages: Map<string, string>;
  let admin: ReturnType<typeof seedUser>;
  let productId: string;
  let branchId: string;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  beforeEach(() => {
    db = createInMemoryOrdersPrisma();
    languages = addProfiles(db);
    const tokens: DeviceTokenRow[] = [];
    (db as unknown as Record<string, unknown>).deviceToken = createDeviceTokenModel(db.state.users as never, tokens).model;
    fcm = createFakeMessaging();
    app = createApp({
      config: env, appInfo, prisma: db as unknown as PrismaClient,
      orderIntegration: { async confirm() {}, async ensureShipment() {} },
      push: { messaging: fcm, awaitDelivery: true },
    });
    admin = seedUser(db, 'ADMIN');
    db.grants.push({ userId: admin.id, code: 'ORDERS_VIEW' }, { userId: admin.id, code: 'ORDERS_UPDATE_STATUS' });
    productId = seedProduct(db, { price: '100.00', stock: 20 });
    branchId = generateUuidV7();
    db.state.branches.push({ id: branchId, name: 'Olaya Branch', addressLine: 'King Fahd Road', isActive: true, deletedAt: null, erpExternalId: 'b-1' });
  });

  const customerWithDevice = async (language: string | null, device: string) => {
    const customer = seedUser(db, 'CUSTOMER');
    if (language !== null) languages.set(customer.id, language);
    await request(app).post('/api/v1/notifications/device-token').set(auth(customer.token)).send({ token: device, platform: 'ios' }).expect(200);
    return customer;
  };
  const pushesTo = (device: string) => fcm.sent.filter((message) => message.tokens.includes(device));
  const runPickupLifecycle = async (customer: ReturnType<typeof seedUser>) => {
    addToCart(db, customer.id, productId, 1);
    const placed = await request(app).post('/api/orders').set(auth(customer.token)).send({ fulfillmentType: 'PICKUP' });
    expect(placed.status).toBe(201);
    const id = placed.body.data.id as string;
    expect((await request(app).put(`/api/orders/${id}/pickup`).set(auth(admin.token)).send({ branchId })).status).toBe(200);
    expect((await request(app).patch(`/api/orders/${id}/confirm`).set(auth(admin.token))).status).toBe(200);
    approveInErp(db, id);
    for (const status of ['PREPARING', 'READY_FOR_PICKUP', 'PICKED_UP']) {
      expect((await request(app).patch(`/api/orders/${id}/status`).set(auth(admin.token)).send({ status })).status).toBe(200);
    }
    return placed.body.data as { id: string; orderNumber: string };
  };

  it('pushes the whole pickup lifecycle in Arabic to an Arabic user, with English machine-readable data', async () => {
    const sara = await customerWithDevice('ar', 'sara-iphone');

    const order = await runPickupLifecycle(sara);

    const messages = pushesTo('sara-iphone');
    expect(messages.map((m) => m.notification?.title)).toEqual(['استلمنا طلبك', 'تم تأكيد طلبك', 'جارٍ تجهيز طلبك', 'طلبك جاهز للاستلام', 'تم استلام طلبك من الفرع']);
    expect(messages[1]!.notification?.body).toBe(`تم تأكيد طلبك رقم ${order.orderNumber}. يمكنك استلامه من Olaya Branch، King Fahd Road.`);
    expect(messages.map((m) => m.data?.status)).toEqual(['PENDING', 'CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'PICKED_UP']);
    for (const message of messages) {
      expect(message.data).toMatchObject({ orderId: order.id, orderNumber: order.orderNumber, type: 'ORDER_STATUS', targetUserId: sara.id });
      expect(message.data?.notificationId).toEqual(expect.any(String));
    }
    // The in-app copy is stored in the same language.
    expect(db.state.notifications.filter((n) => n.userId === sara.id).map((n) => n.title)).toContain('طلبك جاهز للاستلام');
  });

  it('pushes the delivery lifecycle and a cancellation in each user\'s own language', async () => {
    const sara = await customerWithDevice('ar', 'sara-iphone');
    const omar = await customerWithDevice('en', 'omar-android');
    const lina = await customerWithDevice(null, 'lina-android'); // never chose a language

    for (const customer of [sara, omar, lina]) {
      addToCart(db, customer.id, productId, 1);
      const placed = await request(app).post('/api/orders').set(auth(customer.token)).send({ fulfillmentType: 'PICKUP' });
      expect((await request(app).delete(`/api/orders/${placed.body.data.id}`).set(auth(customer.token))).status).toBe(200);
    }

    expect(pushesTo('sara-iphone').map((m) => m.notification?.title)).toEqual(['استلمنا طلبك', 'تم إلغاء طلبك']);
    expect(pushesTo('omar-android').map((m) => m.notification?.title)).toEqual(['Order received', 'Order cancelled']);
    expect(pushesTo('lina-android').map((m) => m.notification?.title)).toEqual(['Order received', 'Order cancelled']);
    expect(pushesTo('sara-iphone').map((m) => m.data?.status)).toEqual(['PENDING', 'CANCELLED']);
  });
});

describe('Notification localization for INBUCO order.confirmed / order.cancelled', () => {
  const CONFIG = { notifyKey: 'notify-key-123', webhookSecret: 'webhook-secret-xyz', connectionId: 'conn-42' };
  const VALUES = { codPaymentMethod: 'cod-test', unpaidOrderStatus: 'unpaid-test', pickupOrderType: 'pickup-test' };
  let db: ReturnType<typeof createInMemoryOrdersPrisma>;
  let app: ReturnType<typeof createApp>;
  let fcm: ReturnType<typeof createFakeMessaging>;
  let languages: Map<string, string>;
  let admin: ReturnType<typeof seedUser>;
  let productId: string;
  let branchId: string;
  let seq = 0;
  const erp = { submitOrder: vi.fn(async () => ({ providerStatus: 'PROCESSED' })) };
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  const notify = (event: string, data: unknown[]) => {
    const raw = JSON.stringify({ event, storeId: CONFIG.connectionId, sentAt: new Date(Date.UTC(2026, 10, 8, 10, 30, seq++)).toISOString(), data });
    const signature = createHmac('sha256', CONFIG.webhookSecret).update(raw).digest('hex');
    return request(app).post('/api/integrations/inbuco/notifications')
      .set({ 'content-type': 'application/json', 'x-webhook-event': event, 'x-api-key': CONFIG.notifyKey, 'x-signature': signature })
      .send(raw);
  };

  /** A pickup order the admin confirmed and INBUCO accepted (status CONFIRMED). */
  const confirmedOrderOf = async (language: string | null, device: string) => {
    const customer = seedUser(db, 'CUSTOMER');
    if (language !== null) languages.set(customer.id, language);
    await request(app).post('/api/v1/notifications/device-token').set(auth(customer.token)).send({ token: device, platform: 'android' }).expect(200);
    addToCart(db, customer.id, productId, 1);
    const { body } = await request(app).post('/api/orders').set(auth(customer.token)).send({ fulfillmentType: 'PICKUP' });
    await request(app).put(`/api/orders/${body.data.id}/pickup`).set(auth(admin.token)).send({ branchId });
    expect((await request(app).patch(`/api/orders/${body.data.id}/confirm`).set(auth(admin.token))).status).toBe(200);
    return { customer, id: body.data.id as string, orderNumber: body.data.orderNumber as string };
  };
  const lastPushTo = (device: string) => fcm.sent.filter((m) => m.tokens.includes(device)).at(-1)!;
  const lastStoredFor = (userId: string) => db.state.notifications.filter((n) => n.userId === userId).at(-1)!;

  beforeEach(() => {
    db = createInMemoryOrdersPrisma();
    languages = addProfiles(db);
    (db as unknown as Record<string, unknown>).deviceToken = createDeviceTokenModel(db.state.users as never, []).model;
    fcm = createFakeMessaging();
    admin = seedUser(db, 'SUPER_ADMIN');
    productId = seedProduct(db, { price: '50.00', stock: 20 });
    branchId = generateUuidV7();
    db.state.branches.push({ id: branchId, name: 'Main', addressLine: 'Street', isActive: true, deletedAt: null, erpExternalId: 'inbuco-branch-1' });
    seedBranchStock(db, productId, branchId, 20);
    erp.submitOrder.mockReset(); erp.submitOrder.mockResolvedValue({ providerStatus: 'PROCESSED' });
    const database = db as unknown as PrismaClient;
    app = createApp({ config: env, appInfo, prisma: database, orderIntegration: new OrderIntegrationService(database, erp, VALUES),
      erpSource: {} as InbucoCatalogSource, notificationConfig: CONFIG, push: { messaging: fcm, awaitDelivery: true } });
  });

  it.each([
    ['ar', ['جارٍ تجهيز طلبك', (n: string) => `نقوم الآن بتجهيز طلبك رقم ${n}.`]],
    ['en', ['Your order is being prepared', (n: string) => `We are preparing your order ${n}.`]],
    [null, ['Your order is being prepared', (n: string) => `We are preparing your order ${n}.`]],
  ] as const)('INBUCO confirmation notifies a %s user in their language', async (language, [title, body]) => {
    const { customer, id, orderNumber } = await confirmedOrderOf(language, 'device-1');

    const res = await notify('order.confirmed', [{ orderId: id, orderNumber, branchId: 'inbuco-branch-1' }]);

    // The approval alone notifies nobody and moves nothing; the administrator's PREPARING transition notifies the customer.
    expect(res.body).toMatchObject({ status: 'PROCESSED', results: [{ outcome: 'RECORDED', status: 'CONFIRMED' }] });
    expect(lastStoredFor(customer.id)).toMatchObject({ title: expect.not.stringMatching(/prepared|تجهيز/) });
    expect((await request(app).patch(`/api/orders/${id}/status`).set(auth(admin.token)).send({ status: 'PREPARING' })).status).toBe(200);
    expect(lastStoredFor(customer.id)).toMatchObject({ title, body: body(orderNumber) });
    expect(lastPushTo('device-1')).toMatchObject({
      notification: { title, body: body(orderNumber) },
      data: { orderId: id, orderNumber, status: 'PREPARING', type: 'ORDER_STATUS', targetUserId: customer.id },
    });
  });

  it.each([
    ['ar', ['تم إلغاء طلبك', (n: string) => `تم إلغاء طلبك رقم ${n}.`]],
    ['en', ['Order cancelled', (n: string) => `Your order ${n} has been cancelled.`]],
    [null, ['Order cancelled', (n: string) => `Your order ${n} has been cancelled.`]],
  ] as const)('INBUCO cancellation notifies a %s user in their language', async (language, [title, body]) => {
    const { customer, id, orderNumber } = await confirmedOrderOf(language, 'device-2');

    const res = await notify('order.cancelled', [{ orderId: id, orderNumber, reason: 'out of stock' }]);

    expect(res.body).toMatchObject({ status: 'PROCESSED', results: [{ outcome: 'APPLIED', status: 'CANCELLED' }] });
    expect(lastStoredFor(customer.id)).toMatchObject({ title, body: body(orderNumber) });
    expect(lastPushTo('device-2')).toMatchObject({
      notification: { title, body: body(orderNumber) },
      data: { orderId: id, orderNumber, status: 'CANCELLED', type: 'ORDER_STATUS', targetUserId: customer.id },
    });
  });
});
