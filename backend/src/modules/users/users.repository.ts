import type { AppLanguage } from '../../common/utils/language.js';
import type {
  Address,
  Area,
  City,
  Prisma,
  User,
  UserProfile,
} from '../../generated/prisma/client.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { Gender } from '../../generated/prisma/enums.js';
import { eraseBehaviourUnlessAdult } from '../skin-profile/activity-permission.js';
import { eraseSkinData, lockCustomer } from '../skin-profile/skin-data-erasure.js';

export type UserWithProfileAndArea = User & {
  profile: (UserProfile & { preferredArea?: (Area & { city?: City | null }) | null }) | null;
};

export type AddressWithArea = Address & {
  area: Area & { city?: City | null };
};

export interface UpdateUserProfilePayload {
  fullName?: string;
  email?: string | null;
  profile?: {
    avatarUrl?: string | null;
    gender?: Gender | null;
    dateOfBirth?: Date | null;
    preferredAreaId?: string | null;
    preferredLanguage?: AppLanguage;
  };
}

/** Replacement identity written on a deleted account (the row stays because orders reference it). */
export interface AnonymizedIdentity {
  fullName: string;
  phoneE164: string;
  passwordHash: string;
}

export interface AccountDeletionSummary {
  refreshTokensRemoved: number;
  deviceTokensRemoved: number;
  addressesRemoved: number;
  notificationsRemoved: number;
}

/** Callbacks run inside the deletion transaction (account-deletion workflow). Absent: behaviour is unchanged. */
export interface AccountDeletionHooks {
  /** After the account row is claimed and before anything is removed; throw to abort and roll back. */
  afterClaim?: (tx: Prisma.TransactionClient) => Promise<void>;
  /** After all personal data is removed; used to record the request as completed atomically. */
  beforeCommit?: (tx: Prisma.TransactionClient) => Promise<void>;
}

