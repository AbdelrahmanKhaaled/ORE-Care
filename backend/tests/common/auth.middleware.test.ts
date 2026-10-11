import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createErrorHandler } from '@/common/errors/errorHandler.js';
import { createAuthMiddleware } from '@/common/middlewares/auth.middleware.js';
import { requireRole } from '@/common/middlewares/role.middleware.js';
import { generateAccessToken, generateRefreshToken } from '@/common/utils/jwt.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';

interface UserFixture {
  id: string;
  fullName?: string;
  email?: string;
  phoneE164?: string;
  role: 'CUSTOMER' | 'ADMIN' | 'SUPER_ADMIN';
  status: 'ACTIVE' | 'SUSPENDED';
  deletedAt: Date | null;
}

function createMockPrisma(users: UserFixture[]) {
  return {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        return users.find((u) => u.id === where.id) ?? null;
      }),
    },
  };
}

describe('Authentication & Authorization Middlewares', () => {
  let mockUsers: UserFixture[];
  let mockPrisma: ReturnType<typeof createMockPrisma>;
  let app: express.Express;

  beforeEach(() => {
    mockUsers = [];
    mockPrisma = createMockPrisma(mockUsers);

    const authenticate = createAuthMiddleware({ prisma: mockPrisma as unknown as PrismaClient });

    app = express();
    app.use(express.json());

    // Protected route requiring authentication
    app.get('/protected', authenticate, (req, res) => {
      res.json({ success: true, user: req.user });
    });

    // Admin-only route
    app.get('/admin-only', authenticate, requireRole('ADMIN'), (req, res) => {
      res.json({ success: true, message: 'Welcome Admin', user: req.user });
    });

    // Multiple roles route (ADMIN or SUPER_ADMIN)
    app.get('/staff-only', authenticate, requireRole('ADMIN', 'SUPER_ADMIN'), (req, res) => {
      res.json({ success: true, message: 'Welcome Staff', user: req.user });
    });

    app.use(createErrorHandler());
  });

  // ===========================================================================
  // AUTHENTICATION MIDDLEWARE TESTS
  // ===========================================================================
  describe('Authentication Middleware (authenticate)', () => {
    it('authenticates request with valid Bearer token and attaches user context', async () => {
      const userId = generateUuidV7();
      mockUsers.push({
        id: userId,
        fullName: 'Layla Ahmed',
        email: 'layla@example.com',
        phoneE164: '+201011112222',
        role: 'CUSTOMER',
        status: 'ACTIVE',
        deletedAt: null,
      });

      const token = generateAccessToken({
        userId,
        phoneE164: '+201011112222',
        role: 'CUSTOMER',
      });

      const res = await request(app)
        .get('/protected')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.user).toEqual({
        id: userId,
        fullName: 'Layla Ahmed',
        email: 'layla@example.com',
        phoneE164: '+201011112222',
        role: 'CUSTOMER',
        status: 'ACTIVE',
      });
    });

    it('rejects request with 401 when Authorization header is missing', async () => {
      const res = await request(app).get('/protected');

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('UNAUTHORIZED');
      expect(res.body.message).toContain('token is required');
    });

    it('rejects request with 401 when Authorization header does not use Bearer scheme', async () => {
      const res = await request(app)
        .get('/protected')
        .set('Authorization', 'Basic dXNlcjpwYXNz');

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('UNAUTHORIZED');
      expect(res.body.message).toContain('Bearer');
    });

    it('rejects request with 401 when token is invalid or malformed', async () => {
      const res = await request(app)
        .get('/protected')
        .set('Authorization', 'Bearer invalid.token.string');

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('UNAUTHORIZED');
      expect(res.body.message).toContain('Invalid token');
    });

    it('rejects request with 401 when token has expired', async () => {
      const userId = generateUuidV7();
      mockUsers.push({
        id: userId,
        role: 'CUSTOMER',
        status: 'ACTIVE',
        deletedAt: null,
      });

      const expiredToken = generateAccessToken(
        { userId, phoneE164: '+201000000000', role: 'CUSTOMER' },
        '-1s',
      );

      const res = await request(app)
        .get('/protected')
        .set('Authorization', `Bearer ${expiredToken}`);

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain('expired');
    });

    it('rejects a refresh token used as a Bearer access token', async () => {
      const userId = generateUuidV7();
      mockUsers.push({ id: userId, role: 'CUSTOMER', status: 'ACTIVE', deletedAt: null });

      const refreshToken = generateRefreshToken({
        userId,
        phoneE164: '+201000000000',
        role: 'CUSTOMER',
        tokenId: generateUuidV7(),
      });

      const res = await request(app).get('/protected').set('Authorization', `Bearer ${refreshToken}`);

      expect(res.status).toBe(401);
      expect(res.body.message).toContain('access token is required');
      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
    });

    it('rejects a signed token without an access token type', async () => {
      const userId = generateUuidV7();
      mockUsers.push({ id: userId, role: 'ADMIN', status: 'ACTIVE', deletedAt: null });

      const legacyToken = jwt.sign({ userId, role: 'ADMIN' }, env.JWT_ACCESS_SECRET, { expiresIn: '5m' });
      const res = await request(app).get('/admin-only').set('Authorization', `Bearer ${legacyToken}`);

      expect(res.status).toBe(401);
    });

    it('rejects request with 401 when user is not found in database', async () => {
      const nonExistentUserId = generateUuidV7();
      const token = generateAccessToken({
        userId: nonExistentUserId,
        phoneE164: '+201000000000',
        role: 'CUSTOMER',
      });

      const res = await request(app)
        .get('/protected')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('User not found');
    });

    it('rejects request with 403 when user account is suspended', async () => {
      const suspendedUserId = generateUuidV7();
      mockUsers.push({
        id: suspendedUserId,
        role: 'CUSTOMER',
        status: 'SUSPENDED',
        deletedAt: null,
      });

      const token = generateAccessToken({
        userId: suspendedUserId,
        phoneE164: '+201000000000',
        role: 'CUSTOMER',
      });

      const res = await request(app)
        .get('/protected')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('FORBIDDEN');
      expect(res.body.message).toContain('suspended');
    });
  });

  // ===========================================================================
  // AUTHORIZATION MIDDLEWARE TESTS (requireRole)
  // ===========================================================================
  describe('Authorization Middleware (requireRole)', () => {
    it('allows access when user possesses the required role', async () => {
      const adminId = generateUuidV7();
      mockUsers.push({
        id: adminId,
        fullName: 'Admin User',
        phoneE164: '+201000000001',
        role: 'ADMIN',
        status: 'ACTIVE',
        deletedAt: null,
      });

      const token = generateAccessToken({
        userId: adminId,
        phoneE164: '+201000000001',
        role: 'ADMIN',
      });

      const res = await request(app)
        .get('/admin-only')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('Welcome Admin');
    });

    it('rejects access with 403 when user lacks the required role', async () => {
      const customerId = generateUuidV7();
      mockUsers.push({
        id: customerId,
        fullName: 'Customer User',
        phoneE164: '+201000000002',
        role: 'CUSTOMER',
        status: 'ACTIVE',
        deletedAt: null,
      });

      const token = generateAccessToken({
        userId: customerId,
        phoneE164: '+201000000002',
        role: 'CUSTOMER',
      });

      const res = await request(app)
        .get('/admin-only')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('FORBIDDEN');
      expect(res.body.message).toBe('You do not have permission to access this resource');
    });

    it('allows access to multi-role endpoints for any of the allowed roles', async () => {
      const superAdminId = generateUuidV7();
      mockUsers.push({
        id: superAdminId,
        phoneE164: '+201000000003',
        role: 'SUPER_ADMIN',
        status: 'ACTIVE',
        deletedAt: null,
      });

      const token = generateAccessToken({
        userId: superAdminId,
        phoneE164: '+201000000003',
        role: 'SUPER_ADMIN',
      });

      const res = await request(app)
        .get('/staff-only')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('Welcome Staff');
    });
  });
});
