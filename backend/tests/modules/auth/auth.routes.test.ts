import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { hashPasswordSync } from '@/common/utils/password.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';

function createInMemoryPrisma() {
  const users: any[] = [];
  const otps: any[] = [];
  const refreshTokens: any[] = [];
  const auditLogs: any[] = [];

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
      findFirst: vi.fn(async ({ where }) => {
        return (
          otps
            .filter((o) => {
              if (o.phoneE164 !== where.phoneE164) return false;
              if (where.consumedAt === null && o.consumedAt !== null) return false;
              return true;
            })
            .pop() ?? null
        );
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
      updateMany: vi.fn(async ({ where, data }) => {
        const matched = otps.filter((o) => o.phoneE164 === where.phoneE164);
        matched.forEach((o) => Object.assign(o, data));
        return { count: matched.length };
      }),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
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
      updateMany: vi.fn(async ({ where, data }) => {
        const matched = refreshTokens.filter(
          (t) => t.userId === where.userId && (where.revokedAt === null ? !t.revokedAt : true),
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

  const testAdminEmail = 'admin@orecare.com';
  const testAdminPassword = 'AdminSecret@2026!';
  let adminId: string;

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

  // ===========================================================================
  // 1. CUSTOMER AUTHENTICATION FLOW
  // ===========================================================================
  describe('Customer Authentication (Phone + Mock OTP)', () => {
    it('requests an OTP successfully and returns mock OTP in development', async () => {
      const res = await request(app)
        .post('/api/auth/request-otp')
        .send({ phone: testCustomerInput, channel: 'WHATSAPP' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.phoneE164).toBe(testCustomerPhone);
      expect(res.body.data.channel).toBe('WHATSAPP');
      expect(res.body.data.expiresInSeconds).toBe(300);
      expect(res.body.data.mockOtp).toBe(env.MOCK_OTP_CODE);
      expect(mockDb._raw.otps).toHaveLength(1);
    });

    it('rejects invalid phone number formats with 400 Bad Request', async () => {
      const res = await request(app)
        .post('/api/auth/request-otp')
        .send({ phone: 'invalid_number' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('BAD_REQUEST');
    });

    it('rejects incorrect OTP code with 400 Bad Request and increments attempts', async () => {
      await request(app).post('/api/auth/request-otp').send({ phone: testCustomerInput });

      const res = await request(app)
        .post('/api/auth/verify-otp')
        .send({ phone: testCustomerInput, otpCode: '999999' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain('Invalid verification code');
      expect(mockDb._raw.otps[0].attempts).toBe(1);
    });

    it('rejects expired OTP verification codes', async () => {
      await request(app).post('/api/auth/request-otp').send({ phone: testCustomerInput });

      // Expire the OTP
      mockDb._raw.otps[0].expiresAt = new Date(Date.now() - 1000);

      const res = await request(app)
        .post('/api/auth/verify-otp')
        .send({ phone: testCustomerInput, otpCode: env.MOCK_OTP_CODE });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain('expired');
    });

    it('verifies valid OTP, registers new customer, and issues tokens (201 Created)', async () => {
      await request(app).post('/api/auth/request-otp').send({ phone: testCustomerInput });

      const res = await request(app)
        .post('/api/auth/verify-otp')
        .send({ phone: testCustomerInput, otpCode: env.MOCK_OTP_CODE });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.isNewUser).toBe(true);
      expect(res.body.data.user.phoneE164).toBe(testCustomerPhone);
      expect(res.body.data.user.role).toBe('CUSTOMER');
      expect(res.body.data.tokens.accessToken).toBeDefined();
      expect(res.body.data.tokens.refreshToken).toBeDefined();

      // Verify user created with profile in store
      expect(mockDb._raw.users.find((u) => u.phoneE164 === testCustomerPhone)).toBeDefined();
    });

    it('verifies valid OTP for existing customer and logs them in (200 OK)', async () => {
      // First registration
      await request(app).post('/api/auth/request-otp').send({ phone: testCustomerInput });
      await request(app).post('/api/auth/verify-otp').send({ phone: testCustomerInput, otpCode: env.MOCK_OTP_CODE });

      // Second login
      await request(app).post('/api/auth/request-otp').send({ phone: testCustomerInput });
      const res = await request(app)
        .post('/api/auth/verify-otp')
        .send({ phone: testCustomerInput, otpCode: env.MOCK_OTP_CODE });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.isNewUser).toBe(false);
      expect(res.body.data.user.phoneE164).toBe(testCustomerPhone);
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
      expect(mockDb._raw.auditLogs[0].action).toBe('ADMIN_LOGIN');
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
});
