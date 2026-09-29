import jwt, { type SignOptions } from 'jsonwebtoken';

import { AppError } from '../errors/AppError.js';
import { env } from '../../config/env.js';

export type TokenType = 'access' | 'refresh';

export interface UserTokenPayload {
  userId: string;
  email?: string | null;
  phoneE164?: string;
  role: string;
  tokenId?: string;
  /** Set by the generators; lets the auth middleware reject refresh tokens (they may share the access secret). */
  tokenType?: TokenType;
  [key: string]: unknown;
}

/**
 * Generates a signed short-lived JWT access token.
 */
export function generateAccessToken(
  payload: UserTokenPayload,
  expiresIn: string | number = env.JWT_ACCESS_EXPIRES_IN,
): string {
  const options: SignOptions = {
    expiresIn: expiresIn as unknown as SignOptions['expiresIn'],
  };
  return jwt.sign({ ...payload, tokenType: 'access' }, env.JWT_ACCESS_SECRET, options);
}

/**
 * Generates a signed long-lived JWT refresh token.
 */
export function generateRefreshToken(
  payload: UserTokenPayload,
  expiresIn: string | number = env.JWT_REFRESH_EXPIRES_IN,
): string {
  const secret = env.JWT_REFRESH_SECRET || env.JWT_ACCESS_SECRET;
  const options: SignOptions = {
    expiresIn: expiresIn as unknown as SignOptions['expiresIn'],
  };
  return jwt.sign({ ...payload, tokenType: 'refresh' }, secret, options);
}

/**
 * Verifies a JWT token and returns its decoded payload.
 * Throws AppError.unauthorized if the token is invalid or expired.
 */
export function verifyToken<T = UserTokenPayload>(token: string, secret: string = env.JWT_ACCESS_SECRET): T {
  try {
    return jwt.verify(token, secret) as T;
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw AppError.unauthorized('Token has expired', { expiredAt: error.expiredAt });
    }
    if (error instanceof jwt.JsonWebTokenError) {
      throw AppError.unauthorized('Invalid token', { reason: error.message });
    }
    throw AppError.unauthorized('Failed to verify authentication token');
  }
}

/**
 * Specifically verifies a refresh token against the refresh token secret.
 */
export function verifyRefreshToken<T = UserTokenPayload>(token: string): T {
  const secret = env.JWT_REFRESH_SECRET || env.JWT_ACCESS_SECRET;
  return verifyToken<T>(token, secret);
}
