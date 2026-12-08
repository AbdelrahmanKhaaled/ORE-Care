import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateAccessToken } from '@/common/utils/jwt.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { hashDeviceToken } from '@/modules/notifications/device-tokens.repository.js';

import { createDeviceTokenModel, type DeviceTokenRow } from '../../helpers/fake-push.js';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const PATH = '/api/v1/notifications/device-token';
const ANDROID_TOKEN = 'dGVzdC1hbmRyb2lk:APA91bH-android-registration-token';
const IOS_TOKEN = 'ZXhhbXBsZS1pb3M:APA91bH-ios-registration-token';

describe('Device token registration (/notifications/device-token)', () => {
  let app: Express;
  let users: Row[];
  let rows: DeviceTokenRow[];
  let alice: { id: string; token: string };
  let bob: { id: string; token: string };

  const seedUser = (fullName: string) => {
    const id = generateUuidV7();
    const phoneE164 = `+9665${Math.floor(10000000 + Math.random() * 89999999)}`;
    users.push({ id, fullName, phoneE164, email: null, role: 'CUSTOMER', status: 'ACTIVE', deletedAt: null });
    return { id, token: generateAccessToken({ userId: id, phoneE164, role: 'CUSTOMER' }) };
  };
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const register = (user: { token: string }, body: Row) => request(app).post(PATH).set(bearer(user.token)).send(body);
  const remove = (user: { token: string }, body: Row) => request(app).delete(PATH).set(bearer(user.token)).send(body);

  beforeEach(() => {
    users = [];
    rows = [];
    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([{ 1: 1 }]),
      user: { findUnique: vi.fn(async ({ where }: Row) => users.find((u) => u.id === where.id) ?? null) },
      deviceToken: createDeviceTokenModel(users as never, rows).model,
    };
    app = createApp({ config: env, appInfo, prisma: prisma as unknown as PrismaClient });
    alice = seedUser('Alice');
    bob = seedUser('Bob');
  });

  it('registers an Android token for the signed-in user', async () => {
    const res = await register(alice, { token: ANDROID_TOKEN, platform: 'android' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, message: 'Device token registered successfully', data: { platform: 'android' } });
    expect(res.body.data).not.toHaveProperty('token');
    expect(rows).toEqual([expect.objectContaining({ userId: alice.id, platform: 'ANDROID', token: ANDROID_TOKEN, tokenHash: hashDeviceToken(ANDROID_TOKEN) })]);
  });

  it('registers an iOS token for the signed-in user', async () => {
    const res = await register(alice, { token: IOS_TOKEN, platform: 'ios' });

    expect(res.status).toBe(200);
    expect(res.body.data.platform).toBe('ios');
    expect(rows).toEqual([expect.objectContaining({ userId: alice.id, platform: 'IOS' })]);
  });

  it('does not duplicate a token registered twice', async () => {
    const first = await register(alice, { token: ANDROID_TOKEN, platform: 'android' });
    const second = await register(alice, { token: ANDROID_TOKEN, platform: 'android' });

    expect(second.status).toBe(200);
    expect(second.body.data.id).toBe(first.body.data.id);
    expect(rows).toHaveLength(1);
  });

  it('moves a token registered by another account to the current user', async () => {
    await register(alice, { token: ANDROID_TOKEN, platform: 'android' });

    const res = await register(bob, { token: ANDROID_TOKEN, platform: 'android' });

    expect(res.status).toBe(200);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.userId).toBe(bob.id);
  });

  it.each([
    [{}, 'token'],
    [{ platform: 'android' }, 'token'],
    [{ token: '', platform: 'android' }, 'token'],
    [{ token: '   ', platform: 'ios' }, 'token'],
    [{ token: 12345, platform: 'ios' }, 'token'],
    [{ token: ANDROID_TOKEN }, 'platform'],
    [{ token: ANDROID_TOKEN, platform: 'Android' }, 'platform'],
    [{ token: ANDROID_TOKEN, platform: 'web' }, 'platform'],
  ])('rejects invalid body %j (422 on %s)', async (body, field) => {
    const res = await register(alice, body);

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ success: false, code: 'VALIDATION_ERROR' });
    expect(JSON.stringify(res.body)).toContain(field);
    expect(rows).toHaveLength(0);
  });

  it('requires authentication for both endpoints', async () => {
    const post = await request(app).post(PATH).send({ token: ANDROID_TOKEN, platform: 'android' });
    const del = await request(app).delete(PATH).send({ token: ANDROID_TOKEN });

    expect(post.status).toBe(401);
    expect(del.status).toBe(401);
    expect(rows).toHaveLength(0);
  });

  it('is not an authentication credential: a device token cannot be used as a bearer token', async () => {
    await register(alice, { token: ANDROID_TOKEN, platform: 'android' });

    const res = await request(app).get('/api/v1/notifications/unread-count').set(bearer(ANDROID_TOKEN));

    expect(res.status).toBe(401);
  });

  it('deletes the current user\'s own token', async () => {
    await register(alice, { token: ANDROID_TOKEN, platform: 'android' });
    await register(alice, { token: IOS_TOKEN, platform: 'ios' });

    const res = await remove(alice, { token: ANDROID_TOKEN });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, data: { removed: true } });
    expect(rows.map((r) => r.token)).toEqual([IOS_TOKEN]);
  });

  it('cannot delete another user\'s token', async () => {
    await register(bob, { token: IOS_TOKEN, platform: 'ios' });

    const res = await remove(alice, { token: IOS_TOKEN });

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ removed: false });
    expect(rows).toEqual([expect.objectContaining({ userId: bob.id, token: IOS_TOKEN })]);
  });

  it('is idempotent on delete and validates the body', async () => {
    await register(alice, { token: ANDROID_TOKEN, platform: 'android' });
    await remove(alice, { token: ANDROID_TOKEN });

    const again = await remove(alice, { token: ANDROID_TOKEN });
    const empty = await remove(alice, { token: '' });

    expect(again.status).toBe(200);
    expect(again.body.data.removed).toBe(false);
    expect(empty.status).toBe(422);
  });
});
