import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const firebase = vi.hoisted(() => {
  const apps: Array<{ name: string }> = [];
  return {
    apps,
    initializeApp: vi.fn((_options: unknown, name: string) => {
      const app = { name };
      apps.push(app);
      return app;
    }),
    cert: vi.fn((account: unknown) => ({ credential: account })),
    getMessaging: vi.fn(() => ({ sendEachForMulticast: vi.fn() })),
  };
});

vi.mock('firebase-admin/app', () => ({
  initializeApp: firebase.initializeApp,
  cert: firebase.cert,
  getApps: () => firebase.apps,
}));
vi.mock('firebase-admin/messaging', () => ({ getMessaging: firebase.getMessaging }));

import { logger } from '@/common/utils/logger.js';
import {
  FIREBASE_APP_NAME,
  FirebaseNotificationService,
  initializeFirebaseMessaging,
  loadServiceAccount,
  resolveServiceAccountPath,
  toFcmData,
} from '@/modules/notifications/firebase-notification.service.js';
import { PushNotificationProvider } from '@/modules/notifications/push-notification.provider.js';

import { createFakeMessaging } from '../../helpers/fake-push.js';

const FAKE_PRIVATE_KEY = 'FAKE-KEY-MATERIAL-FOR-TESTS (not a key; firebase-admin is mocked)';
const tempDir = mkdtempSync(path.join(os.tmpdir(), 'ore-care-firebase-'));
const writeJson = (name: string, content: unknown) => {
  const file = path.join(tempDir, name);
  writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  return file;
};
const serviceAccountFile = writeJson('service-account.json', {
  type: 'service_account', project_id: 'ore-care-test', private_key_id: 'abc', private_key: FAKE_PRIVATE_KEY,
  client_email: 'firebase-adminsdk@ore-care-test.iam.gserviceaccount.com',
});

afterAll(() => rmSync(tempDir, { recursive: true, force: true }));

function fakeStore(targets: Array<{ userId: string; token: string }> = []) {
  return {
    targets,
    findTargetsForUsers: vi.fn(async (userIds: string[]) =>
      targets.filter((t) => userIds.includes(t.userId)).map((t) => ({ ...t, platform: 'ANDROID' as const }))),
    findTargetsPage: vi.fn(async (afterId: string | null, take: number) =>
      targets.map((t, i) => ({ ...t, id: String(i).padStart(4, '0'), platform: 'IOS' as const }))
        .filter((t) => afterId === null || t.id > afterId).slice(0, take)),
    removeTokens: vi.fn(async (tokens: string[]) => tokens.length),
  };
}

describe('Firebase initialization', () => {
  beforeEach(() => {
    firebase.apps.length = 0;
  });

  it('initializes the Firebase Admin app exactly once and reuses it', () => {
    const first = initializeFirebaseMessaging(serviceAccountFile);
    const second = initializeFirebaseMessaging(serviceAccountFile);

    expect(firebase.initializeApp).toHaveBeenCalledTimes(1);
    expect(firebase.initializeApp).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'ore-care-test' }), FIREBASE_APP_NAME);
    expect(firebase.cert).toHaveBeenCalledWith({
      projectId: 'ore-care-test', clientEmail: 'firebase-adminsdk@ore-care-test.iam.gserviceaccount.com', privateKey: FAKE_PRIVATE_KEY,
    });
    expect(first.projectId).toBe('ore-care-test');
    expect(second.projectId).toBe('ore-care-test');
  });

  it('enables push from FIREBASE_SERVICE_ACCOUNT_PATH and logs the project, never the key', () => {
    const info = vi.spyOn(logger, 'info').mockImplementation(() => undefined);

    const service = FirebaseNotificationService.fromConfig(serviceAccountFile, fakeStore());

    expect(service.enabled).toBe(true);
    expect(info).toHaveBeenCalledWith('Push notifications enabled (Firebase project ore-care-test)');
    expect(JSON.stringify(info.mock.calls)).not.toContain('FAKE-KEY-MATERIAL');
    info.mockRestore();
  });

  it('stays disabled without a configured path', () => {
    const service = FirebaseNotificationService.fromConfig(undefined, fakeStore());
    expect(service.enabled).toBe(false);
    expect(firebase.initializeApp).not.toHaveBeenCalled();
  });

  it('disables push (without crashing or leaking content) when the file is missing or invalid', () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const broken = writeJson('broken.json', `{"private_key": "${'SECRET-IN-BROKEN-FILE'}", oops`);
    const wrongType = writeJson('wrong.json', { type: 'authorized_user', private_key: 'SECRET-WRONG-TYPE' });

    const missing = FirebaseNotificationService.fromConfig(path.join(tempDir, 'nope.json'), fakeStore());
    const unparsable = FirebaseNotificationService.fromConfig(broken, fakeStore());
    const notServiceAccount = FirebaseNotificationService.fromConfig(wrongType, fakeStore());

    expect([missing.enabled, unparsable.enabled, notServiceAccount.enabled]).toEqual([false, false, false]);
    expect(firebase.initializeApp).not.toHaveBeenCalled();
    const logged = JSON.stringify(error.mock.calls);
    expect(logged).not.toContain('SECRET-IN-BROKEN-FILE');
    expect(logged).not.toContain('SECRET-WRONG-TYPE');
    error.mockRestore();
  });

  it('reports missing fields without echoing the file', () => {
    const file = writeJson('no-key.json', { type: 'service_account', project_id: 'p', client_email: 'e@x' });
    expect(() => loadServiceAccount(file)).toThrow('the service-account file has no private_key');
  });

  it('resolves relative paths from the working directory, then from the repository root', () => {
    expect(resolveServiceAccountPath(serviceAccountFile)).toBe(serviceAccountFile);
    expect(resolveServiceAccountPath('service-account.json', tempDir)).toBe(path.join(tempDir, 'service-account.json'));
    expect(resolveServiceAccountPath('backend/package.json', tempDir)).toMatch(/backend[\\/]package\.json$/);
    expect(resolveServiceAccountPath('missing.json', tempDir)).toBeNull();
  });
});

