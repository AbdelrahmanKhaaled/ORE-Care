import crypto from 'node:crypto';

import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { DevicePlatform } from '../../generated/prisma/enums.js';

export type DeviceTokensDbClient = PrismaClient | Prisma.TransactionClient;

/** The unique key of a token row (the column collation is case-insensitive, FCM tokens are not). */
export function hashDeviceToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

const deviceTokenSelect = {
  id: true,
  userId: true,
  platform: true,
  lastSeenAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.DeviceTokenSelect;

export type DeviceTokenRecord = Prisma.DeviceTokenGetPayload<{ select: typeof deviceTokenSelect }>;

export interface PushTarget {
  userId: string;
  token: string;
  platform: DevicePlatform;
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code: unknown }).code === 'P2002';
}

/** Storage of FCM device tokens. Tokens are push addresses only and are never used to authenticate anyone. */
export class DeviceTokensRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Stores the token for the user. The token is unique: registering it again refreshes the row, and registering it
   * from another account moves it, so the previous account stops receiving pushes on that device.
   */
  async register(input: PushTarget): Promise<{ record: DeviceTokenRecord; created: boolean; previousUserId: string | null }> {
    const tokenHash = hashDeviceToken(input.token);
    const attempt = async () => {
      const existing = await this.prisma.deviceToken.findUnique({ where: { tokenHash }, select: { userId: true } });
      const record = await this.prisma.deviceToken.upsert({
        where: { tokenHash },
        create: { id: generateUuidV7(), userId: input.userId, tokenHash, token: input.token, platform: input.platform },
        update: { userId: input.userId, token: input.token, platform: input.platform, lastSeenAt: new Date() },
        select: deviceTokenSelect,
      });
      return {
        record,
        created: existing === null,
        previousUserId: existing && existing.userId !== input.userId ? existing.userId : null,
      };
    };
    try {
      return await attempt();
    } catch (error) {
      // Two concurrent first registrations of the same token: the loser retries as an update.
      if (!isUniqueConstraintError(error)) throw error;
      return attempt();
    }
  }

  /** Deletes the token only when it belongs to the user. Returns the number of rows removed (0 or 1). */
  async removeForUser(userId: string, token: string): Promise<number> {
    const result = await this.prisma.deviceToken.deleteMany({ where: { userId, tokenHash: hashDeviceToken(token) } });
    return result.count;
  }

  async removeAllForUser(userId: string, db: DeviceTokensDbClient = this.prisma): Promise<number> {
    const result = await db.deviceToken.deleteMany({ where: { userId } });
    return result.count;
  }

  /** Removes tokens FCM reported as invalid or unregistered, whoever owns them. */
  async removeTokens(tokens: string[]): Promise<number> {
    if (tokens.length === 0) return 0;
    const result = await this.prisma.deviceToken.deleteMany({ where: { tokenHash: { in: tokens.map(hashDeviceToken) } } });
    return result.count;
  }

  /** Push targets of the given users; deleted accounts never receive pushes. */
  async findTargetsForUsers(userIds: string[]): Promise<PushTarget[]> {
    if (userIds.length === 0) return [];
    return this.prisma.deviceToken.findMany({
      where: { userId: { in: userIds }, user: { deletedAt: null } },
      select: { userId: true, token: true, platform: true },
    });
  }

  /** One page of every registered target (ordered by id), for broadcasts. */
  async findTargetsPage(afterId: string | null, take: number): Promise<Array<PushTarget & { id: string }>> {
    return this.prisma.deviceToken.findMany({
      where: { user: { deletedAt: null }, ...(afterId && { id: { gt: afterId } }) },
      orderBy: { id: 'asc' },
      take,
      select: { id: true, userId: true, token: true, platform: true },
    });
  }
}
