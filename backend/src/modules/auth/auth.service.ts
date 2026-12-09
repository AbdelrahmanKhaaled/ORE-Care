import crypto from 'node:crypto';

import { AppError } from '../../common/errors/AppError.js';
import { generateAccessToken, generateRefreshToken } from '../../common/utils/jwt.js';
import { comparePassword, hashPassword, hashPasswordSync } from '../../common/utils/password.js';
import { logger } from '../../common/utils/logger.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import { env } from '../../config/env.js';
import type { OtpVerification, Prisma } from '../../generated/prisma/client.js';
import type { OtpPurpose } from '../../generated/prisma/enums.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthRepository, UserWithProfile } from './auth.repository.js';
import type {
  AdminLoginInput,
  AuthResponseData,
  AuthTokens,
  AuthUserDto,
  CustomerLoginInput,
  ForgotPasswordInput,
  OtpProviderSettings,
  PendingRegistration,
  RegisterRequestOtpInput,
  RequestMetadata,
  RequestOtpResponseData,
  ResetPasswordInput,
  VerifyOtpInput,
} from './auth.types.js';
import { OtpRateLimiter } from './auth.rate-limit.js';
import { normalizePhone } from './auth.validation.js';
import { MockOtpSender, type OtpSender } from './otp-sender.js';

const OTP_EXPIRY_MS = 5 * 60 * 1000; // 5 minutes
const REFRESH_TOKEN_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const PENDING_SIGNUP_TTL_MS = 30 * 60 * 1000; // resends allowed for 30 minutes after the form

const PHONE_TAKEN_MESSAGE = 'This phone number is already registered. Please sign in instead.';
const INVALID_LOGIN_MESSAGE = 'Incorrect phone number or password.';
const SUSPENDED_MESSAGE = 'Your account has been suspended. Please contact customer support.';
const COMPROMISED_REFRESH_MESSAGE = 'Compromised refresh token detected. All sessions revoked. Please log in again.';
const NO_ACTIVE_CODE_MESSAGE ='No active verification code found for this phone number. Please request a new code.';

function hashSha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function hashesMatch(a: string, b: string): boolean {
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

function readPendingRegistration(value: Prisma.JsonValue | null | undefined): PendingRegistration | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { fullName, passwordHash, countryCode, nationalNumber, termsAcceptedAt } = value as Record<string, unknown>;
  if (
    typeof fullName !== 'string' ||
    typeof passwordHash !== 'string' ||
    typeof countryCode !== 'string' ||
    typeof nationalNumber !== 'string' ||
    typeof termsAcceptedAt !== 'string'
  ) {
    return null;
  }
  return { fullName, passwordHash, countryCode, nationalNumber, termsAcceptedAt };
}

/** Compared against when the account is missing, so unknown phones cost the same time as wrong passwords. */
let dummyPasswordHash: string | undefined;
const getDummyPasswordHash = () => (dummyPasswordHash ??= hashPasswordSync(crypto.randomUUID()));

export class AuthService {
  constructor(
    private readonly authRepository: AuthRepository,
    private readonly auditService: AuditService,
    private readonly otpRateLimiter: OtpRateLimiter = new OtpRateLimiter(),
    private readonly otpProvider: OtpProviderSettings = {
      provider: env.OTP_PROVIDER,
      mockCode: env.MOCK_OTP_CODE,
      nodeEnv: env.NODE_ENV,
    },
    private readonly otpSender: OtpSender = new MockOtpSender(),
  ) {}

  /** Production already refuses the mock provider at startup; the environment check is a second guard. */
  private get usesMockOtp(): boolean {
    return this.otpProvider.provider === 'mock' && this.otpProvider.nodeEnv !== 'production';
  }

  /**
   * Step 1 of sign-up: checks the phone is free, then parks the name and password hash on a
   * REGISTRATION code sent over WhatsApp. No account exists until the code is verified.
   */
  async registerRequestOtp(
    input: RegisterRequestOtpInput,
    metadata: RequestMetadata = {},
  ): Promise<RequestOtpResponseData> {
    const { phoneE164, countryCode, nationalNumber } = normalizePhone(input.phone);
    this.otpRateLimiter.assertCanRequest(phoneE164, metadata.ipAddress);

    if (await this.authRepository.findUserByPhone(phoneE164)) {
      throw AppError.conflict(PHONE_TAKEN_MESSAGE);
    }

    const registrationData: PendingRegistration = {
      fullName: input.fullName.trim(),
      passwordHash: await hashPassword(input.password),
      countryCode,
      nationalNumber,
      termsAcceptedAt: new Date().toISOString(),
    };

    return this.issueOtp(phoneE164, 'REGISTRATION', {
      registrationData: registrationData as unknown as Prisma.InputJsonValue,
    });
  }