describe('FirebaseNotificationService', () => {
  it('sends title, body and string data to every device of the user (Android and iOS settings)', async () => {
    const fcm = createFakeMessaging();
    const store = fakeStore([{ userId: 'u1', token: 't1' }, { userId: 'u1', token: 't2' }, { userId: 'u2', token: 't3' }]);
    const service = new FirebaseNotificationService(store, fcm);

    const result = await service.sendToUser('u1', { title: 'Order confirmed', body: 'Your order is confirmed.', data: { orderId: 'o-1', count: 2, urgent: true } });

    expect(result).toEqual({ status: 'SENT', targeted: 2, successCount: 2, failureCount: 0, invalidTokensRemoved: 0 });
    expect(fcm.sent).toHaveLength(1);
    expect(fcm.sent[0]).toMatchObject({
      tokens: ['t1', 't2'],
      notification: { title: 'Order confirmed', body: 'Your order is confirmed.' },
      data: { orderId: 'o-1', count: '2', urgent: 'true' },
      android: { priority: 'high' },
      apns: { payload: { aps: { sound: 'default' } } },
    });
  });

  it('accepts one or many explicit tokens, deduplicated', async () => {
    const fcm = createFakeMessaging();
    const service = new FirebaseNotificationService(fakeStore(), fcm);

    await service.sendToTokens(['a'], { title: 't', body: 'b' });
    const many = await service.sendToTokens(['a', 'b', 'a', ''], { title: 't', body: 'b' });

    expect(fcm.sent.map((m) => m.tokens)).toEqual([['a'], ['a', 'b']]);
    expect(many.targeted).toBe(2);
  });

  it('splits large sends into batches of 500', async () => {
    const fcm = createFakeMessaging();
    const service = new FirebaseNotificationService(fakeStore(), fcm);
    const tokens = Array.from({ length: 1201 }, (_, i) => `token-${i}`);

    const result = await service.sendToTokens(tokens, { title: 't', body: 'b' });

    expect(fcm.sent.map((m) => m.tokens.length)).toEqual([500, 500, 201]);
    expect(result.successCount).toBe(1201);
  });

  it('removes tokens FCM reports as unregistered or invalid, and keeps transient failures', async () => {
    const fcm = createFakeMessaging({
      gone: 'messaging/registration-token-not-registered',
      bad: 'messaging/invalid-registration-token',
      busy: 'messaging/server-unavailable',
    });
    const store = fakeStore([
      { userId: 'u1', token: 'ok' }, { userId: 'u1', token: 'gone' }, { userId: 'u1', token: 'bad' }, { userId: 'u1', token: 'busy' },
    ]);
    const service = new FirebaseNotificationService(store, fcm);

    const result = await service.sendToUser('u1', { title: 't', body: 'b' });

    expect(result).toEqual({ status: 'PARTIAL', targeted: 4, successCount: 1, failureCount: 3, invalidTokensRemoved: 2 });
    expect(store.removeTokens).toHaveBeenCalledWith(['gone', 'bad']);
  });

  it('never deletes tokens for a payload-level invalid-argument error', async () => {
    const fcm = createFakeMessaging({ t1: 'messaging/invalid-argument' });
    const store = fakeStore([{ userId: 'u1', token: 't1' }]);

    await new FirebaseNotificationService(store, fcm).sendToUser('u1', { title: 't', body: 'b' });

    expect(store.removeTokens).not.toHaveBeenCalled();
  });

  it('resolves with FAILED (never throws) when Firebase itself fails', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const fcm = { sendEachForMulticast: vi.fn().mockRejectedValue(Object.assign(new Error('boom'), { code: 'app/network-error' })) };
    const service = new FirebaseNotificationService(fakeStore([{ userId: 'u1', token: 't1' }]), fcm);

    const result = await service.sendToUser('u1', { title: 't', body: 'b' });

    expect(result.status).toBe('FAILED');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('app/network-error'));
    warn.mockRestore();
  });

  it('reports NO_TARGETS for users without devices and DISABLED when Firebase is not configured', async () => {
    const fcm = createFakeMessaging();
    expect((await new FirebaseNotificationService(fakeStore(), fcm).sendToUser('u1', { title: 't', body: 'b' })).status).toBe('NO_TARGETS');
    expect((await new FirebaseNotificationService(fakeStore([{ userId: 'u1', token: 't' }]), null).sendToUser('u1', { title: 't', body: 'b' })).status).toBe('DISABLED');
    expect(fcm.sendEachForMulticast).not.toHaveBeenCalled();
  });

  it('sends offer notifications to chosen users or to every registered device', async () => {
    const fcm = createFakeMessaging();
    const store = fakeStore([{ userId: 'u1', token: 't1' }, { userId: 'u2', token: 't2' }]);
    const service = new FirebaseNotificationService(store, fcm);

    const targeted = await service.sendOfferNotification({ title: 'Flash Deal', body: '30% off serums', data: { dealId: 'd-1' }, userIds: ['u2'] });
    const broadcast = await service.sendOfferNotification({ title: 'Flash Deal', body: '30% off serums' });

    expect(targeted.targeted).toBe(1);
    expect(fcm.sent[0]).toMatchObject({ tokens: ['t2'], data: { type: 'PROMOTION', dealId: 'd-1' } });
    expect(broadcast).toMatchObject({ status: 'SENT', targeted: 2 });
    expect(fcm.sent[1]!.tokens).toEqual(['t1', 't2']);
  });

  it('converts data to FCM strings, dropping nested objects, nulls and reserved keys', () => {
    expect(toFcmData({ orderId: 'o1', n: 1, ok: false, nested: { a: 1 }, nothing: null, from: 'x', 'google.x': 'y' }))
      .toEqual({ orderId: 'o1', n: '1', ok: 'false' });
  });
});

