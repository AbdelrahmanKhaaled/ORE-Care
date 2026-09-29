import { describe, expect, it } from 'vitest';

import { AppError } from '@/common/errors/AppError.js';
import { generateAccessToken, generateRefreshToken, verifyRefreshToken, verifyToken } from '@/common/utils/jwt.js';
import { comparePassword, comparePasswordSync, hashPassword, hashPasswordSync } from '@/common/utils/password.js';

describe('Password Utility (scrypt)', () => {
  it('hashes a password and verifies correctly (async)', async () => {
    const raw = 'SecureP@ssw0rd2026!';
    const hashed = await hashPassword(raw);

    expect(hashed).toMatch(/^scrypt:[a-f0-9]+:[a-f0-9]+$/);

    const isMatch = await comparePassword(raw, hashed);
    expect(isMatch).toBe(true);

    const isWrong = await comparePassword('WrongPassword', hashed);
    expect(isWrong).toBe(false);
  });

  it('hashes a password and verifies correctly (sync)', () => {
    const raw = 'AdminSecret#1';
    const hashed = hashPasswordSync(raw);

    expect(hashed).toMatch(/^scrypt:[a-f0-9]+:[a-f0-9]+$/);

    expect(comparePasswordSync(raw, hashed)).toBe(true);
    expect(comparePasswordSync('WrongPassword', hashed)).toBe(false);
  });

  it('safely rejects invalid or malformed hash formats without throwing', async () => {
    expect(await comparePassword('any', 'invalid_hash_string')).toBe(false);
    expect(await comparePassword('any', 'bcrypt:$2b$10$abc')).toBe(false);
    expect(comparePasswordSync('any', 'corrupt')).toBe(false);
  });
});

describe('JWT Utility', () => {
  const sampleUser = {
    userId: '01a0e734-ec7e-7560-a94e-0560bc36a255',
    email: 'test@orecare.com',
    phoneE164: '+201000000000',
    role: 'SUPER_ADMIN',
  };

  it('generates and verifies access token successfully', () => {
    const token = generateAccessToken(sampleUser, '1h');
    expect(typeof token).toBe('string');

    const decoded = verifyToken(token);
    expect(decoded.userId).toBe(sampleUser.userId);
    expect(decoded.email).toBe(sampleUser.email);
    expect(decoded.role).toBe(sampleUser.role);
  });

  it('generates and verifies refresh token successfully', () => {
    const token = generateRefreshToken(sampleUser, '7d');
    expect(typeof token).toBe('string');

    const decoded = verifyRefreshToken(token);
    expect(decoded.userId).toBe(sampleUser.userId);
  });

  it('throws unauthorized AppError when token is corrupted or invalid', () => {
    expect(() => verifyToken('not.a.valid.jwt.token')).toThrow(AppError);
  });

  it('throws unauthorized AppError when token has expired', async () => {
    const expiredToken = generateAccessToken(sampleUser, '-1s');
    expect(() => verifyToken(expiredToken)).toThrow(AppError);
  });
});
