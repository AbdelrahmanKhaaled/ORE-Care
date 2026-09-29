import type {
  AdminAuditLog,
  OtpVerification,
  Prisma,
  RefreshToken,
  User,
  UserProfile,
} from '../../generated/prisma/client.js';
import type { PrismaClient } from '../../database/prisma.js';

export interface UserWithProfile extends User {
  profile?: UserProfile | null;
}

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
   * Retrieves the latest active (unconsumed) OTP verification for a given phone number.
   */
  async findLatestActiveOtp(phoneE164: string): Promise<OtpVerification | null> {
    return this.prisma.otpVerification.findFirst({
      where: {
        phoneE164,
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
   * Revokes a refresh token, optionally linking it to the rotated token replacement.
   */
  async revokeRefreshToken(id: string, replacedById?: string): Promise<RefreshToken> {
    return this.prisma.refreshToken.update({
      where: { id },
      data: {
        revokedAt: new Date(),
        ...(replacedById && { replacedById }),
      },
    });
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

  /**
   * Creates an immutable audit log entry for administrative authentication activities.
   */
  async createAdminAuditLog(data: Prisma.AdminAuditLogCreateInput): Promise<AdminAuditLog> {
    return this.prisma.adminAuditLog.create({ data });
  }
}
