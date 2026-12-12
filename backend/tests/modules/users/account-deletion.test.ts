import crypto from 'node:crypto';

import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '@/app.js';
import { generateAccessToken } from '@/common/utils/jwt.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { hashDeviceToken } from '@/modules/notifications/device-tokens.repository.js';
import { createUsersModule } from '@/modules/users/users.module.js';
import { DELETED_USER_NAME, deletedPhonePlaceholder } from '@/modules/users/users.service.js';

import { type AccountDb, createAccountPrisma, PASSWORD, seedCustomer } from '../../helpers/fake-account.js';

describe('Account deletion (DELETE /users/me, DELETE /auth/me)', () => {
  let store: AccountDb;
  let app: Express;
  const SARA_PHONE = '+966501234567';
  const OMAR_PHONE = '+966509876543';
  let saraId: string;
  let omarId: string;

  const login = (phone: string) => request(app).post('/api/v1/auth/login').send({ phone, password: PASSWORD });
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const registerToken = (accessToken: string, token: string, platform = 'android') =>
    request(app).post('/api/v1/notifications/device-token').set(bearer(accessToken)).send({ token, platform });

  beforeEach(() => {
    store = createAccountPrisma();
    app = createApp({ config: env, appInfo, prisma: store.db as unknown as PrismaClient });
    saraId = seedCustomer(store, SARA_PHONE);
    omarId = seedCustomer(store, OMAR_PHONE, 'Omar Khalid');
  });

  it('deletes the signed-in account: anonymizes it, removes sessions, device tokens and personal data', async () => {
    const sara = (await login(SARA_PHONE)).body.data.tokens;
    await login(SARA_PHONE); // a second device/session
    expect(await registerToken(sara.accessToken, 'sara-phone-token', 'ios')).toHaveProperty('status', 200);
    expect(await registerToken(sara.accessToken, 'sara-tablet-token', 'android')).toHaveProperty('status', 200);

    const res = await request(app).delete('/api/v1/auth/me').set(bearer(sara.accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, message: 'Account deleted successfully', data: { deleted: true } });
    const user = store.users.find((u) => u.id === saraId)!;
    expect(user.deletedAt).toBeInstanceOf(Date);
    expect(user).toMatchObject({
      fullName: DELETED_USER_NAME, phoneE164: deletedPhonePlaceholder(saraId), phoneCountryCode: '', phoneNumber: '',
      email: null, phoneVerifiedAt: null, lastLoginAt: null,
    });
    expect(user.passwordHash).not.toMatch(/^scrypt:/);
    expect(store.refreshTokens.filter((t) => t.userId === saraId)).toHaveLength(0);
    expect(store.deviceTokens.filter((t) => t.userId === saraId)).toHaveLength(0);
    expect(store.profiles.find((p) => p.userId === saraId)).toBeUndefined();
    expect(store.otps.find((o) => o.phoneE164 === SARA_PHONE)).toBeUndefined();
    for (const [table, rows] of Object.entries(store.personal)) {
      expect(rows.filter((r) => r.userId === saraId), table).toHaveLength(0);
    }
  });

  it('keeps the order history, loyalty records and order snapshots of the deleted account', async () => {
    const sara = (await login(SARA_PHONE)).body.data.tokens;
    const ordersBefore = structuredClone(store.orders);

    await request(app).delete('/api/v1/users/me').set(bearer(sara.accessToken)).expect(200);

    expect(store.orders).toEqual(ordersBefore);
    expect(store.orders.find((o) => o.userId === saraId)).toMatchObject({ customerPhone: SARA_PHONE });
    expect(store.loyaltyAccounts.find((a) => a.userId === saraId)).toMatchObject({ balance: 120 });
    expect(store.users.find((u) => u.id === saraId)).toBeDefined(); // row kept: orders reference it
  });

  it('rejects unauthenticated deletion with 401 in the standard error format', async () => {
    for (const path of ['/api/v1/auth/me', '/api/v1/users/me', '/api/auth/me']) {
      const res = await request(app).delete(path);
      expect(res.status, path).toBe(401);
      expect(res.body).toMatchObject({ success: false, code: 'UNAUTHORIZED' });
    }
    const invalid = await request(app).delete('/api/v1/auth/me').set(bearer('not-a-jwt'));
    expect(invalid.status).toBe(401);
    expect(store.users.every((u) => u.deletedAt === null)).toBe(true);
  });

  it('does not put the public /auth endpoints behind authentication', async () => {
    expect((await login(OMAR_PHONE)).status).toBe(200);
    expect((await request(app).post('/api/v1/auth/logout').send({})).status).toBe(200);
  });

  it('is idempotent: a repeated request is refused as unauthenticated and changes nothing', async () => {
    const sara = (await login(SARA_PHONE)).body.data.tokens;
    await request(app).delete('/api/v1/auth/me').set(bearer(sara.accessToken)).expect(200);
    const afterFirst = structuredClone(store.users.find((u) => u.id === saraId));

    const again = await request(app).delete('/api/v1/auth/me').set(bearer(sara.accessToken));

    expect(again.status).toBe(401);
    expect(store.users.find((u) => u.id === saraId)).toEqual(afterFirst);
  });

  it('returns the original deletion when the service is called again for a deleted account', async () => {
    const { service } = createUsersModule({ database: store.db as unknown as PrismaClient });
    const first = await service.deleteAccount(saraId);
    const second = await service.deleteAccount(saraId);

    expect(second).toEqual(first);
    expect(store.db.user.updateMany).toHaveBeenCalledTimes(1);
  });

  it('only ever deletes the caller: ids in the body or query are ignored, other users are untouched', async () => {
    const sara = (await login(SARA_PHONE)).body.data.tokens;
    const omar = (await login(OMAR_PHONE)).body.data.tokens;
    await registerToken(omar.accessToken, 'omar-token');

    const res = await request(app)
      .delete(`/api/v1/users/me?userId=${omarId}`)
      .set(bearer(sara.accessToken))
      .send({ userId: omarId, id: omarId });

    expect(res.status).toBe(200);
    expect(store.users.find((u) => u.id === saraId)!.deletedAt).toBeInstanceOf(Date);
    const omarRow = store.users.find((u) => u.id === omarId)!;
    expect(omarRow).toMatchObject({ deletedAt: null, phoneE164: OMAR_PHONE, fullName: 'Omar Khalid' });
    expect(store.deviceTokens.map((t) => t.tokenHash)).toEqual([hashDeviceToken('omar-token')]);
    expect(store.refreshTokens.filter((t) => t.userId === omarId).length).toBeGreaterThan(0);
    expect((await request(app).get('/api/v1/notifications/unread-count').set(bearer(omar.accessToken))).status).not.toBe(401);
  });

  it('refuses administrator accounts with 403', async () => {
    const adminId = generateUuidV7();
    store.users.push({ id: adminId, fullName: 'Admin', phoneE164: '+966500000001', email: 'admin@orecare.com', role: 'ADMIN', status: 'ACTIVE', deletedAt: null });
    const token = generateAccessToken({ userId: adminId, role: 'ADMIN', email: 'admin@orecare.com' });

    const res = await request(app).delete('/api/v1/auth/me').set(bearer(token));

    expect(res.status).toBe(403);
    expect(store.users.find((u) => u.id === adminId)!.deletedAt).toBeNull();
  });

  describe('authentication after deletion', () => {
    it('rejects the still-unexpired access token of the deleted account', async () => {
      const sara = (await login(SARA_PHONE)).body.data.tokens;
      await request(app).delete('/api/v1/auth/me').set(bearer(sara.accessToken)).expect(200);

      const me = await request(app).get('/api/v1/users/me').set(bearer(sara.accessToken));
      const register = await registerToken(sara.accessToken, 'late-token');

      expect(me.status).toBe(401);
      expect(register.status).toBe(401);
      expect(store.deviceTokens).toHaveLength(0);
    });

    it('removes the biometric keys: the device can no longer get a challenge or sign in, even with an earlier challenge', async () => {
      const sara = (await login(SARA_PHONE)).body.data.tokens;
      const omar = (await login(OMAR_PHONE)).body.data.tokens;
      const enrol = async (accessToken: string) => {
        const device = { deviceId: crypto.randomUUID(), keys: crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }) };
        const publicKey = device.keys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
        await request(app).post('/api/v1/auth/biometric/register').set(bearer(accessToken))
          .send({ deviceId: device.deviceId, publicKey, algorithm: 'ES256' }).expect(201);
        return device;
      };
      const saraPhone = await enrol(sara.accessToken);
      await enrol(sara.accessToken);
      const omarPhone = await enrol(omar.accessToken);
      const pending = (await request(app).post('/api/v1/auth/biometric/challenge').send({ deviceId: saraPhone.deviceId })).body.data;

      await request(app).delete('/api/v1/auth/me').set(bearer(sara.accessToken)).expect(200);

      expect(store.biometric.credentials.filter((c) => c.userId === saraId)).toHaveLength(0);
      expect(store.biometric.challenges).toHaveLength(0);
      const signature = crypto.sign('sha256', Buffer.from(pending.signedMessage, 'utf8'), saraPhone.keys.privateKey).toString('base64');
      const verify = await request(app).post('/api/v1/auth/biometric/verify')
        .send({ deviceId: saraPhone.deviceId, challengeId: pending.challengeId, signature });
      expect(verify.status).toBe(401);
      expect(JSON.stringify(verify.body)).not.toContain('accessToken');
      expect((await request(app).post('/api/v1/auth/biometric/challenge').send({ deviceId: saraPhone.deviceId })).status).toBe(401);
      expect(store.refreshTokens.filter((t) => t.userId === saraId)).toHaveLength(0);
      // Other accounts keep theirs.
      expect(store.biometric.credentials.map((c) => c.deviceId)).toEqual([omarPhone.deviceId]);
      expect((await request(app).post('/api/v1/auth/biometric/challenge').send({ deviceId: omarPhone.deviceId })).status).toBe(200);
    });

    it('rejects the refresh token of the deleted account', async () => {
      const sara = (await login(SARA_PHONE)).body.data.tokens;
      await request(app).delete('/api/v1/auth/me').set(bearer(sara.accessToken)).expect(200);

      const refresh = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: sara.refreshToken });

      expect(refresh.status).toBe(401);
      expect(refresh.body.data?.accessToken).toBeUndefined();
      // The deletion removed every session row and the refresh attempt stored no new one.
      expect(store.refreshTokens.filter((t) => t.userId === saraId)).toHaveLength(0);
    });

    it('refuses a refresh token that survived for a deleted account and revokes it', async () => {
      const sara = (await login(SARA_PHONE)).body.data.tokens;
      store.users.find((u) => u.id === saraId)!.deletedAt = new Date(); // deleted outside the endpoint

      const refresh = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: sara.refreshToken });

      expect(refresh.status).toBe(401);
      expect(store.refreshTokens.filter((t) => t.userId === saraId).every((t) => t.revokedAt !== null)).toBe(true);
    });

    it('cannot sign in again with the old phone and password; the phone can register anew', async () => {
      const sara = (await login(SARA_PHONE)).body.data.tokens;
      await request(app).delete('/api/v1/auth/me').set(bearer(sara.accessToken)).expect(200);

      const signIn = await login(SARA_PHONE);
      const signUp = await request(app).post('/api/v1/auth/register/request-otp').send({ fullName: 'Sara', phone: SARA_PHONE, password: PASSWORD, acceptTerms: true });

      expect(signIn.status).toBe(401);
      expect(signUp.status).not.toBe(409);
    });

    it('keeps sign-in and refresh rotation working for other accounts', async () => {
      const sara = (await login(SARA_PHONE)).body.data.tokens;
      const omar = (await login(OMAR_PHONE)).body.data.tokens;
      await request(app).delete('/api/v1/auth/me').set(bearer(sara.accessToken)).expect(200);

      const refreshed = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: omar.refreshToken });
      const me = await request(app).get('/api/v1/users/me').set(bearer(refreshed.body.data.accessToken));

      expect(refreshed.status).toBe(200);
      expect(refreshed.body.data.refreshToken).not.toBe(omar.refreshToken);
      expect(me.status).toBe(200);
      expect(me.body.data.id).toBe(omarId);
    });
  });
});