  /**
   * Sends a fresh sign-up code carrying the details from the pending one, so the browser never has
   * to keep the password around. Only works while the sign-up is recent and not yet completed.
   */
  async registerResendOtp(input: ForgotPasswordInput, metadata: RequestMetadata = {}): Promise<RequestOtpResponseData> {
    const { phoneE164 } = normalizePhone(input.phone);
    this.otpRateLimiter.assertCanRequest(phoneE164, metadata.ipAddress);

    if (await this.authRepository.findUserByPhone(phoneE164)) {
      throw AppError.conflict(PHONE_TAKEN_MESSAGE);
    }

    const pendingOtp = await this.authRepository.findLatestActiveOtp(phoneE164, 'REGISTRATION');
    const pending = readPendingRegistration(pendingOtp?.registrationData);
    if (!pending || Date.now() - Date.parse(pending.termsAcceptedAt) > PENDING_SIGNUP_TTL_MS) {
      throw AppError.badRequest('Your sign-up session has ended. Please fill in the form again.');
    }

    return this.issueOtp(phoneE164, 'REGISTRATION', {
      registrationData: pending as unknown as Prisma.InputJsonValue,
    });
  }

  /**
   * Step 2 of sign-up: a valid REGISTRATION code creates the account and signs the customer in.
   */
  async registerVerify(input: VerifyOtpInput, metadata: RequestMetadata = {}): Promise<AuthResponseData> {
    const { phoneE164 } = normalizePhone(input.phone);
    const otp = await this.consumeVerifiedOtp(phoneE164, 'REGISTRATION', input.otpCode, metadata);

    const pending = readPendingRegistration(otp.registrationData);
    if (!pending) {
      throw AppError.badRequest('This verification code is no longer valid. Please sign up again.');
    }
    if (await this.authRepository.findUserByPhone(phoneE164)) {
      throw AppError.conflict(PHONE_TAKEN_MESSAGE);
    }

    const now = new Date();
    let user: UserWithProfile;
    try {
      user = (await this.authRepository.createUser({
        id: generateUuidV7(),
        fullName: pending.fullName,
        phoneCountryCode: pending.countryCode,
        phoneNumber: pending.nationalNumber,
        phoneE164,
        passwordHash: pending.passwordHash,
        role: 'CUSTOMER',
        status: 'ACTIVE',
        phoneVerifiedAt: now,
        termsAcceptedAt: new Date(pending.termsAcceptedAt),
        lastLoginAt: now,
        profile: { create: { gender: 'PREFER_NOT_TO_SAY' } },
      })) as UserWithProfile;
    } catch (error) {
      if (isUniqueConstraintError(error)) throw AppError.conflict(PHONE_TAKEN_MESSAGE);
      throw error;
    }

    const tokens = await this.issueTokens(user, metadata);
    return { user: this.sanitizeUser(user), tokens, isNewUser: true };
  }

  /**
   * Customer sign-in with phone and password. Every credential failure returns the same message.
   */
  async customerLogin(input: CustomerLoginInput, metadata: RequestMetadata = {}): Promise<AuthResponseData> {
    let phoneE164: string;
    try {
      ({ phoneE164 } = normalizePhone(input.phone));
    } catch {
      throw AppError.unauthorized(INVALID_LOGIN_MESSAGE);
    }
    const attempt = this.otpRateLimiter.beginLogin(phoneE164, metadata.ipAddress);

    const user = await this.authRepository.findUserByPhone(phoneE164);
    // A deleted account never signs in (its phone is also replaced on deletion; this is a second guard).
    const storedHash = user && user.role === 'CUSTOMER' && !user.deletedAt && user.passwordHash ? user.passwordHash : null;
    const passwordMatches = await comparePassword(input.password, storedHash ?? getDummyPasswordHash());
    if (!user || !storedHash || !passwordMatches) {
      throw AppError.unauthorized(INVALID_LOGIN_MESSAGE);
    }
    attempt.succeeded();

    if (user.status === 'SUSPENDED') {
      throw AppError.forbidden(SUSPENDED_MESSAGE);
    }

    const updated = (await this.authRepository.updateUser(user.id, { lastLoginAt: new Date() })) as UserWithProfile;
    const tokens = await this.issueTokens({ ...updated, profile: user.profile }, metadata);
    return { user: this.sanitizeUser({ ...updated, profile: user.profile }), tokens };
  }

