import {
  Prisma,
  type OtpVerification,
  type RefreshToken,
  type User,
  type UserProfile,
} from '../../generated/prisma/client.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { OtpPurpose } from '../../generated/prisma/enums.js';

export interface UserWithProfile extends User {
  profile?: UserProfile | null;
}

/** A retired code no longer needs the sign-up details (including the password hash) parked on it. */
const retireOtp = () => ({ consumedAt: new Date(), registrationData: Prisma.DbNull });

export class AuthRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Finds a user by unique E.164 phone number including profile data.
   */
  async findUserByPhone(phoneE164: string): Promise<UserWithProfile | null> {
    return this.prisma.user.findUnique({
      where: { phoneE164 },
      include: { profile: true },
    });
  }

  /**
   * Finds a user by unique email address including profile data.
   */
  async findUserByEmail(email: string): Promise<UserWithProfile | null> {
    return this.prisma.user.findUnique({
      where: { email },
      include: { profile: true },
    });
  }

  /**
   * Finds a user by UUID identifier.
   */
  async findUserById(id: string): Promise<UserWithProfile | null> {
    return this.prisma.user.findUnique({
      where: { id },
      include: { profile: true },
    });
  }

  /**
   * Creates a new user record.
   */
  async createUser(data: Prisma.UserCreateInput): Promise<User> {
    return this.prisma.user.create({ data });
  }

  /**
   * Updates an existing user record.
   */
  async updateUser(id: string, data: Prisma.UserUpdateInput): Promise<User> {
    return this.prisma.user.update({
      where: { id },
      data,
    });
  }

  /**
   * Creates an OTP verification entry.
   */
  async createOtpVerification(data: Prisma.OtpVerificationCreateInput): Promise<OtpVerification> {
    return this.prisma.otpVerification.create({ data });
  }

  /**
   * Issues a new OTP and, in the same transaction, retires every unconsumed code for that phone.
   * READ COMMITTED: with MySQL's default the update also locks the gap next to the phone number, and two different
   * customers who ask for a code at the same moment then block each other's insert until one of them fails.
   */
  async replaceActiveOtp(data: Prisma.OtpVerificationCreateInput): Promise<OtpVerification> {
    const [, created] = await this.prisma.$transaction([
      this.prisma.otpVerification.updateMany({
        where: { phoneE164: data.phoneE164, consumedAt: null },
        data: retireOtp(),
      }),
      this.prisma.otpVerification.create({ data }),
    ], { isolationLevel: 'ReadCommitted' });
    return created;
  }

  /**
   * Atomically spends one verification attempt; false once the code is used up or consumed.
   */
  async reserveOtpAttempt(id: string, maxAttempts: number): Promise<boolean> {
    const result = await this.prisma.otpVerification.updateMany({
      where: { id, consumedAt: null, attempts: { lt: maxAttempts } },
      data: { attempts: { increment: 1 } },
    });
    return result.count === 1;
  }

  /**
   * Atomically marks a code as consumed; false if another request consumed it first.
   */
  async consumeOtp(id: string): Promise<boolean> {
    const result = await this.prisma.otpVerification.updateMany({
      where: { id, consumedAt: null },
      data: retireOtp(),
    });
    return result.count === 1;
  }

  /**
   * Retires every remaining unconsumed code for a phone number.
   */
  async invalidateActiveOtps(phoneE164: string): Promise<void> {
    await this.prisma.otpVerification.updateMany({
      where: { phoneE164, consumedAt: null },
      data: retireOtp(),
    });
  }

  /**
   * Retrieves the latest active (unconsumed) OTP verification issued for a phone and purpose.
   */
  async findLatestActiveOtp(phoneE164: string, purpose: OtpPurpose): Promise<OtpVerification | null> {
    return this.prisma.otpVerification.findFirst({
      where: {
        phoneE164,
        purpose,
        consumedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Updates an OTP verification record (e.g. increments attempts, marks consumed).
   */
  async updateOtpVerification(
    id: string,
    data: Prisma.OtpVerificationUpdateInput,
  ): Promise<OtpVerification> {
    return this.prisma.otpVerification.update({
      where: { id },
      data,
    });
  }

  /**
   * Persists a newly issued refresh token.
   */
  async createRefreshToken(data: Prisma.RefreshTokenCreateInput): Promise<RefreshToken> {
    return this.prisma.refreshToken.create({ data });
  }

  /**
   * Finds a refresh token record by its SHA-256 hash including associated user.
   */
  async findRefreshTokenByHash(
    tokenHash: string,
  ): Promise<(RefreshToken & { user: User }) | null> {
    return this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });
  }

  /**
   * Rotates a refresh token in one transaction: the current token is claimed with a conditional
   * `UPDATE ... WHERE id = ? AND revoked_at IS NULL`, and the replacement is stored only when that claim
   * changed exactly one row. The database row lock serializes concurrent claims of the same token, so of any
   * number of simultaneous refreshes (or a refresh racing a logout) at most one succeeds. Returns false, having
   * written nothing, when the token was already revoked or removed.
   */
  async rotateRefreshToken(
    currentId: string,
    replacement: Prisma.RefreshTokenCreateInput & { id: string },
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.refreshToken.updateMany({
        where: { id: currentId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (claimed.count !== 1) return false;

      await tx.refreshToken.create({ data: replacement });
      await tx.refreshToken.update({ where: { id: currentId }, data: { replacedById: replacement.id } });
      return true;
    });
  }

  /**
   * Revokes the token with this hash if it is still active (one conditional UPDATE). Returns the rows changed (0 or 1).
   */
  async revokeActiveRefreshTokenByHash(tokenHash: string): Promise<number> {
    const result = await this.prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return result.count;
  }

  /**
   * Revokes all active refresh tokens for a given user (security measure against reuse attacks).
   */
  async revokeAllUserTokens(userId: string): Promise<Prisma.BatchPayload> {
    return this.prisma.refreshToken.updateMany({
      where: {
        userId,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });
  }
}