describe('PushNotificationProvider', () => {
  const notification = {
    id: 'n-1', userId: 'u1', type: 'ORDER_STATUS' as const, title: 'Order confirmed', message: 'Your order ORE-1 has been confirmed.',
    data: { orderId: 'o-1', orderNumber: 'ORE-1', status: 'CONFIRMED', pickup: { branchName: 'Riyadh' } },
  };

  it('pushes the stored notification with its orderId, id and type', async () => {
    const push = { sendToUser: vi.fn().mockResolvedValue({ successCount: 1 }) };

    const result = await new PushNotificationProvider(push, { awaitDelivery: true }).send(notification);

    expect(result).toEqual({ provider: 'fcm', delivered: true });
    expect(push.sendToUser).toHaveBeenCalledWith('u1', {
      title: 'Order confirmed',
      body: 'Your order ORE-1 has been confirmed.',
      data: { orderId: 'o-1', orderNumber: 'ORE-1', status: 'CONFIRMED', notificationId: 'n-1', type: 'ORDER_STATUS' },
    });
  });

  it('returns immediately by default and finishes the push in the background', async () => {
    let finish!: () => void;
    const push = { sendToUser: vi.fn(() => new Promise<{ successCount: number }>((resolve) => { finish = () => resolve({ successCount: 1 }); })) };
    const provider = new PushNotificationProvider(push as never);

    const result = await provider.send(notification);
    expect(result.delivered).toBe(true);
    finish();
    await provider.whenIdle();
    expect(push.sendToUser).toHaveBeenCalledTimes(1);
  });

  it('never throws when the push fails', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const push = { sendToUser: vi.fn().mockRejectedValue(new Error('down')) };

    await expect(new PushNotificationProvider(push, { awaitDelivery: true }).send(notification)).resolves.toEqual({ provider: 'fcm', delivered: false });
    warn.mockRestore();
  });
});