  /**
   * Sends a PASSWORD_RESET code when a customer owns the phone. The response looks the same either
   * way so the endpoint cannot be used to discover registered numbers.
   */
  async forgotPassword(input: ForgotPasswordInput, metadata: RequestMetadata = {}): Promise<RequestOtpResponseData> {
    const { phoneE164 } = normalizePhone(input.phone);
    this.otpRateLimiter.assertCanRequest(phoneE164, metadata.ipAddress);

    const user = await this.authRepository.findUserByPhone(phoneE164);
    if (!user || user.role !== 'CUSTOMER' || user.deletedAt) {
      return { phoneE164, channel: 'WHATSAPP', expiresInSeconds: OTP_EXPIRY_MS / 1000 };
    }

    return this.issueOtp(phoneE164, 'PASSWORD_RESET', { user: { connect: { id: user.id } } });
  }

  /**
   * Sets a new password from a valid PASSWORD_RESET code, ends every other session and signs in.
   * Also how customers created before passwords existed choose their first one.
   */
  async resetPassword(input: ResetPasswordInput, metadata: RequestMetadata = {}): Promise<AuthResponseData> {
    const { phoneE164 } = normalizePhone(input.phone);
    await this.consumeVerifiedOtp(phoneE164, 'PASSWORD_RESET', input.otpCode, metadata);

    const user = await this.authRepository.findUserByPhone(phoneE164);
    if (!user || user.role !== 'CUSTOMER' || user.deletedAt) {
      throw AppError.badRequest(NO_ACTIVE_CODE_MESSAGE);
    }
    if (user.status === 'SUSPENDED') {
      throw AppError.forbidden(SUSPENDED_MESSAGE);
    }

    const now = new Date();
    const updated = (await this.authRepository.updateUser(user.id, {
      passwordHash: await hashPassword(input.password),
      phoneVerifiedAt: user.phoneVerifiedAt ?? now,
      lastLoginAt: now,
    })) as UserWithProfile;
    await this.authRepository.revokeAllUserTokens(user.id);

    const withProfile = { ...updated, profile: user.profile };
    const tokens = await this.issueTokens(withProfile, metadata);
    return { user: this.sanitizeUser(withProfile), tokens };
  }

  /**
   * Stores a fresh code (retiring older ones for the phone) and hands it to the sender. A failed
   * delivery retires the code again so the customer is never left waiting on a message that never left.
   */
  private async issueOtp(
    phoneE164: string,
    purpose: OtpPurpose,
    extra: Pick<Prisma.OtpVerificationCreateInput, 'registrationData' | 'user'>,
  ): Promise<RequestOtpResponseData> {
    const usesMockOtp = this.usesMockOtp;
    const otpCode = usesMockOtp ? this.otpProvider.mockCode : crypto.randomInt(100000, 1000000).toString();

    await this.authRepository.replaceActiveOtp({
      id: generateUuidV7(),
      phoneE164,
      purpose,
      channel: 'WHATSAPP',
      codeHash: hashSha256(otpCode),
      attempts: 0,
      maxAttempts: 5,
      expiresAt: new Date(Date.now() + OTP_EXPIRY_MS),
      ...extra,
    });

    if (!usesMockOtp) {
      try {
        await this.otpSender.send({ phoneE164, code: otpCode });
      } catch (error) {
        logger.error('OTP delivery failed', { purpose, error: error instanceof Error ? error.message : error });
        await this.authRepository.invalidateActiveOtps(phoneE164);
        throw AppError.serviceUnavailable("We couldn't send the verification code right now. Please try again.");
      }
    }

    return {
      phoneE164,
      channel: 'WHATSAPP',
      expiresInSeconds: OTP_EXPIRY_MS / 1000,
      ...(usesMockOtp && { mockOtp: otpCode }),
    };
  }

