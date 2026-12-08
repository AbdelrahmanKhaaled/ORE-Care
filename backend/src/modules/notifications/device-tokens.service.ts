import { logger } from '../../common/utils/logger.js';
import { DevicePlatform } from '../../generated/prisma/enums.js';
import type { DeviceTokenRecord, DeviceTokensRepository } from './device-tokens.repository.js';
import type { DevicePlatformInput, DeviceTokenResponse, RemoveDeviceTokenResponse } from './notifications.types.js';
import type { RegisterDeviceTokenInput } from './notifications.validation.js';

const TO_PLATFORM: Record<DevicePlatformInput, DevicePlatform> = {
  android: DevicePlatform.ANDROID,
  ios: DevicePlatform.IOS,
};

function toResponse(record: DeviceTokenRecord): DeviceTokenResponse {
  return {
    id: record.id,
    platform: record.platform === DevicePlatform.IOS ? 'ios' : 'android',
    registeredAt: record.createdAt,
    lastSeenAt: record.lastSeenAt,
  };
}

/** Registration of the signed-in user's push-notification devices. */
export class DeviceTokensService {
  constructor(private readonly deviceTokens: DeviceTokensRepository) {}

  /** Idempotent: the same token is stored once; a token registered by another account moves to this user. */
  async register(userId: string, input: RegisterDeviceTokenInput): Promise<DeviceTokenResponse> {
    const { record, previousUserId } = await this.deviceTokens.register({
      userId,
      token: input.token,
      platform: TO_PLATFORM[input.platform],
    });
    if (previousUserId) {
      logger.info(`Device token ${record.id} moved to user ${userId}; its previous account no longer receives pushes on it`);
    }
    return toResponse(record);
  }

  /** Removes the token only if it is registered to this user; another user's token is left untouched. */
  async remove(userId: string, token: string): Promise<RemoveDeviceTokenResponse> {
    return { removed: (await this.deviceTokens.removeForUser(userId, token)) > 0 };
  }
}