describe('BG-17: targetUserId on user-targeted pushes', () => {
  const message = { title: 'Order confirmed', body: 'Your order is confirmed.', data: { orderId: 'o-1', status: 'CONFIRMED' } };

  it('sends each recipient of a multi-user push its own targetUserId, only to that user\'s devices', async () => {
    const fcm = createFakeMessaging();
    const store = fakeStore([{ userId: 'u1', token: 't1' }, { userId: 'u1', token: 't2' }, { userId: 'u2', token: 't3' }, { userId: 'u3', token: 't4' }]);
    const service = new FirebaseNotificationService(store, fcm);

    const result = await service.sendToUsers(['u1', 'u2'], message);

    expect(result).toEqual({ status: 'SENT', targeted: 3, successCount: 3, failureCount: 0, invalidTokensRemoved: 0 });
    expect(fcm.sent.map((m) => ({ tokens: m.tokens, targetUserId: m.data?.targetUserId }))).toEqual([
      { tokens: ['t1', 't2'], targetUserId: 'u1' },
      { tokens: ['t3'], targetUserId: 'u2' },
    ]);
    for (const sent of fcm.sent) {
      expect(sent.data).toMatchObject({ orderId: 'o-1', status: 'CONFIRMED' });
      expect(typeof sent.data?.targetUserId).toBe('string');
    }
  });

  it('always uses the recipient\'s id, even when the caller put another targetUserId in data', async () => {
    const fcm = createFakeMessaging();
    const service = new FirebaseNotificationService(fakeStore([{ userId: 'u2', token: 't3' }]), fcm);

    await service.sendToUser('u2', { ...message, data: { ...message.data, targetUserId: 'u1' } });

    expect(fcm.sent[0]!.data?.targetUserId).toBe('u2');
  });

  it('targets nobody (and invents no id) for a user without registered devices', async () => {
    const fcm = createFakeMessaging();
    const service = new FirebaseNotificationService(fakeStore([{ userId: 'u1', token: 't1' }]), fcm);

    const result = await service.sendToUsers(['deleted-or-unknown'], message);

    expect(result.status).toBe('NO_TARGETS');
    expect(fcm.sent).toHaveLength(0);
  });

  it('adds targetUserId per recipient to an offer sent to specific users', async () => {
    const fcm = createFakeMessaging();
    const service = new FirebaseNotificationService(fakeStore([{ userId: 'u1', token: 't1' }, { userId: 'u2', token: 't2' }]), fcm);

    await service.sendOfferNotification({ title: 'Flash Deal', body: '30% off', data: { dealId: 'd-1' }, userIds: ['u1', 'u2'] });

    expect(fcm.sent.map((m) => [m.tokens, m.data])).toEqual([
      [['t1'], { type: 'PROMOTION', dealId: 'd-1', targetUserId: 'u1' }],
      [['t2'], { type: 'PROMOTION', dealId: 'd-1', targetUserId: 'u2' }],
    ]);
  });

  it('never sends targetUserId on a true broadcast or a token-only push, even if the caller supplied one', async () => {
    const fcm = createFakeMessaging();
    const service = new FirebaseNotificationService(fakeStore([{ userId: 'u1', token: 't1' }, { userId: 'u2', token: 't2' }]), fcm);

    await service.sendOfferNotification({ title: 'Flash Deal', body: '30% off', data: { dealId: 'd-1', targetUserId: 'u1' } });
    await service.sendOfferNotification({ title: 'Flash Deal', body: '30% off', tokens: ['t2'], data: { targetUserId: 'u1' } });
    await service.sendToTokens(['t1'], { ...message, data: { ...message.data, targetUserId: 'u9' } });

    expect(fcm.sent).toHaveLength(3);
    expect(fcm.sent[0]!.tokens).toEqual(['t1', 't2']);
    for (const sent of fcm.sent) expect(sent.data).not.toHaveProperty('targetUserId');
    expect(fcm.sent[0]!.data).toEqual({ type: 'PROMOTION', dealId: 'd-1' });
  });

  it('pushes a stored notification with exactly the machine-readable keys and targetUserId = its recipient', async () => {
    const fcm = createFakeMessaging();
    const push = new FirebaseNotificationService(fakeStore([{ userId: 'u1', token: 't1' }, { userId: 'u2', token: 't2' }]), fcm);
    const provider = new PushNotificationProvider(push, { awaitDelivery: true });

    await provider.send({
      id: 'n-2', userId: 'u2', type: 'ORDER_STATUS', title: 'Order confirmed', message: 'Your order is confirmed.',
      data: { orderId: 'o-1', orderNumber: 'ORE-1', status: 'CONFIRMED', deepLink: '/orders/o-1' },
    });

    expect(fcm.sent).toHaveLength(1);
    expect(fcm.sent[0]!.tokens).toEqual(['t2']);
    expect(fcm.sent[0]!.data).toEqual({
      orderId: 'o-1', orderNumber: 'ORE-1', status: 'CONFIRMED', deepLink: '/orders/o-1',
      notificationId: 'n-2', type: 'ORDER_STATUS', targetUserId: 'u2',
    });
  });
});