  /**
   * Checks a code against the latest active one for the phone and purpose, then consumes it.
   * Attempts are throttled per phone/IP and spent before the comparison.
   */
  private async consumeVerifiedOtp(
    phoneE164: string,
    purpose: OtpPurpose,
    otpCode: string,
    metadata: RequestMetadata,
  ): Promise<OtpVerification> {
    const attempt = this.otpRateLimiter.beginVerification(phoneE164, metadata.ipAddress);

    const activeOtp = await this.authRepository.findLatestActiveOtp(phoneE164, purpose);
    if (!activeOtp) {
      throw AppError.badRequest(NO_ACTIVE_CODE_MESSAGE);
    }

    if (activeOtp.expiresAt < new Date()) {
      throw AppError.badRequest('Verification code has expired. Please request a new code.');
    }

    // The attempt is spent before the comparison so concurrent guesses cannot exceed maxAttempts.
    const attemptReserved =
      activeOtp.attempts < activeOtp.maxAttempts &&
      (await this.authRepository.reserveOtpAttempt(activeOtp.id, activeOtp.maxAttempts));
    if (!attemptReserved) {
      throw AppError.badRequest('Maximum verification attempts exceeded. Please request a new code.');
    }

    if (!hashesMatch(hashSha256(otpCode.trim()), activeOtp.codeHash)) {
      throw AppError.badRequest('Invalid verification code.');
    }

    if (!(await this.authRepository.consumeOtp(activeOtp.id))) {
      throw AppError.badRequest(NO_ACTIVE_CODE_MESSAGE);
    }
    await this.authRepository.invalidateActiveOtps(phoneE164);
    attempt.succeeded();
    return activeOtp;
  }

  /**
   * Authenticates an administrative user via email and password credentials.
   */
  async adminLogin(input: AdminLoginInput, metadata: RequestMetadata = {}): Promise<AuthResponseData> {
    const user = await this.authRepository.findUserByEmail(input.email.toLowerCase().trim());
    if (!user || user.deletedAt || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) {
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

    await this.auditService.log({
      adminId: user.id,
      ipAddress: metadata.ipAddress ?? null,
      userAgent: metadata.userAgent ?? null,
      action: 'ADMIN_LOGIN',
      module: 'AUTH',
      entityType: 'AUTH',
      entityId: user.id,
      newValue: { event: 'Administrator authenticated successfully', email: user.email, role: user.role },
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
      throw AppError.unauthorized(COMPROMISED_REFRESH_MESSAGE);
    }

    if (tokenRecord.expiresAt < new Date()) {
      throw AppError.unauthorized('Refresh token has expired. Please log in again.');
    }

    // A deleted account has no sessions left (deletion removes them); a stray token is refused and revoked.
    if (tokenRecord.user.deletedAt) {
      await this.authRepository.revokeAllUserTokens(tokenRecord.userId);
      throw AppError.unauthorized('Invalid refresh token.');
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

    // The old token is revoked and its replacement stored atomically; the checks above ran on a read that a
    // concurrent request may have outdated, so the conditional claim is the authority on whether this use wins.
    const rotated = await this.authRepository.rotateRefreshToken(tokenRecord.id, {
      id: generateUuidV7(),
      user: { connect: { id: user.id } },
      tokenHash: hashSha256(newRefreshToken),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_EXPIRY_MS),
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
    });

    if (!rotated) {
      // Another use of the same token (a concurrent refresh, a replay, a logout, or account deletion) got there
      // first: the token was used more than once, so the reuse-detection policy above applies.
      await this.authRepository.revokeAllUserTokens(tokenRecord.userId);
      throw AppError.unauthorized(COMPROMISED_REFRESH_MESSAGE);
    }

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
      // One conditional UPDATE: a refresh racing this logout loses its own atomic claim and is refused.
      await this.authRepository.revokeActiveRefreshTokenByHash(hashSha256(refreshTokenStr));
    } catch {
      // Ignore errors on logout to ensure graceful termination
    }
  }

  private async issueTokens(user: UserWithProfile, metadata: RequestMetadata): Promise<AuthTokens> {
    const { tokens, refreshTokenRecord } = this.prepareSession(user, metadata);
    await this.authRepository.createRefreshToken(refreshTokenRecord);
    return tokens;
  }

  /**
   * Builds a new access/refresh token pair and the refresh-token row that makes it a session, without storing the
   * row. Every sign-in uses it; biometric sign-in stores the row inside its own transaction. Tokens are only valid
   * once the row is stored, and that row goes through the usual refresh rotation and replay protection (BG-12).
   */
  prepareSession(
    user: UserWithProfile,
    metadata: RequestMetadata,
  ): { tokens: AuthTokens; refreshTokenRecord: Prisma.RefreshTokenCreateInput } {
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

    return {
      tokens: { accessToken, refreshToken },
      refreshTokenRecord: {
        id: generateUuidV7(),
        user: { connect: { id: user.id } },
        tokenHash: hashSha256(refreshToken),
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_EXPIRY_MS),
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
      },
    };
  }

  /** The user object of every sign-in response. */
  sanitizeUser(user: UserWithProfile): AuthUserDto {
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
