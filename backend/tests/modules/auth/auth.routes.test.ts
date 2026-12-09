import crypto from 'node:crypto';

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { comparePasswordSync, hashPasswordSync } from '@/common/utils/password.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { normalizePhone } from '@/modules/auth/auth.validation.js';

interface UserRow {
  id: string;
  phoneE164: string;
  email?: string | null;
  [field: string]: unknown;
}

interface OtpRow {
  id: string;
  phoneE164: string;
  attempts: number;
  consumedAt: Date | null;
  expiresAt?: Date;
  [field: string]: unknown;
}

interface RefreshTokenRow {
  id: string;
  tokenHash: string;
  userId: string;
  revokedAt: Date | null;
  [field: string]: unknown;
}

interface AuditLogRow {
  action: string;
  admin?: { connect?: { id: string } };
  [field: string]: unknown;
}

function createInMemoryPrisma() {
  const users: UserRow[] = [];
  const otps: OtpRow[] = [];
  const refreshTokens: RefreshTokenRow[] = [];
  const auditLogs: AuditLogRow[] = [];

  const mockPrisma = {
    $queryRaw: vi.fn().mockResolvedValue([{ 1: 1 }]),
    user: {
      findUnique: vi.fn(async ({ where }) => {
        if (where.id) return users.find((u) => u.id === where.id) ?? null;
        if (where.phoneE164) return users.find((u) => u.phoneE164 === where.phoneE164) ?? null;
        if (where.email) return users.find((u) => u.email === where.email) ?? null;
        return null;
      }),
      create: vi.fn(async ({ data }) => {
        if (users.some((u) => u.phoneE164 === data.phoneE164)) {
          throw Object.assign(new Error('Unique constraint failed on uq_users_phone_e164'), { code: 'P2002' });
        }
        const user = {
          ...data,
          profile: data.profile?.create ? { ...data.profile.create, userId: data.id } : null,
        };
        users.push(user);
        return user;
      }),
      update: vi.fn(async ({ where, data }) => {
        const user = users.find((u) => u.id === where.id);
        if (!user) throw new Error('User not found');
        Object.assign(user, data);
        return user;
      }),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    otpVerification: {
      create: vi.fn(async ({ data }) => {
        const record = { ...data, attempts: 0, consumedAt: null };
        otps.push(record);
        return record;
      }),
      // Returns a snapshot, like a real query, so later writes don't change what the caller read.
      findFirst: vi.fn(async ({ where }) => {
        const record = otps
          .filter((o) => {
            if (o.phoneE164 !== where.phoneE164) return false;
            if (where.purpose !== undefined && o.purpose !== where.purpose) return false;
            if (where.consumedAt === null && o.consumedAt !== null) return false;
            return true;
          })
          .pop();
        return record ? { ...record } : null;
      }),
      update: vi.fn(async ({ where, data }) => {
        const record = otps.find((o) => o.id === where.id);
        if (!record) throw new Error('OTP not found');
        if (data.attempts?.increment) {
          record.attempts += data.attempts.increment;
        }
        if (data.consumedAt !== undefined) {
          record.consumedAt = data.consumedAt;
        }
        if (data.expiresAt !== undefined) {
          record.expiresAt = data.expiresAt;
        }
        return record;
      }),
      // Mirrors a single conditional UPDATE: the filter and the write happen without yielding.
      updateMany: vi.fn(async ({ where, data }) => {
        const matched = otps.filter(
          (o) =>
            (where.id === undefined || o.id === where.id) &&
            (where.phoneE164 === undefined || o.phoneE164 === where.phoneE164) &&
            (where.consumedAt !== null || o.consumedAt === null) &&
            (where.attempts?.lt === undefined || o.attempts < where.attempts.lt),
        );
        matched.forEach((o) => {
          if (data.attempts?.increment) o.attempts += data.attempts.increment;
          if (data.consumedAt !== undefined) o.consumedAt = data.consumedAt;
          if (data.registrationData !== undefined) o.registrationData = null;
        });
        return { count: matched.length };
      }),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    // Batch form (array) and interactive form (callback receiving the transaction client).
    $transaction: vi.fn(async (work: Promise<unknown>[] | ((tx: unknown) => Promise<unknown>)) =>
      Array.isArray(work) ? Promise.all(work) : work(mockPrisma)),
    refreshToken: {
      create: vi.fn(async ({ data }) => {
        const record = {
          ...data,
          userId: data.user?.connect?.id,
          revokedAt: null,
          replacedById: null,
        };
        refreshTokens.push(record);
        return record;
      }),
      findUnique: vi.fn(async ({ where }) => {
        const record = refreshTokens.find((t) => t.tokenHash === where.tokenHash);
        if (!record) return null;
        const user = users.find((u) => u.id === record.userId);
        return { ...record, user };
      }),
      update: vi.fn(async ({ where, data }) => {
        const record = refreshTokens.find((t) => t.id === where.id);
        if (!record) throw new Error('Token not found');
        Object.assign(record, data);
        return record;
      }),
      // Mirrors a single conditional UPDATE: every `where` field is matched and written without yielding,
      // so concurrent callers claiming the same row see each other's write (like the InnoDB row lock).
      updateMany: vi.fn(async ({ where, data }) => {
        const matched = refreshTokens.filter((t) =>
          Object.entries(where as Record<string, unknown>).every(([key, value]) =>
            value === null ? t[key] === null || t[key] === undefined : t[key] === value,
          ),
        );
        matched.forEach((t) => Object.assign(t, data));
        return { count: matched.length };
      }),
    },
    adminAuditLog: {
      create: vi.fn(async ({ data }) => {
        auditLogs.push(data);
        return data;
      }),
      findFirst: vi.fn(async ({ where }) => {
        return (
          auditLogs.find((a) => {
            const matchesActor = where.adminId ? a.admin?.connect?.id === where.adminId : true;
            const matchesAction = where.action ? a.action === where.action : true;
            return matchesActor && matchesAction;
          }) ?? null
        );
      }),
    },
    _raw: { users, otps, refreshTokens, auditLogs },
  };

  return mockPrisma;
}

describe('Authentication Module (API Routes)', () => {
  let mockDb: ReturnType<typeof createInMemoryPrisma>;
  let app: ReturnType<typeof createApp>;

  const testCustomerInput = '01011112222';
  const testCustomerPhone = '+201011112222';
  const testPassword = 'Glow2026';

  const testAdminEmail = 'admin@orecare.com';
  const testAdminPassword = 'AdminSecret@2026!';
  let adminId: string;

  const signUpBody = (phone: string, overrides: Record<string, unknown> = {}) => ({
    fullName: 'Sara Ahmed',
    phone,
    password: testPassword,
    acceptTerms: true,
    ...overrides,
  });

  function addCustomer(overrides: Partial<UserRow> = {}): UserRow {
    const user: UserRow = {
      id: generateUuidV7(),
      fullName: 'Existing Customer',
      phoneCountryCode: '+20',
      phoneNumber: '1011112222',
      phoneE164: testCustomerPhone,
      email: null,
      passwordHash: hashPasswordSync(testPassword),
      role: 'CUSTOMER',
      status: 'ACTIVE',
      phoneVerifiedAt: new Date(),
      profile: null,
      ...overrides,
    };
    mockDb._raw.users.push(user);
    return user;
  }

  beforeEach(() => {
    mockDb = createInMemoryPrisma();
    app = createApp({ config: env, appInfo, prisma: mockDb as unknown as PrismaClient });

    adminId = generateUuidV7();
    const adminPasswordHash = hashPasswordSync(testAdminPassword);

    mockDb._raw.users.push({
      id: adminId,
      fullName: 'System Administrator',
      phoneCountryCode: '+20',
      phoneNumber: '1000000000',
      phoneE164: '+201000000000',
      email: testAdminEmail,
      passwordHash: adminPasswordHash,
      role: 'ADMIN',
      status: 'ACTIVE',
      profile: null,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  // ===========================================================================
  // 0. PHONE NUMBERS
  // ===========================================================================
  describe('normalizePhone (Egypt + GCC mobiles)', () => {
    it.each([
      ['01012345678', '+201012345678', '+20', '1012345678'],
      ['+20 101 234 5678', '+201012345678', '+20', '1012345678'],
      ['00201512345678', '+201512345678', '+20', '1512345678'],
      ['+2001012345678', '+201012345678', '+20', '1012345678'],
      ['+966 50 123 4567', '+966501234567', '+966', '501234567'],
      ['009660501234567', '+966501234567', '+966', '501234567'],
      ['+971-50-123-4567', '+971501234567', '+971', '501234567'],
      ['+96550012345', '+96550012345', '+965', '50012345'],
      ['+97433123456', '+97433123456', '+974', '33123456'],
      ['+97336123456', '+97336123456', '+973', '36123456'],
      ['+96891234567', '+96891234567', '+968', '91234567'],
    ])('normalizes %s', (input, phoneE164, countryCode, nationalNumber) => {
      expect(normalizePhone(input)).toEqual({ phoneE164, countryCode, nationalNumber });
    });

    it.each(['+14155552671', '+966401234567', '+2010123', '+20101234567890', '01312345678', 'not-a-phone'])(
      'rejects %s',
      (input) => {
        expect(() => normalizePhone(input)).toThrow(/Egypt or the Gulf/);
      },
    );
  });

  // ===========================================================================
  // 1. CUSTOMER SIGN-UP (name + phone + password, then WhatsApp code)
  // ===========================================================================
  describe('Customer sign-up', () => {
    it('sends a code and parks the name and password hash without creating the account', async () => {
      const res = await request(app).post('/api/auth/register/request-otp').send(signUpBody(testCustomerInput));

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        phoneE164: testCustomerPhone,
        channel: 'WHATSAPP',
        expiresInSeconds: 300,
        mockOtp: env.MOCK_OTP_CODE,
      });
      expect(mockDb._raw.users.some((u) => u.phoneE164 === testCustomerPhone)).toBe(false);

      const [otp] = mockDb._raw.otps;
      expect(otp).toMatchObject({ purpose: 'REGISTRATION', channel: 'WHATSAPP' });
      const pending = otp!.registrationData as Record<string, string>;
      expect(pending).toMatchObject({ fullName: 'Sara Ahmed', countryCode: '+20', nationalNumber: '1011112222' });
      expect(pending.passwordHash).not.toContain(testPassword);
      expect(comparePasswordSync(testPassword, pending.passwordHash!)).toBe(true);
      expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    });

    it('rejects a phone number that is already registered with 409', async () => {
      addCustomer();

      const res = await request(app).post('/api/auth/register/request-otp').send(signUpBody('+201011112222'));

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('CONFLICT');
      expect(res.body.message).toBe('This phone number is already registered. Please sign in instead.');
      expect(mockDb._raw.otps).toHaveLength(0);
    });

    it('treats the same number in another format as the same account', async () => {
      addCustomer();

      const res = await request(app).post('/api/auth/register/request-otp').send(signUpBody('00201011112222'));

      expect(res.status).toBe(409);
    });

    it('rejects numbers outside Egypt and the Gulf with 400', async () => {
      const res = await request(app).post('/api/auth/register/request-otp').send(signUpBody('+14155552671'));

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('BAD_REQUEST');
      expect(res.body.message).toContain('Egypt or the Gulf');
    });

    it.each([
      ['a short password', { password: 'Ab1' }],
      ['a password without a number', { password: 'OnlyLetters' }],
      ['a password without a letter', { password: '12345678' }],
      ['a missing name', { fullName: ' ' }],
      ['unaccepted terms', { acceptTerms: false }],
    ])('rejects %s with 422', async (_label, overrides) => {
      const res = await request(app)
        .post('/api/auth/register/request-otp')
        .send(signUpBody(testCustomerInput, overrides));

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(mockDb._raw.otps).toHaveLength(0);
    });

    it('creates the customer from the parked details once the code is verified', async () => {
      await request(app).post('/api/auth/register/request-otp').send(signUpBody('+966 50 123 4567'));

      const res = await request(app)
        .post('/api/auth/register/verify')
        .send({ phone: '+966501234567', otpCode: env.MOCK_OTP_CODE });

      expect(res.status).toBe(201);
      expect(res.body.data.isNewUser).toBe(true);
      expect(res.body.data.user).toMatchObject({ fullName: 'Sara Ahmed', phoneE164: '+966501234567', role: 'CUSTOMER' });
      expect(res.body.data.tokens.accessToken).toBeDefined();
      expect(res.body.data.tokens.refreshToken).toBeDefined();
      expect(JSON.stringify(res.body)).not.toContain('passwordHash');

      const user = mockDb._raw.users.find((u) => u.phoneE164 === '+966501234567')!;
      expect(user).toMatchObject({ phoneCountryCode: '+966', phoneNumber: '501234567', status: 'ACTIVE' });
      expect(user.phoneVerifiedAt).toBeInstanceOf(Date);
      expect(user.termsAcceptedAt).toBeInstanceOf(Date);
      expect(comparePasswordSync(testPassword, user.passwordHash as string)).toBe(true);

      const login = await request(app).post('/api/auth/login').send({ phone: '+966501234567', password: testPassword });
      expect(login.status).toBe(200);
    });

    it('rejects an incorrect code and counts the attempt', async () => {
      await request(app).post('/api/auth/register/request-otp').send(signUpBody(testCustomerInput));

      const res = await request(app)
        .post('/api/auth/register/verify')
        .send({ phone: testCustomerInput, otpCode: '999999' });

      expect(res.status).toBe(400);
      expect(res.body.message).toBe('Invalid verification code.');
      expect(mockDb._raw.otps[0]?.attempts).toBe(1);
      expect(mockDb._raw.users.some((u) => u.phoneE164 === testCustomerPhone)).toBe(false);
    });

    it('rejects an expired code', async () => {
      await request(app).post('/api/auth/register/request-otp').send(signUpBody(testCustomerInput));
      mockDb._raw.otps[0]!.expiresAt = new Date(Date.now() - 1000);

      const res = await request(app)
        .post('/api/auth/register/verify')
        .send({ phone: testCustomerInput, otpCode: env.MOCK_OTP_CODE });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('expired');
    });

    it('returns 409 when the number was registered between sending and verifying the code', async () => {
      await request(app).post('/api/auth/register/request-otp').send(signUpBody(testCustomerInput));
      addCustomer();

      const res = await request(app)
        .post('/api/auth/register/verify')
        .send({ phone: testCustomerInput, otpCode: env.MOCK_OTP_CODE });

      expect(res.status).toBe(409);
      expect(mockDb._raw.users.filter((u) => u.phoneE164 === testCustomerPhone)).toHaveLength(1);
    });

    it('turns a unique-constraint race on create into 409', async () => {
      await request(app).post('/api/auth/register/request-otp').send(signUpBody(testCustomerInput));
      mockDb.user.create.mockRejectedValueOnce(Object.assign(new Error('duplicate'), { code: 'P2002' }));

      const res = await request(app)
        .post('/api/auth/register/verify')
        .send({ phone: testCustomerInput, otpCode: env.MOCK_OTP_CODE });

      expect(res.status).toBe(409);
      expect(res.body.message).toContain('already registered');
    });

    it('drops the parked password hash once the code is used or replaced', async () => {
      await request(app).post('/api/auth/register/request-otp').send(signUpBody(testCustomerInput));
      await request(app).post('/api/auth/register/request-otp').send(signUpBody(testCustomerInput));
      await request(app).post('/api/auth/register/verify').send({ phone: testCustomerInput, otpCode: env.MOCK_OTP_CODE });

      expect(mockDb._raw.otps).toHaveLength(2);
      expect(mockDb._raw.otps.every((o) => o.consumedAt !== null && o.registrationData === null)).toBe(true);
    });

    it('resends the sign-up code with the parked details, without the password', async () => {
      await request(app).post('/api/auth/register/request-otp').send(signUpBody(testCustomerInput));
      const firstHash = (mockDb._raw.otps[0]!.registrationData as Record<string, string>).passwordHash;

      const resent = await request(app).post('/api/auth/register/resend-otp').send({ phone: testCustomerInput });

      expect(resent.status).toBe(200);
      expect(resent.body.data).toMatchObject({ phoneE164: testCustomerPhone, mockOtp: env.MOCK_OTP_CODE });
      expect(mockDb._raw.otps).toHaveLength(2);
      expect(mockDb._raw.otps[0]?.registrationData).toBeNull();
      expect((mockDb._raw.otps[1]!.registrationData as Record<string, string>).passwordHash).toBe(firstHash);

      const verified = await request(app)
        .post('/api/auth/register/verify')
        .send({ phone: testCustomerInput, otpCode: env.MOCK_OTP_CODE });
      expect(verified.status).toBe(201);
      expect(verified.body.data.user.fullName).toBe('Sara Ahmed');
    });

    it('resends after the code expired or ran out of attempts', async () => {
      await request(app).post('/api/auth/register/request-otp').send(signUpBody(testCustomerInput));
      mockDb._raw.otps[0]!.expiresAt = new Date(Date.now() - 1000);
      mockDb._raw.otps[0]!.attempts = 5;

      expect((await request(app).post('/api/auth/register/resend-otp').send({ phone: testCustomerInput })).status).toBe(200);
    });

    it('refuses to resend without a recent pending sign-up', async () => {
      const none = await request(app).post('/api/auth/register/resend-otp').send({ phone: testCustomerInput });
      expect(none.status).toBe(400);
      expect(none.body.message).toContain('sign-up session has ended');

      await request(app).post('/api/auth/register/request-otp').send(signUpBody(testCustomerInput));
      const pending = mockDb._raw.otps[0]!.registrationData as Record<string, string>;
      pending.termsAcceptedAt = new Date(Date.now() - 31 * 60 * 1000).toISOString();
      expect((await request(app).post('/api/auth/register/resend-otp').send({ phone: testCustomerInput })).status).toBe(400);

      await request(app).post('/api/auth/register/request-otp').send(signUpBody(testCustomerInput));
      await request(app).post('/api/auth/register/verify').send({ phone: testCustomerInput, otpCode: env.MOCK_OTP_CODE });
      expect((await request(app).post('/api/auth/register/resend-otp').send({ phone: testCustomerInput })).status).toBe(409);
    });

    it('does not accept a password reset code as a sign-up code', async () => {
      const customer = addCustomer();
      await request(app).post('/api/auth/password/forgot').send({ phone: testCustomerInput });
      mockDb._raw.users.splice(mockDb._raw.users.indexOf(customer), 1);

      const res = await request(app)
        .post('/api/auth/register/verify')
        .send({ phone: testCustomerInput, otpCode: env.MOCK_OTP_CODE });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('No active verification code');
    });
  });

  // ===========================================================================
  // 2. CUSTOMER SIGN-IN (phone + password)
  // ===========================================================================
  describe('Customer sign-in with phone and password', () => {
    const login = (phone: string, password: string, ip = '203.0.113.50') =>
      request(app).post('/api/auth/login').set('X-Forwarded-For', ip).send({ phone, password });

    it('signs a customer in with the right password in any number format', async () => {
      const customer = addCustomer();

      const res = await login('+20 101 111 2222', testPassword);

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Signed in successfully');
      expect(res.body.data.user).toMatchObject({ id: customer.id, phoneE164: testCustomerPhone, role: 'CUSTOMER' });
      expect(res.body.data.tokens.accessToken).toBeDefined();
      expect(customer.lastLoginAt).toBeInstanceOf(Date);
      expect(mockDb._raw.refreshTokens.filter((t) => t.userId === customer.id)).toHaveLength(1);
    });

    it('answers a wrong password, an unknown number and a bad number identically', async () => {
      addCustomer();

      const responses = [
        await login(testCustomerInput, 'Wrong2026'),
        await login('01099998888', testPassword),
        await login('+14155552671', testPassword),
      ];

      for (const res of responses) {
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('UNAUTHORIZED');
        expect(res.body.message).toBe('Incorrect phone number or password.');
      }
    });

    it('refuses customers who never set a password', async () => {
      addCustomer({ passwordHash: '' });

      const res = await login(testCustomerInput, '');
      expect(res.status).toBe(422);
      expect((await login(testCustomerInput, 'anything1')).status).toBe(401);
    });

    it('refuses staff accounts even with the right password', async () => {
      const res = await login('+201000000000', testAdminPassword);

      expect(res.status).toBe(401);
      expect(res.body.message).toBe('Incorrect phone number or password.');
    });

    it('reports suspension only after the password is correct', async () => {
      addCustomer({ status: 'SUSPENDED' });

      expect((await login(testCustomerInput, 'Wrong2026')).status).toBe(401);
      const res = await login(testCustomerInput, testPassword);
      expect(res.status).toBe(403);
      expect(res.body.message).toContain('suspended');
    });

    it('locks a phone after 10 failed sign-ins, even with the right password', async () => {
      addCustomer();
      for (let i = 0; i < 10; i += 1) {
        expect((await login(testCustomerInput, 'Wrong2026', `192.0.2.${i}`)).status).toBe(401);
      }

      const locked = await login(testCustomerInput, testPassword, '198.51.100.7');

      expect(locked.status).toBe(429);
      expect(locked.body.message).toBe('Too many sign-in attempts. Please wait a few minutes and try again.');
      expect(Object.keys(locked.body.error.details)).toEqual(['retryAfterSeconds']);
    });

    it('gives the phone its budget back after a successful sign-in', async () => {
      addCustomer();
      for (let i = 0; i < 9; i += 1) await login(testCustomerInput, 'Wrong2026');
      expect((await login(testCustomerInput, testPassword)).status).toBe(200);

      for (let i = 0; i < 9; i += 1) await login(testCustomerInput, 'Wrong2026');
      expect((await login(testCustomerInput, testPassword)).status).toBe(200);
    });
  });

  // ===========================================================================
  // 3. FORGOT / RESET PASSWORD
  // ===========================================================================
  describe('Forgot and reset password', () => {
    it('sends a reset code linked to the customer', async () => {
      const customer = addCustomer();

      const res = await request(app).post('/api/auth/password/forgot').send({ phone: testCustomerInput });

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ phoneE164: testCustomerPhone, channel: 'WHATSAPP', expiresInSeconds: 300 });
      expect(mockDb._raw.otps).toHaveLength(1);
      expect(mockDb._raw.otps[0]).toMatchObject({ purpose: 'PASSWORD_RESET', user: { connect: { id: customer.id } } });
    });

    it('creates no code for unknown numbers or staff accounts', async () => {
      const unknown = await request(app).post('/api/auth/password/forgot').send({ phone: '01099998888' });
      const staff = await request(app).post('/api/auth/password/forgot').send({ phone: '+201000000000' });

      for (const res of [unknown, staff]) {
        expect(res.status).toBe(200);
        expect(res.body.data).toEqual({ phoneE164: expect.any(String), channel: 'WHATSAPP', expiresInSeconds: 300 });
      }
      expect(mockDb._raw.otps).toHaveLength(0);
    });

    it('sets the new password, ends every other session and signs the customer in', async () => {
      const customer = addCustomer();
      const oldSession = await request(app).post('/api/auth/login').send({ phone: testCustomerInput, password: testPassword });
      await request(app).post('/api/auth/password/forgot').send({ phone: testCustomerInput });

      const res = await request(app)
        .post('/api/auth/password/reset')
        .send({ phone: testCustomerInput, otpCode: env.MOCK_OTP_CODE, password: 'NewGlow2027' });

      expect(res.status).toBe(200);
      expect(res.body.data.user.id).toBe(customer.id);
      expect(res.body.data.tokens.refreshToken).toBeDefined();

      const refreshOld = await request(app)
        .post('/api/auth/refresh')
        .send({ refreshToken: oldSession.body.data.tokens.refreshToken });
      expect(refreshOld.status).toBe(401);

      const login = (password: string) => request(app).post('/api/auth/login').send({ phone: testCustomerInput, password });
      expect((await login(testPassword)).status).toBe(401);
      expect((await login('NewGlow2027')).status).toBe(200);
    });

    it('lets a customer created before passwords existed choose one', async () => {
      const legacy = addCustomer({ passwordHash: '', phoneVerifiedAt: null });
      expect((await request(app).post('/api/auth/login').send({ phone: testCustomerInput, password: 'Glow2026' })).status).toBe(401);

      await request(app).post('/api/auth/password/forgot').send({ phone: testCustomerInput });
      const res = await request(app)
        .post('/api/auth/password/reset')
        .send({ phone: testCustomerInput, otpCode: env.MOCK_OTP_CODE, password: 'Glow2026' });

      expect(res.status).toBe(200);
      expect(legacy.phoneVerifiedAt).toBeInstanceOf(Date);
      expect((await request(app).post('/api/auth/login').send({ phone: testCustomerInput, password: 'Glow2026' })).status).toBe(200);
    });

    it('rejects a wrong code and a weak new password without changing anything', async () => {
      const customer = addCustomer();
      const originalHash = customer.passwordHash;
      await request(app).post('/api/auth/password/forgot').send({ phone: testCustomerInput });

      const weak = await request(app)
        .post('/api/auth/password/reset')
        .send({ phone: testCustomerInput, otpCode: env.MOCK_OTP_CODE, password: 'short' });
      const wrong = await request(app)
        .post('/api/auth/password/reset')
        .send({ phone: testCustomerInput, otpCode: '000000', password: 'NewGlow2027' });

      expect(weak.status).toBe(422);
      expect(wrong.status).toBe(400);
      expect(customer.passwordHash).toBe(originalHash);
    });

    it('does not accept a sign-up code as a reset code', async () => {
      await request(app).post('/api/auth/register/request-otp').send(signUpBody(testCustomerInput));
      addCustomer();

      const res = await request(app)
        .post('/api/auth/password/reset')
        .send({ phone: testCustomerInput, otpCode: env.MOCK_OTP_CODE, password: 'NewGlow2027' });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('No active verification code');
    });

    it('does not reset a suspended account', async () => {
      addCustomer({ status: 'SUSPENDED' });
      await request(app).post('/api/auth/password/forgot').send({ phone: testCustomerInput });

      const res = await request(app)
        .post('/api/auth/password/reset')
        .send({ phone: testCustomerInput, otpCode: env.MOCK_OTP_CODE, password: 'NewGlow2027' });

      expect(res.status).toBe(403);
      expect(mockDb._raw.refreshTokens).toHaveLength(0);
    });
  });

  // ===========================================================================
  // 4. OTP PROVIDERS (mock vs WhatsApp Cloud API)
  // ===========================================================================
  describe('OTP providers', () => {
    const GENERATED_CODE = 482915;
    const whatsappConfig = {
      OTP_PROVIDER: 'whatsapp_cloud',
      WHATSAPP_CLOUD_ACCESS_TOKEN: 'test-access-token',
      WHATSAPP_CLOUD_PHONE_NUMBER_ID: '1098765432',
      WHATSAPP_CLOUD_OTP_TEMPLATE: 'ore_otp',
      WHATSAPP_CLOUD_TEMPLATE_LANGUAGE: 'ar',
      WHATSAPP_CLOUD_API_VERSION: 'v21.0',
    };

    function appWith(overrides: Partial<Record<keyof typeof env, unknown>>) {
      return createApp({ config: { ...env, ...overrides } as typeof env, appInfo, prisma: mockDb as unknown as PrismaClient });
    }

    function stubWhatsApp(status = 200) {
      const fetchMock = vi.fn(async () => new Response(status === 200 ? '{"messages":[{"id":"wamid.1"}]}' : '{}', { status }));
      vi.stubGlobal('fetch', fetchMock);
      return fetchMock;
    }

    it('returns the configured mock code with the mock provider outside production', async () => {
      const devApp = appWith({ NODE_ENV: 'development', OTP_PROVIDER: 'mock', MOCK_OTP_CODE: '654321' });

      const res = await request(devApp).post('/api/auth/register/request-otp').send(signUpBody(testCustomerInput));
      expect(res.status).toBe(200);
      expect(res.body.data.mockOtp).toBe('654321');

      const verified = await request(devApp)
        .post('/api/auth/register/verify')
        .send({ phone: testCustomerInput, otpCode: '654321' });
      expect(verified.status).toBe(201);
    });

    it.each(['development', 'test', 'production'])(
      'sends a random code over WhatsApp and never returns it when NODE_ENV=%s',
      async (nodeEnv) => {
        const randomInt = vi.spyOn(crypto, 'randomInt').mockReturnValue(GENERATED_CODE as never);
        const fetchMock = stubWhatsApp();
        const realApp = appWith({ NODE_ENV: nodeEnv, ...whatsappConfig });

        const res = await request(realApp).post('/api/auth/register/request-otp').send(signUpBody('+966501234567'));

        expect(res.status).toBe(200);
        expect(randomInt).toHaveBeenCalledWith(100000, 1000000);
        expect(res.body.data).toEqual({ phoneE164: '+966501234567', channel: 'WHATSAPP', expiresInSeconds: 300 });
        expect(JSON.stringify(res.body)).not.toContain(String(GENERATED_CODE));

        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe('https://graph.facebook.com/v21.0/1098765432/messages');
        expect(init.method).toBe('POST');
        expect((init.headers as Record<string, string>).Authorization).toBe('Bearer test-access-token');
        expect(JSON.parse(init.body as string)).toEqual({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: '966501234567',
          type: 'template',
          template: {
            name: 'ore_otp',
            language: { code: 'ar' },
            components: [
              { type: 'body', parameters: [{ type: 'text', text: String(GENERATED_CODE) }] },
              { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: String(GENERATED_CODE) }] },
            ],
          },
        });

        const withMockCode = await request(realApp)
          .post('/api/auth/register/verify')
          .send({ phone: '+966501234567', otpCode: env.MOCK_OTP_CODE });
        expect(withMockCode.status).toBe(400);

        const withSentCode = await request(realApp)
          .post('/api/auth/register/verify')
          .send({ phone: '+966501234567', otpCode: String(GENERATED_CODE) });
        expect(withSentCode.status).toBe(201);
      },
    );

    it('retires the code and answers 503 when WhatsApp refuses the message', async () => {
      stubWhatsApp(400);
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const realApp = appWith(whatsappConfig);

      const res = await request(realApp).post('/api/auth/register/request-otp').send(signUpBody(testCustomerInput));

      expect(res.status).toBe(503);
      expect(res.body.message).toBe("We couldn't send the verification code right now. Please try again.");
      expect(mockDb._raw.otps.every((o) => o.consumedAt !== null)).toBe(true);
    });

    it('sends reset codes only to registered customers but answers the same either way', async () => {
      const fetchMock = stubWhatsApp();
      const realApp = appWith(whatsappConfig);
      addCustomer();

      const registered = await request(realApp).post('/api/auth/password/forgot').send({ phone: testCustomerInput });
      const unknown = await request(realApp).post('/api/auth/password/forgot').send({ phone: '01099998888' });

      expect(registered.status).toBe(200);
      expect(unknown.status).toBe(200);
      expect(Object.keys(registered.body.data)).toEqual(Object.keys(unknown.body.data));
      expect(registered.body.message).toBe(unknown.body.message);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('does not expose the mock code even if a mock provider reaches a production config', async () => {
      const prodApp = appWith({ NODE_ENV: 'production', OTP_PROVIDER: 'mock' });

      const res = await request(prodApp).post('/api/auth/register/request-otp').send(signUpBody(testCustomerInput));

      expect(res.status).toBe(200);
      expect(res.body.data).not.toHaveProperty('mockOtp');
      const verified = await request(prodApp)
        .post('/api/auth/register/verify')
        .send({ phone: testCustomerInput, otpCode: env.MOCK_OTP_CODE });
      expect(verified.status).toBe(400);
    });

    it('never leaks the real code through errors or other auth responses', async () => {
      vi.spyOn(crypto, 'randomInt').mockReturnValue(GENERATED_CODE as never);
      stubWhatsApp();
      const realApp = appWith({ NODE_ENV: 'development', ...whatsappConfig });
      const code = String(GENERATED_CODE);
      const verify = (otpCode: string) =>
        request(realApp).post('/api/auth/register/verify').send({ phone: testCustomerInput, otpCode });
      const requestCode = () => request(realApp).post('/api/auth/register/request-otp').send(signUpBody(testCustomerInput));

      const responses = [
        await verify(code),
        await requestCode(),
        await requestCode(),
        await verify('000000'),
        await verify('12'),
        await request(realApp).post('/api/auth/register/verify').send({ phone: 'invalid', otpCode: code }),
      ];
      mockDb._raw.otps.at(-1)!.expiresAt = new Date(Date.now() - 1000);
      responses.push(await verify(code));
      await requestCode();
      responses.push(await verify(code));

      expect(responses.map((r) => r.status)).toEqual([400, 200, 200, 400, 422, 422, 400, 201]);
      for (const res of responses) {
        const serialized = JSON.stringify(res.body);
        expect(serialized).not.toContain('mockOtp');
        expect(serialized).not.toContain('codeHash');
        expect(serialized).not.toContain(code);
      }
      expect(mockDb._raw.otps.every((o) => o.codeHash !== code && !Object.values(o).includes(code))).toBe(true);
    });
  });

  // ===========================================================================
  // 5. OTP BRUTE-FORCE PROTECTION
  // ===========================================================================
  describe('OTP brute-force protection', () => {
    const attackerIp = '203.0.113.10';
    const otherIp = '198.51.100.20';
    const phoneInput = (n: number) => `010${String(n).padStart(8, '0')}`;
    const requestOtp = (phone: string, ip = attackerIp) =>
      request(app).post('/api/auth/register/request-otp').set('X-Forwarded-For', ip).send(signUpBody(phone));
    const verifyOtp = (phone: string, otpCode: string, ip = attackerIp) =>
      request(app).post('/api/auth/register/verify').set('X-Forwarded-For', ip).send({ phone, otpCode });
    const activeOtps = (phoneE164: string) =>
      mockDb._raw.otps.filter((o) => o.phoneE164 === phoneE164 && o.consumedAt === null);

    function expectSafeTooManyRequests(res: request.Response, phone?: string) {
      expect(res.status).toBe(429);
      expect(res.body).toMatchObject({ success: false, code: 'TOO_MANY_REQUESTS' });
      expect(Object.keys(res.body.error.details)).toEqual(['retryAfterSeconds']);
      expect(res.body.error.details.retryAfterSeconds).toBeGreaterThan(0);
      const serialized = JSON.stringify(res.body);
      for (const secret of ['mockOtp', 'codeHash', env.MOCK_OTP_CODE, attackerIp, otherIp, 'phoneE164']) {
        expect(serialized).not.toContain(secret);
      }
      if (phone) expect(serialized).not.toContain(phone.slice(1));
    }

    it('allows 5 code requests per phone in 15 minutes, then returns a safe 429 without issuing a code', async () => {
      for (let i = 0; i < 5; i += 1) {
        expect((await requestOtp(testCustomerInput)).status).toBe(200);
      }

      const blocked = await requestOtp(testCustomerInput, otherIp);

      expectSafeTooManyRequests(blocked, testCustomerInput);
      expect(blocked.body.message).toBe(
        'Too many verification code requests. Please wait a few minutes and try again.',
      );
      expect(mockDb._raw.otps).toHaveLength(5);
      expect((await requestOtp(phoneInput(1))).status).toBe(200);
    });

    it('allows 30 code requests per IP in 15 minutes across phones, then blocks that IP only', async () => {
      for (let i = 1; i <= 30; i += 1) {
        expect((await requestOtp(phoneInput(i))).status).toBe(200);
      }

      expectSafeTooManyRequests(await requestOtp(phoneInput(31)));
      expect((await requestOtp(phoneInput(31), otherIp)).status).toBe(200);
    });

    it('answers identically for registered and unknown numbers once limited', async () => {
      const registered = '01011113333';
      addCustomer({ phoneE164: '+201011113333', phoneNumber: '1011113333' });
      const unknown = '01011114444';

      for (let i = 0; i < 5; i += 1) {
        await requestOtp(registered, `192.0.2.${i}`);
        await requestOtp(unknown, `192.0.2.${i + 10}`);
      }
      const [first, second] = [await requestOtp(registered, otherIp), await requestOtp(unknown, otherIp)];

      expect(first.status).toBe(429);
      expect(second.status).toBe(429);
      expect({ ...first.body, error: { ...first.body.error, details: undefined } }).toEqual({
        ...second.body,
        error: { ...second.body.error, details: undefined },
      });
    });

    it('lets legitimate requests through again once the window has passed', async () => {
      for (let i = 0; i < 5; i += 1) await requestOtp(testCustomerInput);
      expect((await requestOtp(testCustomerInput)).status).toBe(429);

      const now = Date.now();
      vi.spyOn(Date, 'now').mockReturnValue(now + 15 * 60 * 1000 + 1);

      expect((await requestOtp(testCustomerInput)).status).toBe(200);
      expect((await verifyOtp(testCustomerInput, env.MOCK_OTP_CODE)).status).toBe(201);
    });

    it('locks verification for a phone after 10 attempts, even with the right code', async () => {
      await requestOtp(testCustomerInput);
      for (let i = 0; i < 5; i += 1) {
        const res = await verifyOtp(testCustomerInput, '000000');
        expect(res.status).toBe(400);
        expect(res.body.message).toBe('Invalid verification code.');
      }
      expect((await verifyOtp(testCustomerInput, '000000')).body.message).toContain('Maximum verification attempts');

      await requestOtp(testCustomerInput);
      for (let i = 0; i < 4; i += 1) {
        expect((await verifyOtp(testCustomerInput, '000000', otherIp)).status).toBe(400);
      }

      const locked = await verifyOtp(testCustomerInput, env.MOCK_OTP_CODE, '192.0.2.99');

      expectSafeTooManyRequests(locked, testCustomerInput);
      expect(locked.body.message).toBe('Too many verification attempts. Please wait a few minutes and try again.');
      expect(activeOtps(testCustomerPhone)).toHaveLength(1);
      expect(mockDb._raw.users.find((u) => u.phoneE164 === testCustomerPhone)).toBeUndefined();
    });

    it('locks verification for an IP after 50 attempts across phones', async () => {
      for (let i = 1; i <= 10; i += 1) {
        await requestOtp(phoneInput(i), `192.0.2.${i}`);
        for (let j = 0; j < 5; j += 1) {
          expect((await verifyOtp(phoneInput(i), '000000')).status).toBe(400);
        }
      }

      await requestOtp(phoneInput(11), otherIp);
      expectSafeTooManyRequests(await verifyOtp(phoneInput(11), env.MOCK_OTP_CODE));
      expect((await verifyOtp(phoneInput(11), env.MOCK_OTP_CODE, otherIp)).status).toBe(201);
    });

    it('gives the phone its full verification budget back after a successful code', async () => {
      await requestOtp(testCustomerInput);
      for (let i = 0; i < 4; i += 1) await verifyOtp(testCustomerInput, '000000');
      expect((await verifyOtp(testCustomerInput, env.MOCK_OTP_CODE)).status).toBe(201);

      const forgot = () => request(app).post('/api/auth/password/forgot').set('X-Forwarded-For', attackerIp).send({ phone: testCustomerInput });
      const reset = (otpCode: string) =>
        request(app)
          .post('/api/auth/password/reset')
          .set('X-Forwarded-For', attackerIp)
          .send({ phone: testCustomerInput, otpCode, password: 'NewGlow2027' });
      await forgot();
      for (let i = 0; i < 5; i += 1) await reset('000000');
      await forgot();

      expect((await reset(env.MOCK_OTP_CODE)).status).toBe(200);
    });

    it('retires the previous code when a new one is issued', async () => {
      await requestOtp(testCustomerInput);
      await requestOtp(testCustomerInput);

      const [older, newer] = mockDb._raw.otps;
      expect(older?.consumedAt).toBeInstanceOf(Date);
      expect(newer?.consumedAt).toBeNull();
      expect(activeOtps(testCustomerPhone)).toEqual([newer]);

      expect((await verifyOtp(testCustomerInput, env.MOCK_OTP_CODE)).status).toBe(201);
      const replay = await verifyOtp(testCustomerInput, env.MOCK_OTP_CODE);
      expect(replay.status).toBe(400);
      expect(replay.body.message).toContain('No active verification code');
    });

    it('never spends more than 5 attempts on one code under concurrent guesses', async () => {
      await requestOtp(testCustomerInput);

      const responses = await Promise.all(
        Array.from({ length: 20 }, () => verifyOtp(testCustomerInput, '000000')),
      );
      const statuses = responses.map((res) => res.status);
      const invalid = responses.filter((res) => res.body.message === 'Invalid verification code.');

      expect(mockDb._raw.otps[0]?.attempts).toBe(5);
      expect(invalid).toHaveLength(5);
      expect(statuses.filter((status) => status === 429)).toHaveLength(10);
      expect(statuses.every((status) => status === 400 || status === 429)).toBe(true);
    });

    it('accepts a code only once when it is submitted concurrently', async () => {
      await requestOtp(testCustomerInput);

      const responses = await Promise.all([
        verifyOtp(testCustomerInput, env.MOCK_OTP_CODE),
        verifyOtp(testCustomerInput, env.MOCK_OTP_CODE),
        verifyOtp(testCustomerInput, env.MOCK_OTP_CODE),
      ]);

      expect(responses.filter((res) => res.status === 201)).toHaveLength(1);
      expect(responses.filter((res) => res.status === 400)).toHaveLength(2);
      expect(mockDb._raw.refreshTokens).toHaveLength(1);
      expect(mockDb._raw.users.filter((u) => u.phoneE164 === testCustomerPhone)).toHaveLength(1);
    });

    it('issues at most 5 codes for concurrent requests and leaves exactly one active', async () => {
      const responses = await Promise.all(Array.from({ length: 12 }, () => requestOtp(testCustomerInput)));

      expect(responses.filter((res) => res.status === 200)).toHaveLength(5);
      expect(responses.filter((res) => res.status === 429)).toHaveLength(7);
      expect(mockDb._raw.otps).toHaveLength(5);
      expect(activeOtps(testCustomerPhone)).toHaveLength(1);
    });

    it('can be switched off for local end-to-end runs', async () => {
      app = createApp({
        config: { ...env, OTP_RATE_LIMIT_ENABLED: false },
        appInfo,
        prisma: mockDb as unknown as PrismaClient,
      });

      for (let i = 0; i < 8; i += 1) {
        expect((await requestOtp(testCustomerInput)).status).toBe(200);
      }
      expect((await verifyOtp(testCustomerInput, env.MOCK_OTP_CODE)).status).toBe(201);

      addCustomer({ phoneE164: '+201011113333', phoneNumber: '1011113333' });
      for (let i = 0; i < 12; i += 1) {
        await request(app).post('/api/auth/login').send({ phone: '01011113333', password: 'Wrong2026' });
      }
      const login = await request(app).post('/api/auth/login').send({ phone: '01011113333', password: testPassword });
      expect(login.status).toBe(200);
    });
  });

  // ===========================================================================
  // 2. ADMIN AUTHENTICATION FLOW
  // ===========================================================================
  describe('Admin Authentication (Email + Password)', () => {
    it('authenticates admin with valid credentials and issues tokens', async () => {
      const res = await request(app)
        .post('/api/auth/admin/login')
        .send({
          email: testAdminEmail,
          password: testAdminPassword,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.email).toBe(testAdminEmail);
      expect(res.body.data.user.role).toBe('ADMIN');
      expect(res.body.data.tokens.accessToken).toBeDefined();
      expect(res.body.data.tokens.refreshToken).toBeDefined();
      expect(mockDb._raw.auditLogs).toHaveLength(1);
      expect(mockDb._raw.auditLogs[0]).toMatchObject({
        admin: { connect: { id: adminId } },
        action: 'ADMIN_LOGIN',
        module: 'AUTH',
        entityId: adminId,
        newValue: { email: testAdminEmail, role: 'ADMIN' },
      });
      expect(JSON.stringify(mockDb._raw.auditLogs[0])).not.toContain(testAdminPassword);
    });

    it('rejects admin login with incorrect password (401 Unauthorized)', async () => {
      const res = await request(app)
        .post('/api/auth/admin/login')
        .send({
          email: testAdminEmail,
          password: 'WrongPassword!',
        });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('UNAUTHORIZED');
      expect(mockDb._raw.auditLogs).toHaveLength(0);
    });

    it('still signs the admin in when the audit write fails', async () => {
      mockDb.adminAuditLog.create.mockRejectedValueOnce(new Error('audit store unavailable'));

      const res = await request(app)
        .post('/api/auth/admin/login')
        .send({ email: testAdminEmail, password: testAdminPassword });

      expect(res.status).toBe(200);
      expect(res.body.data.tokens.accessToken).toBeDefined();
      expect(mockDb._raw.auditLogs).toHaveLength(0);
    });

    it('rejects customer account attempting admin login (401 Unauthorized)', async () => {
      mockDb._raw.users.push({
        id: generateUuidV7(),
        fullName: 'Normal Customer',
        phoneCountryCode: '+20',
        phoneNumber: '1099991111',
        phoneE164: '+201099991111',
        email: 'customer@orecare.com',
        passwordHash: hashPasswordSync('Password123!'),
        role: 'CUSTOMER',
        status: 'ACTIVE',
      });

      const res = await request(app)
        .post('/api/auth/admin/login')
        .send({
          email: 'customer@orecare.com',
          password: 'Password123!',
        });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('UNAUTHORIZED');
    });
  });

  // ===========================================================================
  // 3. TOKEN ROTATION & LOGOUT
  // ===========================================================================
  describe('Token Rotation & Session Revocation', () => {
    it('rotates refresh token and issues a new pair', async () => {
      const loginRes = await request(app)
        .post('/api/auth/admin/login')
        .send({
          email: testAdminEmail,
          password: testAdminPassword,
        });

      const originalRefreshToken = loginRes.body.data.tokens.refreshToken;

      const refreshRes = await request(app)
        .post('/api/auth/refresh')
        .send({ refreshToken: originalRefreshToken });

      expect(refreshRes.status).toBe(200);
      expect(refreshRes.body.success).toBe(true);
      expect(refreshRes.body.data.accessToken).toBeDefined();
      expect(refreshRes.body.data.refreshToken).toBeDefined();
      expect(refreshRes.body.data.refreshToken).not.toBe(originalRefreshToken);
    });

    it('detects token reuse and revokes all sessions on reuse attempt', async () => {
      const loginRes = await request(app)
        .post('/api/auth/admin/login')
        .send({
          email: testAdminEmail,
          password: testAdminPassword,
        });

      const firstToken = loginRes.body.data.tokens.refreshToken;

      // First refresh
      await request(app).post('/api/auth/refresh').send({ refreshToken: firstToken });

      // Second refresh with the now-revoked firstToken (Replay attack simulation)
      const replayRes = await request(app).post('/api/auth/refresh').send({ refreshToken: firstToken });

      expect(replayRes.status).toBe(401);
      expect(replayRes.body.message).toContain('Compromised refresh token');

      // Verify all tokens for this user are now revoked
      const activeTokens = mockDb._raw.refreshTokens.filter(
        (t) => t.userId === adminId && t.revokedAt === null,
      );
      expect(activeTokens).toHaveLength(0);
    });

    it('revokes session on logout', async () => {
      const loginRes = await request(app)
        .post('/api/auth/admin/login')
        .send({
          email: testAdminEmail,
          password: testAdminPassword,
        });

      const refreshToken = loginRes.body.data.tokens.refreshToken;

      const logoutRes = await request(app).post('/api/auth/logout').send({ refreshToken });

      expect(logoutRes.status).toBe(200);
      expect(logoutRes.body.data.loggedOut).toBe(true);

      // Verify the token can no longer be refreshed
      const refreshRes = await request(app).post('/api/auth/refresh').send({ refreshToken });

      expect(refreshRes.status).toBe(401);
    });
  });

  // ===========================================================================
  // 4. REFRESH TOKEN SECURITY (BG-12: mobile biometric unlock -> POST /auth/refresh)
  // ===========================================================================
  describe('Refresh token security (BG-12)', () => {
    const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex');
    const refresh = (refreshToken: string) => request(app).post('/api/v1/auth/refresh').send({ refreshToken });
    let customer: UserRow;

    const customerLogin = async (): Promise<{ accessToken: string; refreshToken: string }> => {
      const res = await request(app).post('/api/v1/auth/login').send({ phone: testCustomerInput, password: testPassword });
      expect(res.status).toBe(200);
      return res.body.data.tokens;
    };
    const customerTokens = () => mockDb._raw.refreshTokens.filter((t) => t.userId === customer.id);
    const activeCustomerTokens = () => customerTokens().filter((t) => t.revokedAt === null);
    const rowOf = (refreshToken: string) => customerTokens().find((t) => t.tokenHash === sha256(refreshToken));

    /**
     * Holds every refresh-token lookup until `count` lookups have happened, so all callers read the token as still
     * active before any of them rotates it: the check-then-rotate race window is forced open, not left to timing.
     */
    const holdTokenReads = (count: number) => {
      const read = mockDb.refreshToken.findUnique.getMockImplementation()!;
      let arrived = 0;
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      mockDb.refreshToken.findUnique.mockImplementation(async (args) => {
        const result = await read(args);
        arrived += 1;
        if (arrived >= count) release();
        await gate;
        return result;
      });
    };

    beforeEach(() => {
      customer = addCustomer({ deletedAt: null }); // as stored for a live account (the access-token check requires it)
    });

    it('A. a valid refresh token returns a working access token and a new refresh token', async () => {
      const login = await customerLogin();

      const res = await refresh(login.refreshToken);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ success: true, data: { accessToken: expect.any(String), refreshToken: expect.any(String) } });
      expect(res.body.data.refreshToken).not.toBe(login.refreshToken);
      const me = await request(app).get('/api/v1/users/me').set('Authorization', `Bearer ${res.body.data.accessToken}`);
      expect(me.status).toBe(200);
      expect(me.body.data.id).toBe(customer.id);
      // Only the SHA-256 hash of a refresh token is stored, never the token itself.
      expect(rowOf(res.body.data.refreshToken)).toBeDefined();
      expect(JSON.stringify(mockDb._raw.refreshTokens)).not.toContain(res.body.data.refreshToken);
    });

    it('B. rotation: the first use succeeds, the old token is revoked and linked to its replacement', async () => {
      const { refreshToken: first } = await customerLogin();

      const rotated = await refresh(first);
      const second = rotated.body.data.refreshToken as string;

      expect(rotated.status).toBe(200);
      expect(rowOf(first)).toMatchObject({ revokedAt: expect.any(Date), replacedById: rowOf(second)!.id });
      expect(activeCustomerTokens().map((t) => t.tokenHash)).toEqual([sha256(second)]);
      // The replacement keeps rotating normally.
      const next = await refresh(second);
      expect(next.status).toBe(200);
      expect(rowOf(second)).toMatchObject({ revokedAt: expect.any(Date), replacedById: rowOf(next.body.data.refreshToken)!.id });
    });

    it('C/G. replaying a rotated token is refused and, per the reuse policy, revokes every session', async () => {
      const { refreshToken: first } = await customerLogin();
      const second = (await refresh(first)).body.data.refreshToken as string;

      const replay = await refresh(first);

      expect(replay.status).toBe(401);
      expect(replay.body).toMatchObject({ success: false, code: 'UNAUTHORIZED' });
      expect(replay.body.message).toContain('Compromised refresh token');
      expect(customerTokens()).toHaveLength(2); // no session was created from the old token
      expect(activeCustomerTokens()).toHaveLength(0);
      // The descendant issued before the replay is revoked too: the whole session family is gone.
      expect((await refresh(second)).status).toBe(401);
      expect(customerTokens()).toHaveLength(2);
    });

    it.each([2, 5])('D. of %i simultaneous refreshes with the same token exactly one succeeds', async (requests) => {
      const { refreshToken } = await customerLogin();
      holdTokenReads(requests);

      const responses = await Promise.all(Array.from({ length: requests }, () => refresh(refreshToken)));

      // Every request read the token while it was still active: the race really happened.
      expect(mockDb.refreshToken.findUnique).toHaveBeenCalledTimes(requests);
      expect(responses.filter((r) => r.status === 200)).toHaveLength(1);
      expect(responses.filter((r) => r.status === 401)).toHaveLength(requests - 1);
      for (const loser of responses.filter((r) => r.status === 401)) {
        expect(loser.body.data?.refreshToken).toBeUndefined();
        expect(loser.body.message).toContain('Compromised refresh token');
      }
      // One replacement token was ever stored for the old token, linked as its successor.
      const replacements = customerTokens().filter((t) => t.tokenHash !== sha256(refreshToken));
      expect(replacements).toHaveLength(1);
      expect(rowOf(refreshToken)!.replacedById).toBe(replacements[0]!.id);
      // The duplicate use triggered the existing reuse policy: no valid session remains from the shared token.
      expect(activeCustomerTokens()).toHaveLength(0);
      const winner = responses.find((r) => r.status === 200)!;
      expect((await refresh(winner.body.data.refreshToken)).status).toBe(401);
    });

    it('E. after logout the token cannot refresh and no active session is left', async () => {
      const { refreshToken } = await customerLogin();

      const logout = await request(app).post('/api/v1/auth/logout').send({ refreshToken });
      const attempt = await refresh(refreshToken);

      expect(logout.status).toBe(200);
      expect(logout.body).toMatchObject({ success: true, data: { loggedOut: true } });
      expect(attempt.status).toBe(401);
      expect(customerTokens()).toHaveLength(1); // nothing was issued from the revoked token
      expect(activeCustomerTokens()).toHaveLength(0);
    });

    it('E. a refresh racing a logout of the same token cannot recreate the session', async () => {
      const { refreshToken } = await customerLogin();
      const read = mockDb.refreshToken.findUnique.getMockImplementation()!;
      let tokenRead!: () => void;
      let release!: () => void;
      const readDone = new Promise<void>((resolve) => {
        tokenRead = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      mockDb.refreshToken.findUnique.mockImplementation(async (args) => {
        const result = await read(args); // sees the token as active
        tokenRead();
        await gate;
        return result;
      });

      const refreshing = refresh(refreshToken).then((res) => res);
      await readDone;
      const logout = await request(app).post('/api/v1/auth/logout').send({ refreshToken });
      release();
      const attempt = await refreshing;

      expect(logout.status).toBe(200);
      expect(attempt.status).toBe(401);
      expect(customerTokens()).toHaveLength(1);
      expect(activeCustomerTokens()).toHaveLength(0);
    });

    it('F. a deleted account cannot refresh an existing session and gets no new token', async () => {
      const { refreshToken } = await customerLogin();
      customer.deletedAt = new Date();

      const attempt = await refresh(refreshToken);

      expect(attempt.status).toBe(401);
      expect(attempt.body.data?.accessToken).toBeUndefined();
      expect(customerTokens()).toHaveLength(1);
      expect(activeCustomerTokens()).toHaveLength(0);
    });

    it('refuses an expired refresh token without issuing a new one', async () => {
      const { refreshToken } = await customerLogin();
      rowOf(refreshToken)!.expiresAt = new Date(Date.now() - 1000);

      const attempt = await refresh(refreshToken);

      expect(attempt.status).toBe(401);
      expect(attempt.body.message).toContain('expired');
      expect(customerTokens()).toHaveLength(1);
    });
  });
});
