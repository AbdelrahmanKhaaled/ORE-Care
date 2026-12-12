import crypto from 'node:crypto';

import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import { UserRole } from '../../generated/prisma/enums.js';
import { resolveLanguage } from '../../common/utils/language.js';
import type {
  AccountDeletionResponse,
  AddressResponse,
  DeliveryCityResponse,
  UserProfileResponse,
} from './users.types.js';
import type {
  AccountDeletionHooks,
  AddressWithArea,
  UsersRepository,
  UserWithProfileAndArea,
} from './users.repository.js';
import type {
  CreateAddressInput,
  UpdateAddressInput,
  UpdateProfileInput,
} from './users.validation.js';

/** Name shown wherever a deleted customer is still referenced (e.g. a review they wrote). */
export const DELETED_USER_NAME = 'Deleted user';

/**
 * Unique, non-dialable placeholder for the phone of a deleted account (fits VARCHAR(20)). It frees the real number,
 * which can then register a new account, and can never match a sign-in (sign-in numbers are E.164, starting with +).
 */
export function deletedPhonePlaceholder(userId: string): string {
  return `del:${crypto.createHash('sha256').update(userId).digest('hex').slice(0, 16)}`;
}

/** Cities customers add are listed after the ones an admin seeded. */
const CUSTOMER_CITY_SORT_ORDER = 1000;

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code: unknown }).code === 'P2002';
}

export class UsersService {
  constructor(private readonly usersRepository: UsersRepository) {}

  /**
   * Retrieves the current authenticated user's profile.
   */
  async getProfile(userId: string): Promise<UserProfileResponse> {
    const user = await this.usersRepository.getUserById(userId);

    if (!user || user.deletedAt !== null) {
      throw AppError.notFound('User not found');
    }

    return this.toUserProfileResponse(user);
  }

  /**
   * Updates profile data for the current authenticated user.
   */
  async updateProfile(userId: string, input: UpdateProfileInput): Promise<UserProfileResponse> {
    const user = await this.usersRepository.getUserById(userId);

    if (!user || user.deletedAt !== null) {
      throw AppError.notFound('User not found');
    }

    // Verify email uniqueness if email is being updated
    if (input.email !== undefined && input.email !== null && input.email !== user.email) {
      const existingUserWithEmail = await this.usersRepository.findUserByEmail(input.email);
      if (existingUserWithEmail && existingUserWithEmail.id !== userId) {
        throw AppError.conflict('Email address is already registered to another account');
      }
    }

    // Verify preferred area validity if provided
    if (input.preferredAreaId) {
      const area = await this.usersRepository.findAreaById(input.preferredAreaId);
      if (!area) {
        throw AppError.badRequest('Selected preferred area does not exist');
      }
      if (!area.isActive) {
        throw AppError.badRequest('Selected area is currently inactive');
      }
    }

    let parsedBirthDate: Date | null | undefined = undefined;
    if (input.dateOfBirth !== undefined) {
      parsedBirthDate = input.dateOfBirth ? new Date(input.dateOfBirth) : null;
    }

    const updatedUser = await this.usersRepository.updateUserProfile(userId, {
      fullName: input.fullName,
      email: input.email,
      profile: {
        avatarUrl: input.avatarUrl,
        gender: input.gender,
        dateOfBirth: parsedBirthDate,
        preferredAreaId: input.preferredAreaId,
        preferredLanguage: input.preferredLanguage,
      },
    });

    return this.toUserProfileResponse(updatedUser);
  }

  /**
   * Deletes the signed-in customer's account (DELETE /users/me, alias DELETE /auth/me). Idempotent.
   * Personal data is removed, the account row is anonymized, all sessions and push device tokens are removed;
   * orders and their financial/loyalty/coupon records are kept for business and legal retention.
   */
  async deleteAccount(userId: string, hooks?: AccountDeletionHooks): Promise<AccountDeletionResponse> {
    const user = await this.usersRepository.getUserById(userId);
    if (!user) {
      throw AppError.notFound('User not found');
    }
    if (user.deletedAt !== null) {
      return { deleted: true, deletedAt: user.deletedAt };
    }
    if (user.role !== UserRole.CUSTOMER) {
      throw AppError.forbidden('Administrator accounts cannot be deleted from the app.');
    }

    const deletedAt = new Date();
    const summary = await this.usersRepository.deleteAccount(
      userId,
      user.phoneE164,
      {
        fullName: DELETED_USER_NAME,
        phoneE164: deletedPhonePlaceholder(userId),
        // Not an scrypt hash, so no password can ever match it.
        passwordHash: `deleted:${crypto.randomBytes(16).toString('hex')}`,
      },
      deletedAt,
      hooks,
    );

    if (!summary) {
      // Deleted by a concurrent request between the read and the transaction.
      const current = await this.usersRepository.getUserById(userId);
      return { deleted: true, deletedAt: current?.deletedAt ?? deletedAt };
    }

    logger.info(
      `Account ${userId} deleted: ${summary.refreshTokensRemoved} session(s) and ${summary.deviceTokensRemoved} device token(s) removed`,
    );
    return { deleted: true, deletedAt };
  }

