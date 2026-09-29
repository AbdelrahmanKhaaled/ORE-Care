import type { RequestHandler } from 'express';

import { AppError } from '../errors/AppError.js';
import type { AuthenticatedUser } from '../types/auth.types.js';
import type { UserTokenPayload } from '../utils/jwt.js';
import { verifyToken } from '../utils/jwt.js';
import type { PrismaClient } from '../../database/prisma.js';
import { prisma as defaultPrisma } from '../../database/prisma.js';

export interface AuthMiddlewareOptions {
  prisma?: PrismaClient;
}

/**
 * Creates an Express authentication middleware that verifies the JWT Bearer token
 * and confirms user existence and active status in the database.
 */
export function createAuthMiddleware(options: AuthMiddlewareOptions = {}): RequestHandler {
  return async (req, _res, next) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader) {
        throw AppError.unauthorized('Authentication token is required');
      }

      if (!authHeader.startsWith('Bearer ')) {
        throw AppError.unauthorized('Invalid authorization format. Expected "Bearer <token>"');
      }

      const token = authHeader.slice(7).trim();
      if (!token) {
        throw AppError.unauthorized('Authentication token is required');
      }

      // Verify signature, validity, and expiration
      const payload = verifyToken<UserTokenPayload>(token);
      if (payload.tokenType !== 'access') {
        throw AppError.unauthorized('Invalid token type: an access token is required');
      }

      const userId = (payload.userId ?? (payload as unknown as { id?: string }).id) as string | undefined;

      if (!userId) {
        throw AppError.unauthorized('Invalid token: missing subject identity');
      }

      // Verify user exists and is active in the database
      const db = options.prisma ?? defaultPrisma;
      const user = await db.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          role: true,
          status: true,
          email: true,
          phoneE164: true,
          fullName: true,
          deletedAt: true,
        },
      });

      if (!user || user.deletedAt !== null) {
        throw AppError.unauthorized('User not found');
      }

      if (user.status === 'SUSPENDED') {
        throw AppError.forbidden('Your account has been suspended');
      }

      // Attach authenticated user context to request
      req.user = {
        id: user.id,
        role: user.role,
        phoneE164: user.phoneE164,
        email: user.email,
        status: user.status,
        fullName: user.fullName,
      } as AuthenticatedUser;

      next();
    } catch (error) {
      next(error);
    }
  };
}

/**
 * Default authentication middleware using the global Prisma singleton.
 */
export const authenticate: RequestHandler = createAuthMiddleware();

export const authMiddleware = authenticate;
export const requireAuth = authenticate;
