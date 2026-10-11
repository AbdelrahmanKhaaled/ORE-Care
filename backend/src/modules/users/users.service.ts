import { AppError } from '../../common/errors/AppError.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type {
  AddressResponse,
  DeliveryCityResponse,
  UserProfileResponse,
} from './users.types.js';
import type {
  AddressWithArea,
  UsersRepository,
  UserWithProfileAndArea,
} from './users.repository.js';
import type {
  CreateAddressInput,
  UpdateAddressInput,
  UpdateProfileInput,
} from './users.validation.js';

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
      },
    });

    return this.toUserProfileResponse(updatedUser);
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
    const area = await this.usersRepository.findAreaById(input.areaId);

    if (!area) {
      throw AppError.badRequest('Selected delivery area does not exist');
    }

    if (!area.isActive || !area.isDeliverable) {
      throw AppError.badRequest('Selected area is currently not available for delivery');
    }

    const totalAddresses = await this.usersRepository.countUserAddresses(userId);
    const shouldBeDefault = input.isDefault || totalAddresses === 0;

    if (shouldBeDefault && totalAddresses > 0) {
      await this.usersRepository.clearDefaultAddresses(userId);
    }

    const addressId = generateUuidV7();

    const createdAddress = await this.usersRepository.createAddress({
      id: addressId,
      userId,
      areaId: input.areaId,
      label: input.label || 'Home',
      recipientName: input.recipientName,
      recipientPhone: input.recipientPhone,
      street: input.street,
      building: input.building,
      floor: input.floor ?? null,
      apartment: input.apartment ?? null,
      landmark: input.landmark ?? null,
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

    if (input.areaId && input.areaId !== existing.areaId) {
      const area = await this.usersRepository.findAreaById(input.areaId);
      if (!area) {
        throw AppError.badRequest('Selected delivery area does not exist');
      }
      if (!area.isActive || !area.isDeliverable) {
        throw AppError.badRequest('Selected area is currently not available for delivery');
      }
    }

    if (input.isDefault === true) {
      await this.usersRepository.clearDefaultAddresses(userId, addressId);
    }

    const updated = await this.usersRepository.updateAddress(addressId, {
      ...(input.areaId !== undefined && { areaId: input.areaId }),
      ...(input.label !== undefined && { label: input.label }),
      ...(input.recipientName !== undefined && { recipientName: input.recipientName }),
      ...(input.recipientPhone !== undefined && { recipientPhone: input.recipientPhone }),
      ...(input.street !== undefined && { street: input.street }),
      ...(input.building !== undefined && { building: input.building }),
      ...(input.floor !== undefined && { floor: input.floor }),
      ...(input.apartment !== undefined && { apartment: input.apartment }),
      ...(input.landmark !== undefined && { landmark: input.landmark }),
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