  /**
   * Retrieves all shipping addresses for the authenticated user.
   */
  async getAddresses(userId: string): Promise<AddressResponse[]> {
    const addresses = await this.usersRepository.getUserAddresses(userId);
    return addresses.map((addr) => this.toAddressResponse(addr));
  }

  /**
   * Cities and areas an address can be created in; cities without a deliverable area are omitted.
   */
  async getDeliveryAreas(): Promise<DeliveryCityResponse[]> {
    const cities = await this.usersRepository.getDeliveryAreas();
    return cities.filter((city) => city.areas.length > 0);
  }

  /**
   * Creates a new address for the authenticated user.
   */
  async createAddress(userId: string, input: CreateAddressInput): Promise<AddressResponse> {
    const areaId = await this.resolveAreaId(input);

    const totalAddresses = await this.usersRepository.countUserAddresses(userId);
    const shouldBeDefault = input.isDefault || totalAddresses === 0;

    if (shouldBeDefault && totalAddresses > 0) {
      await this.usersRepository.clearDefaultAddresses(userId);
    }

    const addressId = generateUuidV7();

    const createdAddress = await this.usersRepository.createAddress({
      id: addressId,
      userId,
      areaId,
      label: input.label || 'Home',
      recipientName: input.recipientName,
      recipientPhone: input.recipientPhone,
      street: input.street,
      building: input.building,
      floor: input.floor ?? null,
      apartment: input.apartment ?? null,
      landmark: input.landmark ?? null,
      shortAddress: input.shortAddress,
      latitude: input.latitude !== undefined && input.latitude !== null ? input.latitude : null,
      longitude: input.longitude !== undefined && input.longitude !== null ? input.longitude : null,
      isDefault: shouldBeDefault,
    });

    return this.toAddressResponse(createdAddress);
  }

  /**
   * Updates an existing address owned by the authenticated user.
   */
  async updateAddress(
    userId: string,
    addressId: string,
    input: UpdateAddressInput,
  ): Promise<AddressResponse> {
    const existing = await this.usersRepository.getAddressById(addressId);

    if (!existing) {
      throw AppError.notFound('Address not found');
    }

    if (existing.userId !== userId) {
      throw AppError.forbidden('You do not have permission to access or modify this address');
    }

    const placeChanged =
      input.cityName !== undefined || (input.areaId !== undefined && input.areaId !== existing.areaId);
    const areaId = placeChanged ? await this.resolveAreaId(input) : undefined;

    if (input.isDefault === true) {
      await this.usersRepository.clearDefaultAddresses(userId, addressId);
    }

    const updated = await this.usersRepository.updateAddress(addressId, {
      ...(areaId !== undefined && areaId !== existing.areaId && { areaId }),
      ...(input.label !== undefined && { label: input.label }),
      ...(input.recipientName !== undefined && { recipientName: input.recipientName }),
      ...(input.recipientPhone !== undefined && { recipientPhone: input.recipientPhone }),
      ...(input.street !== undefined && { street: input.street }),
      ...(input.building !== undefined && { building: input.building }),
      ...(input.floor !== undefined && { floor: input.floor }),
      ...(input.apartment !== undefined && { apartment: input.apartment }),
      ...(input.landmark !== undefined && { landmark: input.landmark }),
      ...(input.shortAddress !== undefined && { shortAddress: input.shortAddress }),
      ...(input.latitude !== undefined && { latitude: input.latitude }),
      ...(input.longitude !== undefined && { longitude: input.longitude }),
      ...(input.isDefault !== undefined && { isDefault: input.isDefault }),
    });

    return this.toAddressResponse(updated);
  }

  /**
   * Deletes an address owned by the authenticated user.
   */
  async deleteAddress(userId: string, addressId: string): Promise<{ id: string; message: string }> {
    const existing = await this.usersRepository.getAddressById(addressId);

    if (!existing) {
      throw AppError.notFound('Address not found');
    }

    if (existing.userId !== userId) {
      throw AppError.forbidden('You do not have permission to delete this address');
    }

    await this.usersRepository.deleteAddress(addressId);

    // If deleted address was default, promote latest remaining address to default
    if (existing.isDefault) {
      const fallback = await this.usersRepository.findFirstUserAddress(userId);
      if (fallback) {
        await this.usersRepository.setDefaultAddress(userId, fallback.id);
      }
    }

    return {
      id: addressId,
      message: 'Address deleted successfully',
    };
  }

