import crypto from 'node:crypto';

import { AppError } from '../../common/errors/AppError.js';
import { generateAccessToken, generateRefreshToken } from '../../common/utils/jwt.js';
import { comparePassword } from '../../common/utils/password.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import { env } from '../../config/env.js';
import type { UserWithProfile } from './auth.repository.js';
import { AuthRepository } from './auth.repository.js';
import type {
  AdminLoginInput,
  AuthResponseData,
  AuthTokens,
  AuthUserDto,
  RequestMetadata,
  RequestOtpInput,
  RequestOtpResponseData,
  VerifyOtpInput,
} from './auth.types.js';
import { normalizePhone } from './auth.validation.js';

const OTP_EXPIRY_MS = 5 * 60 * 1000; // 5 minutes
const REFRESH_TOKEN_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function hashSha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export class AuthService {
  constructor(private readonly authRepository: AuthRepository) {}

  /**
   * Generates and dispatches a verification OTP code to the customer's phone number.
   */
  async requestOtp(input: RequestOtpInput): Promise<RequestOtpResponseData> {
    const { phoneE164 } = normalizePhone(input.phone);
    const channel = input.channel ?? 'WHATSAPP';

    // In development or mock mode, use configured mock OTP or generate secure 6 digits
    const mockCode = env.MOCK_OTP_CODE ?? '123456';
    const otpCode = env.OTP_PROVIDER === 'mock' ? mockCode : crypto.randomInt(100000, 1000000).toString();
    const codeHash = hashSha256(otpCode);

    const existingUser = await this.authRepository.findUserByPhone(phoneE164);
    const purpose = existingUser ? 'LOGIN' : 'REGISTRATION';

    await this.authRepository.createOtpVerification({
      id: generateUuidV7(),
      phoneE164,
      purpose,
      channel,
      codeHash,
      attempts: 0,
      maxAttempts: 5,
      expiresAt: new Date(Date.now() + OTP_EXPIRY_MS),
      ...(existingUser && { user: { connect: { id: existingUser.id } } }),
    });

    const isNonProduction = env.NODE_ENV !== 'production';

    return {
      phoneE164,
      channel,
      expiresInSeconds: OTP_EXPIRY_MS / 1000,
      ...(isNonProduction && { mockOtp: otpCode }),
    };
  }

  /**
   * Verifies the OTP code submitted by the customer, registering or logging them in.
   */
  async verifyOtp(input: VerifyOtpInput, metadata: RequestMetadata = {}): Promise<AuthResponseData> {
    const { phoneE164, countryCode, nationalNumber } = normalizePhone(input.phone);

    const activeOtp = await this.authRepository.findLatestActiveOtp(phoneE164);
    if (!activeOtp) {
      throw AppError.badRequest('No active verification code found for this phone number. Please request a new code.');
    }

    if (activeOtp.expiresAt < new Date()) {
      throw AppError.badRequest('Verification code has expired. Please request a new code.');
    }

    if (activeOtp.attempts >= activeOtp.maxAttempts) {
      throw AppError.badRequest('Maximum verification attempts exceeded. Please request a new code.');
    }

    const inputHash = hashSha256(input.otpCode.trim());
    if (inputHash !== activeOtp.codeHash) {
      await this.authRepository.updateOtpVerification(activeOtp.id, {
        attempts: { increment: 1 },
      });
      throw AppError.badRequest('Invalid verification code.');
    }

    // Mark OTP as consumed
    await this.authRepository.updateOtpVerification(activeOtp.id, {
      consumedAt: new Date(),
    });

    // Check if user already exists
    let user = await this.authRepository.findUserByPhone(phoneE164);
    let isNewUser = false;

    if (!user) {
      const newUserId = generateUuidV7();
      user = (await this.authRepository.createUser({
        id: newUserId,
        fullName: 'Valued Customer',
        phoneCountryCode: countryCode,
        phoneNumber: nationalNumber,
        phoneE164,
        passwordHash: '', // Passwordless phone auth
        role: 'CUSTOMER',
        status: 'ACTIVE',
        phoneVerifiedAt: new Date(),
        profile: {
          create: {
            gender: 'PREFER_NOT_TO_SAY',
          },
        },
      })) as UserWithProfile;
      isNewUser = true;
    } else {
      if (user.status === 'SUSPENDED') {
        throw AppError.forbidden('Your account has been suspended. Please contact customer support.');
      }

      user = (await this.authRepository.updateUser(user.id, {
        lastLoginAt: new Date(),
        phoneVerifiedAt: user.phoneVerifiedAt ?? new Date(),
      })) as UserWithProfile;
    }

    const tokens = await this.issueTokens(user, metadata);

    return {
      user: this.sanitizeUser(user),
      tokens,
      isNewUser,
    };
  }

  /**
   * Authenticates an administrative user via email and password credentials.
   */
  async adminLogin(input: AdminLoginInput, metadata: RequestMetadata = {}): Promise<AuthResponseData> {
    const user = await this.authRepository.findUserByEmail(input.email.toLowerCase().trim());
    if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) {
      throw AppError.unauthorized('Invalid email or password.');
    }

    const isPasswordValid = await comparePassword(input.password, user.passwordHash);
    if (!isPasswordValid) {
      throw AppError.unauthorized('Invalid email or password.');
    }

    if (user.status === 'SUSPENDED') {
      throw AppError.forbidden('Your administrator account has been suspended.');
    }

    await this.authRepository.updateUser(user.id, {
      lastLoginAt: new Date(),
    });

    const tokens = await this.issueTokens(user, metadata);

    // Record audit log for admin sign-in
    await this.authRepository.createAdminAuditLog({
      id: generateUuidV7(),
      admin: { connect: { id: user.id } },
      action: 'ADMIN_LOGIN',
      module: 'AUTH',
      entityType: 'AUTH',
      entityId: user.id,
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
      changes: {
        event: 'Administrator authenticated successfully',
        email: user.email,
        role: user.role,
      },
    });

    return {
      user: this.sanitizeUser(user),
      tokens,
    };
  }

  /**
   * Rotates a refresh token and generates a new access/refresh token pair.
   * Enforces token reuse detection: revokes all user sessions if a revoked token is presented.
   */
  async refreshToken(refreshTokenStr: string, metadata: RequestMetadata = {}): Promise<AuthTokens> {
    const tokenHash = hashSha256(refreshTokenStr);
    const tokenRecord = await this.authRepository.findRefreshTokenByHash(tokenHash);

    if (!tokenRecord) {
      throw AppError.unauthorized('Invalid refresh token.');
    }

    // Token reuse detection: if a revoked token is used, assume breach and revoke all tokens
    if (tokenRecord.revokedAt !== null) {
      await this.authRepository.revokeAllUserTokens(tokenRecord.userId);
      throw AppError.unauthorized('Compromised refresh token detected. All sessions revoked. Please log in again.');
    }

    if (tokenRecord.expiresAt < new Date()) {
      throw AppError.unauthorized('Refresh token has expired. Please log in again.');
    }

    if (tokenRecord.user.status === 'SUSPENDED') {
      throw AppError.forbidden('Your account has been suspended.');
    }

    const user = tokenRecord.user;
    const newAccessToken = generateAccessToken({
      userId: user.id,
      phoneE164: user.phoneE164,
      email: user.email,
      role: user.role,
    });

    const newRefreshToken = generateRefreshToken({
      userId: user.id,
      phoneE164: user.phoneE164,
      email: user.email,
      role: user.role,
      tokenId: generateUuidV7(),
    });

    const newRecordId = generateUuidV7();
    const newTokenHash = hashSha256(newRefreshToken);

    await this.authRepository.createRefreshToken({
      id: newRecordId,
      user: { connect: { id: user.id } },
      tokenHash: newTokenHash,
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_EXPIRY_MS),
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
    });

    // Mark current token as rotated and revoked
    await this.authRepository.revokeRefreshToken(tokenRecord.id, newRecordId);

    return {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
    };
  }

  /**
   * Revokes the provided refresh token, invalidating the session.
   */
  async logout(refreshTokenStr?: string): Promise<void> {
    if (!refreshTokenStr) return;

    try {
      const tokenHash = hashSha256(refreshTokenStr);
      const tokenRecord = await this.authRepository.findRefreshTokenByHash(tokenHash);
      if (tokenRecord && !tokenRecord.revokedAt) {
        await this.authRepository.revokeRefreshToken(tokenRecord.id);
      }
    } catch {
      // Ignore errors on logout to ensure graceful termination
    }
  }

  private async issueTokens(user: UserWithProfile, metadata: RequestMetadata): Promise<AuthTokens> {
    const accessToken = generateAccessToken({
      userId: user.id,
      phoneE164: user.phoneE164,
      email: user.email,
      role: user.role,
    });

    const refreshToken = generateRefreshToken({
      userId: user.id,
      phoneE164: user.phoneE164,
      email: user.email,
      role: user.role,
      tokenId: generateUuidV7(),
    });

    const tokenHash = hashSha256(refreshToken);

    await this.authRepository.createRefreshToken({
      id: generateUuidV7(),
      user: { connect: { id: user.id } },
      tokenHash,
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_EXPIRY_MS),
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
    });

    return { accessToken, refreshToken };
  }

  private sanitizeUser(user: UserWithProfile): AuthUserDto {
    return {
      id: user.id,
      fullName: user.fullName,
      phoneE164: user.phoneE164,
      email: user.email,
      role: user.role,
      status: user.status,
      avatarUrl: user.profile?.avatarUrl ?? null,
    };
  }
}