export class UsersRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Finds a user by ID with attached user profile and preferred area details.
   */
  async getUserById(id: string): Promise<UserWithProfileAndArea | null> {
    return this.prisma.user.findUnique({
      where: { id },
      include: {
        profile: {
          include: {
            preferredArea: {
              include: {
                city: true,
              },
            },
          },
        },
      },
    }) as Promise<UserWithProfileAndArea | null>;
  }

  /**
   * Finds a user's profile by userId.
   */
  async getUserProfile(userId: string): Promise<(UserProfile & { preferredArea?: (Area & { city?: City | null }) | null }) | null> {
    return this.prisma.userProfile.findUnique({
      where: { userId },
      include: {
        preferredArea: {
          include: {
            city: true,
          },
        },
      },
    }) as Promise<(UserProfile & { preferredArea?: (Area & { city?: City | null }) | null }) | null>;
  }

  /**
   * Finds a user by email to check for uniqueness conflicts.
   */
  async findUserByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({
      where: { email },
    });
  }

  /**
   * Updates user and userProfile in the database.
   */
  async updateUserProfile(
    userId: string,
    payload: UpdateUserProfilePayload,
  ): Promise<UserWithProfileAndArea> {
    const updateUserData: Prisma.UserUpdateInput = {};
    if (payload.fullName !== undefined) updateUserData.fullName = payload.fullName;
    if (payload.email !== undefined) updateUserData.email = payload.email;

    if (payload.profile) {
      updateUserData.profile = {
        upsert: {
          create: {
            avatarUrl: payload.profile.avatarUrl,
            gender: payload.profile.gender,
            dateOfBirth: payload.profile.dateOfBirth,
            preferredAreaId: payload.profile.preferredAreaId,
            preferredLanguage: payload.profile.preferredLanguage,
          },
          update: {
            avatarUrl: payload.profile.avatarUrl,
            gender: payload.profile.gender,
            dateOfBirth: payload.profile.dateOfBirth,
            preferredAreaId: payload.profile.preferredAreaId,
            preferredLanguage: payload.profile.preferredLanguage,
          },
        },
      };
    }

    const update = (db: PrismaClient | Prisma.TransactionClient) =>
      db.user.update({
        where: { id: userId },
        data: updateUserData,
        include: {
          profile: {
            include: {
              preferredArea: {
                include: {
                  city: true,
                },
              },
            },
          },
        },
      }) as Promise<UserWithProfileAndArea>;

    if (payload.profile?.dateOfBirth === undefined) return update(this.prisma);
    // The new date can say that the customer is under 18; what was recorded about them is then deleted.
    return this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, userId);
      const updated = await update(tx);
      await eraseBehaviourUnlessAdult(tx, userId);
      return updated;
    });
  }

  /**
   * Retrieves all addresses owned by a user, ordered by isDefault DESC and createdAt DESC.
   */
  async getUserAddresses(userId: string): Promise<AddressWithArea[]> {
    return this.prisma.address.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
      include: {
        area: {
          include: {
            city: true,
          },
        },
      },
    }) as Promise<AddressWithArea[]>;
  }

  /**
   * Finds a specific address by its unique ID with area and city information.
   */
  async getAddressById(id: string): Promise<AddressWithArea | null> {
    return this.prisma.address.findUnique({
      where: { id },
      include: {
        area: {
          include: {
            city: true,
          },
        },
      },
    }) as Promise<AddressWithArea | null>;
  }

  /**
   * Creates a new address record.
   */
  async createAddress(data: Prisma.AddressUncheckedCreateInput): Promise<AddressWithArea> {
    return this.prisma.address.create({
      data,
      include: {
        area: {
          include: {
            city: true,
          },
        },
      },
    }) as Promise<AddressWithArea>;
  }

  /**
   * Updates an address record by ID.
   */
  async updateAddress(
    id: string,
    data: Prisma.AddressUncheckedUpdateInput,
  ): Promise<AddressWithArea> {
    return this.prisma.address.update({
      where: { id },
      data,
      include: {
        area: {
          include: {
            city: true,
          },
        },
      },
    }) as Promise<AddressWithArea>;
  }

  /**
   * Deletes an address by its ID.
   */
  async deleteAddress(id: string): Promise<Address> {
    return this.prisma.address.delete({
      where: { id },
    });
  }

  /**
   * Unsets the default flag on all addresses belonging to the user.
   */
  async clearDefaultAddresses(userId: string, exceptAddressId?: string): Promise<Prisma.BatchPayload> {
    return this.prisma.address.updateMany({
      where: {
        userId,
        ...(exceptAddressId ? { id: { not: exceptAddressId } } : {}),
        isDefault: true,
      },
      data: {
        isDefault: false,
      },
    });
  }

  /**
   * Sets a specific address as default while clearing default flags on all other user addresses.
   */
  async setDefaultAddress(userId: string, addressId: string): Promise<AddressWithArea> {
    await this.clearDefaultAddresses(userId, addressId);

    return this.prisma.address.update({
      where: { id: addressId },
      data: { isDefault: true },
      include: {
        area: {
          include: {
            city: true,
          },
        },
      },
    }) as Promise<AddressWithArea>;
  }

  /**
   * Counts the total number of addresses owned by a user.
   */
  async countUserAddresses(userId: string): Promise<number> {
    return this.prisma.address.count({
      where: { userId },
    });
  }

  /**
   * Finds the most recently created address for a user.
   */
  async findFirstUserAddress(userId: string): Promise<AddressWithArea | null> {
    return this.prisma.address.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: {
        area: {
          include: {
            city: true,
          },
        },
      },
    }) as Promise<AddressWithArea | null>;
  }

  /**
   * Active cities with their active, deliverable areas, in display order.
   */
  async getDeliveryAreas(): Promise<{ id: string; name: string; areas: { id: string; name: string }[] }[]> {
    return this.prisma.city.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: {
        id: true,
        name: true,
        areas: {
          where: { isActive: true, isDeliverable: true },
          orderBy: { name: 'asc' },
          select: { id: true, name: true },
        },
      },
    });
  }

  /** Name lookups follow the column collation, so they ignore letter case. */
  async findCityByName(name: string): Promise<City | null> {
    return this.prisma.city.findUnique({ where: { name } });
  }

  async createCity(data: { id: string; name: string; sortOrder: number }): Promise<City> {
    return this.prisma.city.create({ data });
  }

  async findAreaByName(cityId: string, name: string): Promise<(Area & { city?: City | null }) | null> {
    return this.prisma.area.findUnique({ where: { cityId_name: { cityId, name } }, include: { city: true } });
  }

  async createArea(data: { id: string; cityId: string; name: string }): Promise<Area & { city?: City | null }> {
    return this.prisma.area.create({ data, include: { city: true } });
  }

  /**
   * Looks up an area by its ID including city relation.
   */
  async findAreaById(id: string): Promise<(Area & { city?: City | null }) | null> {
    return this.prisma.area.findUnique({
      where: { id },
      include: {
        city: true,
      },
    });
  }

  /**
   * Deletes a customer's account in one transaction: the user row is anonymized and marked deleted (it cannot be removed
   * while orders, coupon redemptions and loyalty records reference it), every session and device token is removed, and
   * the personal data that nothing else depends on is deleted. Orders keep their own customer/delivery snapshots.
   * Returns null when the account was already deleted (nothing is changed again).
   */
  async deleteAccount(
    userId: string,
    originalPhoneE164: string,
    identity: AnonymizedIdentity,
    deletedAt: Date,
    hooks: AccountDeletionHooks = {},
  ): Promise<AccountDeletionSummary | null> {
    return this.prisma.$transaction(async (tx) => {
      // Claims the deletion: a concurrent or repeated request finds deletedAt already set and changes nothing.
      const claimed = await tx.user.updateMany({
        where: { id: userId, deletedAt: null },
        data: {
          fullName: identity.fullName,
          phoneE164: identity.phoneE164,
          phoneCountryCode: '',
          phoneNumber: '',
          email: null,
          passwordHash: identity.passwordHash,
          phoneVerifiedAt: null,
          lastLoginAt: null,
          deletedAt,
        },
      });
      if (claimed.count === 0) return null;

      // Runs inside the transaction, after the user row is locked: a hook that throws rolls the whole deletion back.
      await hooks.afterClaim?.(tx);

      // Biometric sign-in keys first (their challenges cascade): this locks them in the same order as a biometric
      // sign-in (user row, then credential), so a sign-in racing the deletion either finishes first or finds nothing.
      await tx.biometricCredential.deleteMany({ where: { userId } });
      // Sessions: every refresh token goes, so no device can obtain a new access token.
      const refreshTokens = await tx.refreshToken.deleteMany({ where: { userId } });
      const deviceTokens = await tx.deviceToken.deleteMany({ where: { userId } });
      await tx.otpVerification.deleteMany({ where: { OR: [{ userId }, { phoneE164: originalPhoneE164 }] } });

      // Personal data with no business/legal retention need. Order deliveries keep their address snapshot.
      const addresses = await tx.address.deleteMany({ where: { userId } });
      await tx.userProfile.deleteMany({ where: { userId } });
      await tx.cart.deleteMany({ where: { userId } });
      await tx.wishlistItem.deleteMany({ where: { userId } });
      const notifications = await tx.notification.deleteMany({ where: { userId } });
      await eraseSkinData(tx, userId);
      await tx.skinPersonalizationConsent.deleteMany({ where: { userId } });

      await hooks.beforeCommit?.(tx);

      return {
        refreshTokensRemoved: refreshTokens.count,
        deviceTokensRemoved: deviceTokens.count,
        addressesRemoved: addresses.count,
        notificationsRemoved: notifications.count,
      };
    });
  }
}
