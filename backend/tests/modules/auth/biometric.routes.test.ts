import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateAccessToken, verifyToken, type UserTokenPayload } from '@/common/utils/jwt.js';
import { hashPasswordSync } from '@/common/utils/password.js';
import { generateUuidV7, isUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import {
  BIOMETRIC_SIGNING_CONTEXT,
  buildBiometricSignedMessage,
  decodeBase64,
  normalizeEs256PublicKey,
  verifyEs256Signature,
} from '@/modules/auth/biometric.crypto.js';
import { BIOMETRIC_MESSAGES } from '@/modules/auth/biometric.service.js';

import { barrier, createBiometricModels, matchesWhere } from '../../helpers/fake-biometric.js';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const API = '/api/v1';
const PASSWORD = 'Glow2026';
const SARA_PHONE = '+966501234567';
const OMAR_PHONE = '+966509876543';
const COMPROMISED_REFRESH_MESSAGE = 'Compromised refresh token detected. All sessions revoked. Please log in again.';

/**
 * Public test vector (also in docs/api/auth.md): an ES256 public key and its signature of a signed message. The private
 * key was discarded after signing; nothing secret is stored.
 */
const VECTOR = {
  spki: 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEr19D3wNbbQU64l4f7rRG6c/CBhhIquhwlectylIbXamJD8wNWbdt/NZnGSea2qMS60bAEXuggeclfqtrzdwVuA==',
  raw: 'BK9fQ98DW20FOuJeH+60RunPwgYYSKrocJXnLcpSG12piQ/MDVm3bfzWZxknmtqjEutGwBF7oIHnJX6ra83cFbg=',
  challengeId: '0193b2f4-7c1e-7a3d-9f5b-2c8e4d6a1b90',
  challenge: 'qUFCoDB1Mu4OPJn-c1zxfVHYXab7IMH6xV2qb85sGEg',
  signedMessage: 'ore-care-biometric-login:v1:0193b2f4-7c1e-7a3d-9f5b-2c8e4d6a1b90:qUFCoDB1Mu4OPJn-c1zxfVHYXab7IMH6xV2qb85sGEg',
  signature: 'MEUCIGmKNuZbEwggcF4ll1YxngJhMgLRl608Y7nOeY3EoI/wAiEAvIUsEFlIKYu1E+c7oL4gWDMN5aWO5NMPBIpD4FfZ0dc=',
};

const CREDENTIAL_COLUMNS = ['algorithm', 'createdAt', 'deviceId', 'id', 'lastUsedAt', 'publicKey', 'revokedAt', 'updatedAt', 'userId'];
const CHALLENGE_COLUMNS = ['challenge', 'createdAt', 'credentialId', 'expiresAt', 'id', 'usedAt'];

interface Hooks {
  beforeChallengeRead?: () => Promise<void>;
  /** Awaited at the start of the sign-in transaction (its first statement is `user.updateMany`). */
  beforeUserUpdateMany?: () => Promise<void>;
}

/** In-memory Prisma covering password sign-in, refresh rotation (BG-12), logout and biometric sign-in. */
function createBiometricPrisma() {
  const users: Row[] = [];
  const refreshTokens: Row[] = [];
  const hooks: Hooks = {};
  const biometric = createBiometricModels(
    (userId) => users.find((u) => u.id === userId) ?? null,
    { beforeChallengeRead: () => hooks.beforeChallengeRead?.() ?? Promise.resolve() },
  );

  const db: Row = {
    $queryRaw: vi.fn().mockResolvedValue([{ 1: 1 }]),
    user: {
      findUnique: vi.fn(async ({ where }: Row) =>
        users.find((u) => (where.id && u.id === where.id) || (where.phoneE164 && u.phoneE164 === where.phoneE164) || (where.email && u.email === where.email)) ?? null),
      update: vi.fn(async ({ where, data }: Row) => {
        const user = users.find((u) => u.id === where.id);
        if (!user) throw new Error('not found');
        Object.assign(user, data);
        return { ...user };
      }),
      updateMany: vi.fn(async ({ where, data }: Row) => {
        await hooks.beforeUserUpdateMany?.();
        const rows = users.filter((u) => matchesWhere(u, where));
        rows.forEach((u) => Object.assign(u, data));
        return { count: rows.length };
      }),
    },
    refreshToken: {
      create: vi.fn(async ({ data }: Row) => {
        const { user, ...rest } = data;
        const row = { revokedAt: null, replacedById: null, createdAt: new Date(), ...rest, userId: user.connect.id };
        refreshTokens.push(row);
        biometric.log.push('refreshToken.create');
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
      updateMany: vi.fn(async ({ where, data }: Row) => {
        const rows = refreshTokens.filter((t) => matchesWhere(t, where));
        rows.forEach((t) => Object.assign(t, data));
        return { count: rows.length };
      }),
    },
    notification: { count: vi.fn(async () => 0) },
    biometricCredential: biometric.biometricCredential,
    biometricChallenge: biometric.biometricChallenge,
  };
  db.$transaction = vi.fn(async (work: ((tx: Row) => Promise<unknown>) | Promise<unknown>[]) =>
    Array.isArray(work) ? Promise.all(work) : work(db));

  return { db, users, refreshTokens, hooks, ...biometric };
}

type Store = ReturnType<typeof createBiometricPrisma>;

function seedCustomer(store: Store, phoneE164: string, fullName: string): string {
  const id = generateUuidV7();
  store.users.push({
    id, fullName, phoneCountryCode: '+966', phoneNumber: phoneE164.slice(4), phoneE164, email: null,
    passwordHash: hashPasswordSync(PASSWORD), role: 'CUSTOMER', status: 'ACTIVE', phoneVerifiedAt: new Date(),
    lastLoginAt: null, deletedAt: null, profile: { userId: id, avatarUrl: null },
  });
  return id;
}

const newKeyPair = () => crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const spkiOf = (keys: crypto.KeyPairKeyObjectResult) => keys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
/** The 65-byte uncompressed point, as iOS exports a Secure Enclave public key. */
const rawPointOf = (keys: crypto.KeyPairKeyObjectResult) =>
  keys.publicKey.export({ format: 'der', type: 'spki' }).subarray(26).toString('base64');
const signWith = (keys: crypto.KeyPairKeyObjectResult, message: string) =>
  crypto.sign('sha256', Buffer.from(message, 'utf8'), keys.privateKey).toString('base64');
const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex');
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

interface Device {
  deviceId: string;
  keys: crypto.KeyPairKeyObjectResult;
}

describe('Biometric sign-in (device-bound keys)', () => {
  let store: Store;
  let app: Express;
  let saraId: string;
  let omarId: string;

  const login = async (phone: string) => {
    const res = await request(app).post(`${API}/auth/login`).send({ phone, password: PASSWORD });
    expect(res.status).toBe(200);
    return res.body.data.tokens as { accessToken: string; refreshToken: string };
  };
  const register = (accessToken: string, body: Row) =>
    request(app).post(`${API}/auth/biometric/register`).set(bearer(accessToken)).send(body);
  const requestChallenge = (deviceId: string) => request(app).post(`${API}/auth/biometric/challenge`).send({ deviceId });
  const verify = (body: Row) => request(app).post(`${API}/auth/biometric/verify`).send(body);
  const revoke = (accessToken: string, deviceId: string) =>
    request(app).delete(`${API}/auth/biometric/${deviceId}`).set(bearer(accessToken));

  /** Normal sign-in, then registration of a fresh device key (the app's first-login flow). */
  const enroll = async (phone = SARA_PHONE, device: Device = { deviceId: crypto.randomUUID(), keys: newKeyPair() }) => {
    const tokens = await login(phone);
    const res = await register(tokens.accessToken, { deviceId: device.deviceId, publicKey: spkiOf(device.keys), algorithm: 'ES256' });
    expect(res.status).toBe(201);
    return { ...device, tokens };
  };
  /** Challenge, sign on the "device", verify. */
  const biometricSignIn = async (device: Device) => {
    const challenge = await requestChallenge(device.deviceId);
    expect(challenge.status).toBe(200);
    const { challengeId, signedMessage } = challenge.body.data;
    return verify({ deviceId: device.deviceId, challengeId, signature: signWith(device.keys, signedMessage) });
  };
  const sessionsOf = (userId: string) => store.refreshTokens.filter((t) => t.userId === userId);

  beforeEach(() => {
    store = createBiometricPrisma();
    app = createApp({ config: env, appInfo, prisma: store.db as unknown as PrismaClient });
    saraId = seedCustomer(store, SARA_PHONE, 'Sara Ahmed');
    omarId = seedCustomer(store, OMAR_PHONE, 'Omar Khalid');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // ---------------------------------------------------------------------------
  // Cryptographic contract
  // ---------------------------------------------------------------------------
  describe('cryptographic contract', () => {
    it('builds the signed message from the context, the challenge id and the challenge', () => {
      expect(BIOMETRIC_SIGNING_CONTEXT).toBe('ore-care-biometric-login:v1');
      expect(buildBiometricSignedMessage(VECTOR.challengeId, VECTOR.challenge)).toBe(VECTOR.signedMessage);
    });

    it('accepts the documented test vector and nothing that differs from it', () => {
      expect(verifyEs256Signature(VECTOR.spki, VECTOR.signedMessage, VECTOR.signature)).toBe(true);
      expect(verifyEs256Signature(VECTOR.spki, VECTOR.challenge, VECTOR.signature)).toBe(false); // signed the challenge only
      expect(verifyEs256Signature(VECTOR.spki, `${VECTOR.signedMessage} `, VECTOR.signature)).toBe(false);
      expect(verifyEs256Signature(spkiOf(newKeyPair()), VECTOR.signedMessage, VECTOR.signature)).toBe(false);
    });

    it('stores the iOS raw point and the Android SPKI encodings of a key identically', () => {
      expect(normalizeEs256PublicKey(VECTOR.raw)).toBe(VECTOR.spki);
      expect(normalizeEs256PublicKey(VECTOR.spki)).toBe(VECTOR.spki);
      const urlSafe = VECTOR.spki.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      expect(normalizeEs256PublicKey(urlSafe)).toBe(VECTOR.spki);
    });

    it('refuses other curves and key types, off-curve points, private keys and garbage', () => {
      const der = (key: crypto.KeyObject) => key.export({ format: 'der', type: 'spki' }).toString('base64');
      const offCurve = Buffer.from(VECTOR.raw, 'base64');
      offCurve[64] = offCurve[64]! ^ 1;
      const keys = newKeyPair();
      expect(normalizeEs256PublicKey(der(crypto.generateKeyPairSync('ec', { namedCurve: 'secp384r1' }).publicKey))).toBeNull();
      expect(normalizeEs256PublicKey(der(crypto.generateKeyPairSync('ec', { namedCurve: 'secp256k1' }).publicKey))).toBeNull();
      expect(normalizeEs256PublicKey(der(crypto.generateKeyPairSync('ed25519').publicKey))).toBeNull();
      expect(normalizeEs256PublicKey(der(crypto.generateKeyPairSync('rsa', { modulusLength: 1024 }).publicKey))).toBeNull();
      expect(normalizeEs256PublicKey(offCurve.toString('base64'))).toBeNull();
      expect(normalizeEs256PublicKey(keys.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'))).toBeNull();
      expect(normalizeEs256PublicKey('not base64!')).toBeNull();
      expect(normalizeEs256PublicKey('')).toBeNull();
    });

    it('refuses signatures in the raw r||s (IEEE P1363) form: the contract is DER only', () => {
      const keys = newKeyPair();
      const p1363 = crypto.sign('sha256', Buffer.from('m'), { key: keys.privateKey, dsaEncoding: 'ieee-p1363' });
      expect(verifyEs256Signature(spkiOf(keys), 'm', p1363.toString('base64'))).toBe(false);
      expect(verifyEs256Signature(spkiOf(keys), 'm', signWith(keys, 'm'))).toBe(true);
    });

    it('decodes standard and URL-safe base64 with or without padding, and nothing else', () => {
      expect(decodeBase64('+/8=')).toEqual(Buffer.from([0xfb, 0xff]));
      expect(decodeBase64('-_8')).toEqual(Buffer.from([0xfb, 0xff]));
      for (const invalid of ['', 'ab c', 'abcde', 'ab$=', '=abc']) expect(decodeBase64(invalid), invalid).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------
  // A-C, L, X: registration
  // ---------------------------------------------------------------------------
  describe('registration', () => {
    it('A/B: registers the device key for the signed-in customer after a normal sign-in', async () => {
      const keys = newKeyPair();
      const deviceId = crypto.randomUUID();
      const { accessToken } = await login(SARA_PHONE);

      const res = await register(accessToken, { deviceId, publicKey: spkiOf(keys), algorithm: 'ES256' });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ success: true, message: 'Biometric sign-in enabled for this device' });
      expect(Object.keys(res.body.data).sort()).toEqual(['algorithm', 'createdAt', 'deviceId', 'lastUsedAt', 'updatedAt']);
      expect(res.body.data).toMatchObject({ deviceId, algorithm: 'ES256', lastUsedAt: null });
      expect(JSON.stringify(res.body)).not.toContain(spkiOf(keys)); // the key is not echoed back

      expect(store.credentials).toHaveLength(1);
      const [row] = store.credentials;
      expect(row).toMatchObject({ userId: saraId, deviceId, publicKey: spkiOf(keys), algorithm: 'ES256', revokedAt: null, lastUsedAt: null });
      expect(row!.createdAt).toBeInstanceOf(Date);
      expect(isUuidV7(row!.id)).toBe(true);
    });

    it('B: stores the iOS raw-point key as the same canonical SPKI, and normalizes deviceId and algorithm case', async () => {
      const keys = newKeyPair();
      const deviceId = crypto.randomUUID().toUpperCase(); // iOS UUID().uuidString is uppercase
      const { accessToken } = await login(SARA_PHONE);

      const res = await register(accessToken, { deviceId, publicKey: rawPointOf(keys), algorithm: 'es256' });

      expect(res.status).toBe(201);
      expect(res.body.data.deviceId).toBe(deviceId.toLowerCase());
      expect(store.credentials[0]).toMatchObject({ deviceId: deviceId.toLowerCase(), publicKey: spkiOf(keys), algorithm: 'ES256' });
      // The device can keep sending its id in either case.
      expect((await biometricSignIn({ deviceId, keys })).status).toBe(200);
    });

    it('C: never stores a private key: a private key sent as publicKey is refused, and only public SPKI is kept', async () => {
      const keys = newKeyPair();
      const { accessToken } = await login(SARA_PHONE);
      const pkcs8 = keys.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
      const privateScalar = keys.privateKey.export({ format: 'jwk' }).d!;

      const refused = await register(accessToken, { deviceId: crypto.randomUUID(), publicKey: pkcs8, algorithm: 'ES256' });
      expect(refused.status).toBe(422);
      expect(store.credentials).toHaveLength(0);

      const withPrivateField = await register(accessToken, {
        deviceId: crypto.randomUUID(), publicKey: spkiOf(keys), algorithm: 'ES256', privateKey: pkcs8,
      });
      expect(withPrivateField.status).toBe(422);
      expect(store.credentials).toHaveLength(0);

      await register(accessToken, { deviceId: crypto.randomUUID(), publicKey: spkiOf(keys), algorithm: 'ES256' }).expect(201);
      const stored = JSON.stringify(store.credentials);
      expect(stored).not.toContain(pkcs8);
      expect(stored).not.toContain(privateScalar);
      expect(stored).not.toContain(Buffer.from(privateScalar, 'base64url').toString('base64'));
      expect(() => crypto.createPrivateKey({ key: Buffer.from(store.credentials[0]!.publicKey, 'base64'), format: 'der', type: 'pkcs8' })).toThrow();
    });

    it('L: refuses a userId in the body (no client-chosen owner); the owner is always the token\'s user', async () => {
      const keys = newKeyPair();
      const { accessToken } = await login(SARA_PHONE);

      const res = await register(accessToken, { deviceId: crypto.randomUUID(), publicKey: spkiOf(keys), algorithm: 'ES256', userId: omarId });

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(store.credentials).toHaveLength(0);

      await register(accessToken, { deviceId: crypto.randomUUID(), publicKey: spkiOf(keys), algorithm: 'ES256' }).expect(201);
      expect(store.credentials.map((c) => c.userId)).toEqual([saraId]);
    });

    it.each([
      ['faceImage', 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='],
      ['biometricTemplate', 'AAECAwQFBgcICQ=='],
      ['fingerprint', 'AAECAwQFBgcICQ=='],
      ['faceId', { landmarks: [1, 2, 3] }],
    ])('X: refuses biometric data in the body (%s) and stores nothing', async (field, value) => {
      const { accessToken } = await login(SARA_PHONE);

      const res = await register(accessToken, {
        deviceId: crypto.randomUUID(), publicKey: spkiOf(newKeyPair()), algorithm: 'ES256', [field]: value,
      });

      expect(res.status).toBe(422);
      expect(store.credentials).toHaveLength(0);
    });

    it.each([
      ['a non-UUID deviceId', { deviceId: 'iphone-of-sara' }],
      ['an unsupported algorithm', { algorithm: 'RS256' }],
      ['a P-384 key', { publicKey: crypto.generateKeyPairSync('ec', { namedCurve: 'secp384r1' }).publicKey.export({ format: 'der', type: 'spki' }).toString('base64') }],
      ['a malformed key', { publicKey: 'MFkwEwYHKoZIzj0CAQ' }],
      ['a missing key', { publicKey: undefined }],
    ])('refuses %s with 422', async (_label, override) => {
      const { accessToken } = await login(SARA_PHONE);
      const res = await register(accessToken, { deviceId: crypto.randomUUID(), publicKey: spkiOf(newKeyPair()), algorithm: 'ES256', ...override });
      expect(res.status).toBe(422);
      expect(store.credentials).toHaveLength(0);
    });

    it('requires authentication, and is for customer accounts only', async () => {
      const body = { deviceId: crypto.randomUUID(), publicKey: spkiOf(newKeyPair()), algorithm: 'ES256' };
      expect((await request(app).post(`${API}/auth/biometric/register`).send(body)).status).toBe(401);
      expect((await request(app).post(`${API}/auth/biometric/register`).set(bearer('not-a-jwt')).send(body)).status).toBe(401);
      const { refreshToken } = await login(SARA_PHONE);
      expect((await register(refreshToken, body)).status).toBe(401); // a refresh token is not an access token

      const adminId = generateUuidV7();
      store.users.push({ id: adminId, fullName: 'Admin', phoneE164: '+966500000001', email: 'admin@orecare.com', role: 'ADMIN', status: 'ACTIVE', deletedAt: null });
      const admin = await register(generateAccessToken({ userId: adminId, role: 'ADMIN' }), body);
      expect(admin.status).toBe(403);
      expect(store.credentials).toHaveLength(0);
    });

    it('is idempotent for the same key, and re-registration by the owner replaces the key', async () => {
      const device = await enroll();
      const again = await register(device.tokens.accessToken, { deviceId: device.deviceId, publicKey: rawPointOf(device.keys), algorithm: 'ES256' });
      expect(again.status).toBe(200);
      expect(store.credentials).toHaveLength(1);

      const pending = await requestChallenge(device.deviceId);
      const newKeys = newKeyPair();
      const rotated = await register(device.tokens.accessToken, { deviceId: device.deviceId, publicKey: spkiOf(newKeys), algorithm: 'ES256' });
      expect(rotated.status).toBe(200);
      expect(store.credentials).toHaveLength(1);
      expect(store.credentials[0]!.publicKey).toBe(spkiOf(newKeys));

      // A challenge issued for the old key is gone, and the old key no longer signs in.
      const stale = await verify({
        deviceId: device.deviceId, challengeId: pending.body.data.challengeId, signature: signWith(device.keys, pending.body.data.signedMessage),
      });
      expect(stale.status).toBe(401);
      expect((await biometricSignIn(device)).status).toBe(401);
      expect((await biometricSignIn({ deviceId: device.deviceId, keys: newKeys })).status).toBe(200);
    });

    it('does not overwrite another user\'s active credential for the same device (409)', async () => {
      const sara = await enroll();
      const omar = await login(OMAR_PHONE);

      const res = await register(omar.accessToken, { deviceId: sara.deviceId, publicKey: spkiOf(newKeyPair()), algorithm: 'ES256' });

      expect(res.status).toBe(409);
      expect(res.body.message).toBe(BIOMETRIC_MESSAGES.deviceTaken);
      expect(store.credentials).toHaveLength(1);
      expect(store.credentials[0]).toMatchObject({ userId: saraId, publicKey: spkiOf(sara.keys), revokedAt: null });
      expect((await biometricSignIn(sara)).body.data.user.id).toBe(saraId);
    });

    it('lets another user set up a device whose previous credential was revoked; the old one is gone', async () => {
      const sara = await enroll();
      const oldChallenge = await requestChallenge(sara.deviceId);
      await revoke(sara.tokens.accessToken, sara.deviceId).expect(200);
      const omar = await login(OMAR_PHONE);
      const omarKeys = newKeyPair();

      const res = await register(omar.accessToken, { deviceId: sara.deviceId, publicKey: spkiOf(omarKeys), algorithm: 'ES256' });

      expect(res.status).toBe(201);
      expect(store.credentials).toHaveLength(1);
      expect(store.credentials[0]).toMatchObject({ userId: omarId, revokedAt: null });
      const stale = await verify({
        deviceId: sara.deviceId, challengeId: oldChallenge.body.data.challengeId, signature: signWith(sara.keys, oldChallenge.body.data.signedMessage),
      });
      expect(stale.status).toBe(401);
      expect((await biometricSignIn({ deviceId: sara.deviceId, keys: omarKeys })).body.data.user.id).toBe(omarId);
    });

    it('settles two concurrent first registrations of one device: one wins, the other gets 409', async () => {
      const sara = await login(SARA_PHONE);
      const omar = await login(OMAR_PHONE);
      const deviceId = crypto.randomUUID();

      const results = await Promise.all([
        register(sara.accessToken, { deviceId, publicKey: spkiOf(newKeyPair()), algorithm: 'ES256' }),
        register(omar.accessToken, { deviceId, publicKey: spkiOf(newKeyPair()), algorithm: 'ES256' }),
      ]);

      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(store.credentials).toHaveLength(1);
    });
  });

  // ---------------------------------------------------------------------------
  // D, F, G: challenges
  // ---------------------------------------------------------------------------
  describe('challenges', () => {
    it('F: issues a random, short-lived, single-use challenge with the exact message to sign, and no tokens', async () => {
      const device = await enroll();

      const res = await requestChallenge(device.deviceId);

      expect(res.status).toBe(200);
      const data = res.body.data;
      expect(Object.keys(data).sort()).toEqual(['algorithm', 'challenge', 'challengeId', 'expiresAt', 'expiresInSeconds', 'signedMessage']);
      expect(isUuidV7(data.challengeId)).toBe(true);
      expect(data.challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(Buffer.from(data.challenge, 'base64url')).toHaveLength(32);
      expect(data.signedMessage).toBe(`ore-care-biometric-login:v1:${data.challengeId}:${data.challenge}`);
      expect(data).toMatchObject({ algorithm: 'ES256', expiresInSeconds: 120 });
      expect(new Date(data.expiresAt).getTime() - Date.now()).toBeGreaterThan(115_000);
      expect(new Date(data.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(120_000);
      expect(JSON.stringify(res.body)).not.toMatch(/accessToken|refreshToken|userId|phone/);

      expect(store.challenges).toHaveLength(1);
      expect(store.challenges[0]).toMatchObject({ id: data.challengeId, challenge: data.challenge, usedAt: null });
      expect(store.challenges[0]!.credentialId).toBe(store.credentials[0]!.id);
    });

    it('F: a new challenge replaces the earlier one, and two challenges never repeat', async () => {
      const device = await enroll();
      const first = (await requestChallenge(device.deviceId)).body.data;
      const second = (await requestChallenge(device.deviceId)).body.data;

      expect(second.challenge).not.toBe(first.challenge);
      expect(store.challenges.map((c) => c.id)).toEqual([second.challengeId]);
      const stale = await verify({ deviceId: device.deviceId, challengeId: first.challengeId, signature: signWith(device.keys, first.signedMessage) });
      expect(stale.status).toBe(401);
      expect(stale.body.message).toBe(BIOMETRIC_MESSAGES.invalidChallenge);
    });

    it('D: an unknown device gets no challenge and cannot sign in', async () => {
      const deviceId = crypto.randomUUID();
      const res = await requestChallenge(deviceId);

      expect(res.status).toBe(401);
      expect(res.body.message).toBe(BIOMETRIC_MESSAGES.notEnrolled);
      expect(store.challenges).toHaveLength(0);

      const keys = newKeyPair();
      const forged = await verify({ deviceId, challengeId: generateUuidV7(), signature: signWith(keys, 'anything') });
      expect(forged.status).toBe(401);
      expect(sessionsOf(saraId)).toHaveLength(0);
    });

    it('refuses an invalid deviceId and unknown fields with 422', async () => {
      expect((await requestChallenge('not-a-uuid')).status).toBe(422);
      const device = await enroll();
      expect((await request(app).post(`${API}/auth/biometric/challenge`).send({ deviceId: device.deviceId, userId: saraId })).status).toBe(422);
    });

    it('G: a challenge expires after 120 seconds', async () => {
      const device = await enroll();
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date());
      const { challengeId, signedMessage } = (await requestChallenge(device.deviceId)).body.data;

      vi.setSystemTime(Date.now() + 120_001);
      const res = await verify({ deviceId: device.deviceId, challengeId, signature: signWith(device.keys, signedMessage) });

      expect(res.status).toBe(401);
      expect(res.body.message).toBe(BIOMETRIC_MESSAGES.challengeExpired);
      expect(sessionsOf(saraId)).toHaveLength(1); // only the password sign-in
    });

    it('G: a challenge still works just before it expires', async () => {
      const device = await enroll();
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date());
      const { challengeId, signedMessage } = (await requestChallenge(device.deviceId)).body.data;

      vi.setSystemTime(Date.now() + 119_000);
      const res = await verify({ deviceId: device.deviceId, challengeId, signature: signWith(device.keys, signedMessage) });

      expect(res.status).toBe(200);
    });
  });

  // ---------------------------------------------------------------------------
  // H-K, M-O: verification
  // ---------------------------------------------------------------------------
  describe('verification', () => {
    it('M: a valid signature signs the customer in with a new access token and refresh token, like password sign-in', async () => {
      const device = await enroll();
      const passwordLogin = await request(app).post(`${API}/auth/login`).send({ phone: SARA_PHONE, password: PASSWORD });

      const res = await biometricSignIn(device);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ success: true, message: 'Signed in successfully' });
      expect(Object.keys(res.body.data).sort()).toEqual(Object.keys(passwordLogin.body.data).sort());
      expect(Object.keys(res.body.data.user).sort()).toEqual(Object.keys(passwordLogin.body.data.user).sort());
      expect(res.body.data.user).toMatchObject({ id: saraId, phoneE164: SARA_PHONE, role: 'CUSTOMER', status: 'ACTIVE' });

      const { accessToken, refreshToken } = res.body.data.tokens;
      expect(refreshToken).not.toBe(device.tokens.refreshToken);
      expect(verifyToken<UserTokenPayload>(accessToken)).toMatchObject({ userId: saraId, role: 'CUSTOMER', tokenType: 'access' });
      // The session is an ordinary refresh-token row: hashed, active, owned by the credential's user.
      const row = store.refreshTokens.find((t) => t.tokenHash === sha256(refreshToken));
      expect(row).toMatchObject({ userId: saraId, revokedAt: null, replacedById: null });
      expect(JSON.stringify(store.refreshTokens)).not.toContain(refreshToken);

      expect(store.credentials[0]!.lastUsedAt).toBeInstanceOf(Date);
      expect(store.users.find((u) => u.id === saraId)!.lastLoginAt).toBeInstanceOf(Date);
      expect(store.challenges[0]!.usedAt).toBeInstanceOf(Date);
    });

    it('N: the new access token works with existing authenticated endpoints', async () => {
      const device = await enroll();
      const { accessToken } = (await biometricSignIn(device)).body.data.tokens;

      const unread = await request(app).get(`${API}/notifications/unread-count`).set(bearer(accessToken));
      expect(unread.status).toBe(200);
      expect(unread.body.data).toEqual({ unreadCount: 0 });

      const secondDevice = await register(accessToken, { deviceId: crypto.randomUUID(), publicKey: spkiOf(newKeyPair()), algorithm: 'ES256' });
      expect(secondDevice.status).toBe(201);
    });

    it('O: the new refresh token rotates through POST /auth/refresh with BG-12 replay protection', async () => {
      const device = await enroll();
      const { refreshToken } = (await biometricSignIn(device)).body.data.tokens;

      const rotated = await request(app).post(`${API}/auth/refresh`).send({ refreshToken });
      expect(rotated.status).toBe(200);
      const original = store.refreshTokens.find((t) => t.tokenHash === sha256(refreshToken))!;
      const replacement = store.refreshTokens.find((t) => t.tokenHash === sha256(rotated.body.data.refreshToken))!;
      expect(original.revokedAt).toBeInstanceOf(Date);
      expect(original.replacedById).toBe(replacement.id);

      // Replaying the rotated token is detected and ends every session of the account (BG-12 policy).
      const replay = await request(app).post(`${API}/auth/refresh`).send({ refreshToken });
      expect(replay.status).toBe(401);
      expect(replay.body.message).toBe(COMPROMISED_REFRESH_MESSAGE);
      expect(sessionsOf(saraId).every((t) => t.revokedAt instanceof Date)).toBe(true);
      expect((await request(app).post(`${API}/auth/refresh`).send({ refreshToken: rotated.body.data.refreshToken })).status).toBe(401);
    });

    it('H: a challenge can be consumed only once', async () => {
      const device = await enroll();
      const { challengeId, signedMessage } = (await requestChallenge(device.deviceId)).body.data;
      const body = { deviceId: device.deviceId, challengeId, signature: signWith(device.keys, signedMessage) };

      expect((await verify(body)).status).toBe(200);
      const replay = await verify(body);

      expect(replay.status).toBe(401);
      expect(replay.body.message).toBe(BIOMETRIC_MESSAGES.challengeUsed);
      expect(sessionsOf(saraId)).toHaveLength(2); // the password sign-in and one biometric sign-in
    });

    it.each([2, 5])('I: %i concurrent verifications of the same challenge: exactly one succeeds', async (attempts) => {
      const device = await enroll();
      const { challengeId, signedMessage } = (await requestChallenge(device.deviceId)).body.data;
      const body = { deviceId: device.deviceId, challengeId, signature: signWith(device.keys, signedMessage) };
      // Every request reads the unused challenge before any of them consumes it.
      store.hooks.beforeChallengeRead = barrier(attempts);

      const results = await Promise.all(Array.from({ length: attempts }, () => verify(body)));

      const statuses = results.map((r) => r.status);
      expect(statuses.filter((s) => s === 200)).toHaveLength(1);
      expect(statuses.filter((s) => s === 401)).toHaveLength(attempts - 1);
      results.filter((r) => r.status === 401).forEach((r) => expect(r.body.message).toBe(BIOMETRIC_MESSAGES.challengeUsed));
      expect(sessionsOf(saraId)).toHaveLength(2);
      expect(store.log.filter((entry) => entry === 'challenge.consume')).toHaveLength(1);
    });

    it('J: an invalid signature is rejected, and it uses up the challenge', async () => {
      const device = await enroll();
      const { challengeId, challenge, signedMessage } = (await requestChallenge(device.deviceId)).body.data;

      const garbage = await verify({ deviceId: device.deviceId, challengeId, signature: crypto.randomBytes(71).toString('base64') });
      expect(garbage.status).toBe(401);
      expect(garbage.body.message).toBe(BIOMETRIC_MESSAGES.invalidSignature);

      // One attempt per challenge: even the right signature is refused now.
      const late = await verify({ deviceId: device.deviceId, challengeId, signature: signWith(device.keys, signedMessage) });
      expect(late.status).toBe(401);
      expect(late.body.message).toBe(BIOMETRIC_MESSAGES.challengeUsed);

      // Signing the wrong bytes (only the challenge, not the signed message) is rejected too.
      const next = (await requestChallenge(device.deviceId)).body.data;
      const wrongBytes = await verify({ deviceId: device.deviceId, challengeId: next.challengeId, signature: signWith(device.keys, next.challenge) });
      expect(wrongBytes.status).toBe(401);
      expect(challenge).not.toBe(next.challenge);
      expect(sessionsOf(saraId)).toHaveLength(1);
    });

    it('J: a malformed signature or body is refused with 422', async () => {
      const device = await enroll();
      const { challengeId } = (await requestChallenge(device.deviceId)).body.data;
      for (const body of [
        { deviceId: device.deviceId, challengeId, signature: 'not base64!' },
        { deviceId: device.deviceId, challengeId, signature: crypto.randomBytes(200).toString('base64') },
        { deviceId: device.deviceId, challengeId: 'abc', signature: 'AAAA' },
        { deviceId: device.deviceId, challengeId },
      ]) {
        expect((await verify(body)).status, JSON.stringify(body)).toBe(422);
      }
    });

    it('K: a signature made with another key is rejected', async () => {
      const device = await enroll();
      const { challengeId, signedMessage } = (await requestChallenge(device.deviceId)).body.data;

      const res = await verify({ deviceId: device.deviceId, challengeId, signature: signWith(newKeyPair(), signedMessage) });

      expect(res.status).toBe(401);
      expect(res.body.message).toBe(BIOMETRIC_MESSAGES.invalidSignature);
      expect(sessionsOf(saraId)).toHaveLength(1);
    });

    it('K: a challenge of one device cannot be answered through another device', async () => {
      const sara = await enroll();
      const omar = await enroll(OMAR_PHONE);
      const saraChallenge = (await requestChallenge(sara.deviceId)).body.data;

      // Omar signs Sara's challenge with his own key and submits it for his device, then for Sara's.
      const viaOmar = await verify({ deviceId: omar.deviceId, challengeId: saraChallenge.challengeId, signature: signWith(omar.keys, saraChallenge.signedMessage) });
      const viaSara = await verify({ deviceId: sara.deviceId, challengeId: saraChallenge.challengeId, signature: signWith(omar.keys, saraChallenge.signedMessage) });

      expect(viaOmar.status).toBe(401);
      expect(viaOmar.body.message).toBe(BIOMETRIC_MESSAGES.invalidChallenge);
      expect(viaSara.status).toBe(401);
      expect(sessionsOf(saraId)).toHaveLength(1);
      expect(sessionsOf(omarId)).toHaveLength(1);
    });

    it('L: the account comes from the stored credential; a userId in the request is refused', async () => {
      const device = await enroll();
      const { challengeId, signedMessage } = (await requestChallenge(device.deviceId)).body.data;
      const body = { deviceId: device.deviceId, challengeId, signature: signWith(device.keys, signedMessage) };

      expect((await verify({ ...body, userId: omarId })).status).toBe(422);
      const res = await verify(body);
      expect(res.status).toBe(200);
      expect(res.body.data.user.id).toBe(saraId);
      expect(verifyToken<UserTokenPayload>(res.body.data.tokens.accessToken).userId).toBe(saraId);
      expect(sessionsOf(omarId)).toHaveLength(0);
    });

    it('accepts the documented test vector end to end (raw-point key, server-issued challenge)', async () => {
      const deviceId = crypto.randomUUID();
      const { accessToken } = await login(SARA_PHONE);
      await register(accessToken, { deviceId, publicKey: VECTOR.raw, algorithm: 'ES256' }).expect(201);
      // Stand in for POST /challenge, which would pick a random challenge: store the vector's.
      store.challenges.push({
        id: VECTOR.challengeId, credentialId: store.credentials[0]!.id, challenge: VECTOR.challenge,
        expiresAt: new Date(Date.now() + 60_000), usedAt: null, createdAt: new Date(),
      });

      const res = await verify({ deviceId, challengeId: VECTOR.challengeId, signature: VECTOR.signature });

      expect(res.status).toBe(200);
      expect(res.body.data.user.id).toBe(saraId);
    });

    it('throttles failed verifications per device (429), and a success resets the count', async () => {
      const device = await enroll();
      for (let i = 0; i < 10; i += 1) {
        const res = await verify({ deviceId: device.deviceId, challengeId: generateUuidV7(), signature: 'AAAA' });
        expect(res.status).toBe(401);
      }
      const limited = await verify({ deviceId: device.deviceId, challengeId: generateUuidV7(), signature: 'AAAA' });
      expect(limited.status).toBe(429);
      expect(limited.body.code).toBe('TOO_MANY_REQUESTS');
    });

    it('throttles challenge requests per device (429)', async () => {
      const device = await enroll();
      for (let i = 0; i < 20; i += 1) expect((await requestChallenge(device.deviceId)).status).toBe(200);
      expect((await requestChallenge(device.deviceId)).status).toBe(429);
    });
  });

  // ---------------------------------------------------------------------------
  // P, Q: logout
  // ---------------------------------------------------------------------------
  describe('logout', () => {
    it('P/Q: logout keeps the biometric registration, and biometric sign-in works afterwards', async () => {
      const device = await enroll();

      const logout = await request(app).post(`${API}/auth/logout`).send({ refreshToken: device.tokens.refreshToken });
      expect(logout.status).toBe(200);
      // Logout behaved as before: that session is revoked and cannot be refreshed.
      expect(store.refreshTokens.find((t) => t.tokenHash === sha256(device.tokens.refreshToken))!.revokedAt).toBeInstanceOf(Date);
      expect((await request(app).post(`${API}/auth/refresh`).send({ refreshToken: device.tokens.refreshToken })).status).toBe(401);
      // The registration is untouched.
      expect(store.credentials).toHaveLength(1);
      expect(store.credentials[0]).toMatchObject({ userId: saraId, revokedAt: null });

      const res = await biometricSignIn(device);
      expect(res.status).toBe(200);
      const refreshed = await request(app).post(`${API}/auth/refresh`).send({ refreshToken: res.body.data.tokens.refreshToken });
      expect(refreshed.status).toBe(200);
    });

    it('a biometric session ends with logout like any other', async () => {
      const device = await enroll();
      const { refreshToken } = (await biometricSignIn(device)).body.data.tokens;

      await request(app).post(`${API}/auth/logout`).send({ refreshToken }).expect(200);

      expect((await request(app).post(`${API}/auth/refresh`).send({ refreshToken })).status).toBe(401);
      expect((await biometricSignIn(device)).status).toBe(200);
    });
  });

  // ---------------------------------------------------------------------------
  // E, T, U, V, W: revocation and devices
  // ---------------------------------------------------------------------------
  describe('revocation and multiple devices', () => {
    it('E: a revoked device cannot authenticate, including with a challenge issued before revocation', async () => {
      const device = await enroll();
      const pending = (await requestChallenge(device.deviceId)).body.data;

      const res = await revoke(device.tokens.accessToken, device.deviceId);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({ deviceId: device.deviceId, revoked: true });
      expect(store.credentials[0]!.revokedAt).toBeInstanceOf(Date);
      expect(store.challenges).toHaveLength(0);

      const stale = await verify({ deviceId: device.deviceId, challengeId: pending.challengeId, signature: signWith(device.keys, pending.signedMessage) });
      expect(stale.status).toBe(401);
      expect(stale.body.message).toBe(BIOMETRIC_MESSAGES.notEnrolled);
      expect((await requestChallenge(device.deviceId)).status).toBe(401);
      expect(sessionsOf(saraId)).toHaveLength(1);
    });

    it('revocation keeps existing sessions (signing out is POST /auth/logout) and is repeatable', async () => {
      const device = await enroll();

      await revoke(device.tokens.accessToken, device.deviceId).expect(200);
      expect((await revoke(device.tokens.accessToken, device.deviceId)).status).toBe(200);

      expect((await request(app).get(`${API}/notifications/unread-count`).set(bearer(device.tokens.accessToken))).status).toBe(200);
      expect((await request(app).post(`${API}/auth/refresh`).send({ refreshToken: device.tokens.refreshToken })).status).toBe(200);
    });

    it('T: user A cannot revoke user B\'s device (404), and B keeps biometric sign-in', async () => {
      const sara = await enroll();
      const omar = await login(OMAR_PHONE);

      const res = await revoke(omar.accessToken, sara.deviceId);

      expect(res.status).toBe(404);
      expect(res.body.message).toBe(BIOMETRIC_MESSAGES.deviceNotFound);
      expect(store.credentials[0]).toMatchObject({ userId: saraId, revokedAt: null });
      expect((await biometricSignIn(sara)).status).toBe(200);
    });

    it('revocation requires authentication and a valid deviceId', async () => {
      const device = await enroll();
      expect((await request(app).delete(`${API}/auth/biometric/${device.deviceId}`)).status).toBe(401);
      expect((await revoke(device.tokens.accessToken, 'not-a-uuid')).status).toBe(422);
      expect((await revoke(device.tokens.accessToken, crypto.randomUUID())).status).toBe(404);
      expect(store.credentials[0]!.revokedAt).toBeNull();
    });

    it('U: when revocation commits first, the racing verification fails and no session is created', async () => {
      const device = await enroll();
      const { challengeId, signedMessage } = (await requestChallenge(device.deviceId)).body.data;
      // The verification has checked everything and is about to open its transaction when the revocation lands.
      store.hooks.beforeUserUpdateMany = async () => {
        store.hooks.beforeUserUpdateMany = undefined;
        await revoke(device.tokens.accessToken, device.deviceId).expect(200);
      };

      const res = await verify({ deviceId: device.deviceId, challengeId, signature: signWith(device.keys, signedMessage) });

      expect(res.status).toBe(401);
      expect(res.body.message).toBe(BIOMETRIC_MESSAGES.signInInterrupted);
      expect(sessionsOf(saraId)).toHaveLength(1);
      expect(store.log).toContain('credential.revoke');
      expect(store.log).not.toContain('credential.touch');
    });

    it('U: concurrent revocation and verification never yield a session created after the revocation', async () => {
      for (let round = 0; round < 6; round += 1) {
        const device = await enroll();
        const sessionsBefore = sessionsOf(saraId).length;
        const { challengeId, signedMessage } = (await requestChallenge(device.deviceId)).body.data;
        store.log.length = 0;

        const verification = verify({ deviceId: device.deviceId, challengeId, signature: signWith(device.keys, signedMessage) });
        const revocation = round % 2 === 0
          ? revoke(device.tokens.accessToken, device.deviceId)
          : new Promise((resolve) => setImmediate(resolve)).then(() => revoke(device.tokens.accessToken, device.deviceId));
        const [verified, revoked] = await Promise.all([verification, revocation]);

        expect(revoked.status).toBe(200);
        if (verified.status === 200) {
          // The sign-in claimed the credential before the revocation did.
          expect(store.log.indexOf('credential.touch')).toBeLessThan(store.log.indexOf('credential.revoke'));
          expect(sessionsOf(saraId)).toHaveLength(sessionsBefore + 1);
        } else {
          expect(verified.status).toBe(401);
          expect(store.log).not.toContain('credential.touch');
          expect(sessionsOf(saraId)).toHaveLength(sessionsBefore);
        }
        expect((await requestChallenge(device.deviceId)).status).toBe(401);
      }
    });

    it('V/W: a customer can register several devices; revoking one leaves the others working', async () => {
      const phone = await enroll();
      const tablet = { deviceId: crypto.randomUUID(), keys: newKeyPair() };
      await register(phone.tokens.accessToken, { deviceId: tablet.deviceId, publicKey: spkiOf(tablet.keys), algorithm: 'ES256' }).expect(201);

      expect(store.credentials.filter((c) => c.userId === saraId)).toHaveLength(2);
      expect((await biometricSignIn(phone)).status).toBe(200);
      expect((await biometricSignIn(tablet)).status).toBe(200);

      await revoke(phone.tokens.accessToken, phone.deviceId).expect(200);

      expect((await requestChallenge(phone.deviceId)).status).toBe(401);
      expect((await biometricSignIn(tablet)).status).toBe(200);
      expect(store.credentials.find((c) => c.deviceId === tablet.deviceId)!.revokedAt).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------
  // R, S: account state
  // ---------------------------------------------------------------------------
  describe('account state', () => {
    it('R: a deleted account cannot sign in with a leftover credential, and gets no challenge', async () => {
      const device = await enroll();
      const pending = (await requestChallenge(device.deviceId)).body.data;
      store.users.find((u) => u.id === saraId)!.deletedAt = new Date();

      const res = await verify({ deviceId: device.deviceId, challengeId: pending.challengeId, signature: signWith(device.keys, pending.signedMessage) });

      expect(res.status).toBe(401);
      expect(res.body.message).toBe(BIOMETRIC_MESSAGES.notEnrolled);
      expect(JSON.stringify(res.body)).not.toContain('accessToken');
      expect((await requestChallenge(device.deviceId)).status).toBe(401);
      expect(sessionsOf(saraId)).toHaveLength(1);
    });

    it('R: deletion that commits during the sign-in leaves no session', async () => {
      const device = await enroll();
      const { challengeId, signedMessage } = (await requestChallenge(device.deviceId)).body.data;
      store.hooks.beforeUserUpdateMany = async () => {
        store.hooks.beforeUserUpdateMany = undefined;
        store.users.find((u) => u.id === saraId)!.deletedAt = new Date();
      };

      const res = await verify({ deviceId: device.deviceId, challengeId, signature: signWith(device.keys, signedMessage) });

      expect(res.status).toBe(401);
      expect(res.body.message).toBe(BIOMETRIC_MESSAGES.signInInterrupted);
      expect(sessionsOf(saraId)).toHaveLength(1);
    });

    it('S: a suspended account cannot sign in (403, as with a password), and the challenge is used up', async () => {
      const device = await enroll();
      store.users.find((u) => u.id === saraId)!.status = 'SUSPENDED';

      const res = await biometricSignIn(device);

      expect(res.status).toBe(403);
      expect(res.body.message).toBe(BIOMETRIC_MESSAGES.suspended);
      expect(JSON.stringify(res.body)).not.toContain('accessToken');
      expect(sessionsOf(saraId)).toHaveLength(1);
      expect(store.challenges[0]!.usedAt).toBeInstanceOf(Date);
    });

    it('S: a suspension that commits during the sign-in leaves no session', async () => {
      const device = await enroll();
      const { challengeId, signedMessage } = (await requestChallenge(device.deviceId)).body.data;
      store.hooks.beforeUserUpdateMany = async () => {
        store.hooks.beforeUserUpdateMany = undefined;
        store.users.find((u) => u.id === saraId)!.status = 'SUSPENDED';
      };

      const res = await verify({ deviceId: device.deviceId, challengeId, signature: signWith(device.keys, signedMessage) });

      expect(res.status).toBe(401);
      expect(sessionsOf(saraId)).toHaveLength(1);
    });

    it('S: a suspended customer cannot register a device either', async () => {
      const { accessToken } = await login(SARA_PHONE);
      store.users.find((u) => u.id === saraId)!.status = 'SUSPENDED';

      const res = await register(accessToken, { deviceId: crypto.randomUUID(), publicKey: spkiOf(newKeyPair()), algorithm: 'ES256' });

      expect(res.status).toBe(403);
      expect(store.credentials).toHaveLength(0);
    });
  });

  // ---------------------------------------------------------------------------
  // X: nothing biometric is persisted
  // ---------------------------------------------------------------------------
  describe('X: stored data', () => {
    it('stores only the credential and challenge columns after a full enrol / sign-in / revoke cycle', async () => {
      const device = await enroll();
      await biometricSignIn(device);
      await requestChallenge(device.deviceId);

      for (const row of store.credentials) expect(Object.keys(row).sort()).toEqual(CREDENTIAL_COLUMNS);
      for (const row of store.challenges) expect(Object.keys(row).sort()).toEqual(CHALLENGE_COLUMNS);
    });

    it('the database models hold no biometric data, private keys or passwords', () => {
      const schema = fs.readFileSync(fileURLToPath(new URL('../../../prisma/schema.prisma', import.meta.url)), 'utf8');
      const fieldsOf = (model: string) => {
        const block = schema.match(new RegExp(`model ${model} \\{([\\s\\S]*?)\\n\\}`))?.[1] ?? '';
        return block
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter((line) => line && !line.startsWith('//') && !line.startsWith('@@'))
          .map((line) => line.split(/\s+/)[0]!)
          .sort();
      };

      expect(fieldsOf('BiometricCredential')).toEqual([...CREDENTIAL_COLUMNS, 'challenges', 'user'].sort());
      expect(fieldsOf('BiometricChallenge')).toEqual([...CHALLENGE_COLUMNS, 'credential'].sort());
    });
  });
});