  /**
   * Sets a specific address as the default address for the authenticated user.
   */
  async setDefaultAddress(userId: string, addressId: string): Promise<AddressResponse> {
    const existing = await this.usersRepository.getAddressById(addressId);

    if (!existing) {
      throw AppError.notFound('Address not found');
    }

    if (existing.userId !== userId) {
      throw AppError.forbidden('You do not have permission to modify this address');
    }

    const updated = await this.usersRepository.setDefaultAddress(userId, addressId);
    return this.toAddressResponse(updated);
  }

  /**
   * The area an address is saved in. Named places are matched to existing cities and areas
   * (ignoring letter case) and created when new, so customers in any country can type their own.
   * Places an admin has switched off stay unavailable.
   */
  private async resolveAreaId(input: { areaId?: string; cityName?: string; areaName?: string }): Promise<string> {
    const area =
      input.cityName !== undefined && input.areaName !== undefined
        ? await this.findOrCreateArea(input.cityName, input.areaName)
        : input.areaId !== undefined
          ? await this.usersRepository.findAreaById(input.areaId)
          : null;

    if (!area) {
      throw AppError.badRequest('Selected delivery area does not exist');
    }
    if (!area.isActive || !area.isDeliverable || area.city?.isActive === false) {
      throw AppError.badRequest('Selected area is currently not available for delivery');
    }
    return area.id;
  }

  private async findOrCreateArea(cityName: string, areaName: string) {
    const city =
      (await this.usersRepository.findCityByName(cityName)) ??
      (await this.createOrRefind(
        () => this.usersRepository.createCity({ id: generateUuidV7(), name: cityName, sortOrder: CUSTOMER_CITY_SORT_ORDER }),
        () => this.usersRepository.findCityByName(cityName),
      ));

    return (
      (await this.usersRepository.findAreaByName(city.id, areaName)) ??
      this.createOrRefind(
        () => this.usersRepository.createArea({ id: generateUuidV7(), cityId: city.id, name: areaName }),
        () => this.usersRepository.findAreaByName(city.id, areaName),
      )
    );
  }

  /** Another request may create the same place first; its row is then used instead. */
  private async createOrRefind<T>(create: () => Promise<T>, refind: () => Promise<T | null>): Promise<T> {
    try {
      return await create();
    } catch (error) {
      if (!isUniqueConstraintError(error)) throw error;
      const existing = await refind();
      if (!existing) throw error;
      return existing;
    }
  }

  /**
   * Formats database user record into sanitized response, eliminating sensitive hashes.
   */
  private toUserProfileResponse(user: UserWithProfileAndArea): UserProfileResponse {
    let formattedBirthDate: string | null = null;
    if (user.profile?.dateOfBirth) {
      formattedBirthDate = user.profile.dateOfBirth instanceof Date
        ? (user.profile.dateOfBirth.toISOString().split('T')[0] ?? null)
        : String(user.profile.dateOfBirth);
    }

    return {
      id: user.id,
      fullName: user.fullName,
      phoneE164: user.phoneE164,
      phoneCountryCode: user.phoneCountryCode,
      phoneNumber: user.phoneNumber,
      email: user.email,
      role: user.role,
      status: user.status,
      phoneVerifiedAt: user.phoneVerifiedAt,
      avatarUrl: user.profile?.avatarUrl ?? null,
      gender: user.profile?.gender ?? null,
      dateOfBirth: formattedBirthDate,
      preferredAreaId: user.profile?.preferredAreaId ?? null,
      preferredLanguage: resolveLanguage(user.profile?.preferredLanguage),
      preferredArea: user.profile?.preferredArea
        ? {
            id: user.profile.preferredArea.id,
            name: user.profile.preferredArea.name,
            cityId: user.profile.preferredArea.cityId,
            cityName: user.profile.preferredArea.city?.name,
          }
        : null,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  /**
   * Formats database address record into structured response.
   */
  private toAddressResponse(address: AddressWithArea): AddressResponse {
    return {
      id: address.id,
      userId: address.userId,
      areaId: address.areaId,
      label: address.label,
      recipientName: address.recipientName,
      recipientPhone: address.recipientPhone,
      street: address.street,
      building: address.building,
      floor: address.floor,
      apartment: address.apartment,
      landmark: address.landmark,
      shortAddress: address.shortAddress,
      latitude: address.latitude !== null ? Number(address.latitude) : null,
      longitude: address.longitude !== null ? Number(address.longitude) : null,
      isDefault: address.isDefault,
      area: address.area
        ? {
            id: address.area.id,
            name: address.area.name,
            cityId: address.area.cityId,
            cityName: address.area.city?.name,
            isDeliverable: address.area.isDeliverable,
            deliveryFee: address.area.deliveryFee !== null ? Number(address.area.deliveryFee) : null,
          }
        : null,
      createdAt: address.createdAt,
      updatedAt: address.updatedAt,
    };
  }
}
