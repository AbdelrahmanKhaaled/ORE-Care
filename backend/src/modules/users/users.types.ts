import type { AppLanguage } from '../../common/utils/language.js';
import type { Gender, UserRole, UserStatus } from '../../generated/prisma/enums.js';

export interface UserAreaSummary {
  id: string;
  name: string;
  cityId?: string;
  cityName?: string;
}

export interface UserProfileResponse {
  id: string;
  fullName: string;
  phoneE164: string;
  phoneCountryCode: string;
  phoneNumber: string;
  email: string | null;
  role: UserRole;
  status: UserStatus;
  phoneVerifiedAt: Date | string | null;
  avatarUrl: string | null;
  gender: Gender | null;
  dateOfBirth: string | null;
  preferredAreaId: string | null;
  /** App language for notifications ("en" when never set). */
  preferredLanguage: AppLanguage;
  preferredArea?: UserAreaSummary | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface AddressResponse {
  id: string;
  userId: string;
  areaId: string;
  label: string;
  recipientName: string;
  recipientPhone: string;
  street: string;
  building: string;
  floor: string | null;
  apartment: string | null;
  landmark: string | null;
  shortAddress: string | null;
  latitude: number | null;
  longitude: number | null;
  isDefault: boolean;
  area?: {
    id: string;
    name: string;
    cityId: string;
    cityName?: string;
    isDeliverable: boolean;
    deliveryFee: number | null;
  } | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface DeliveryCityResponse {
  id: string;
  name: string;
  areas: { id: string; name: string }[];
}

export interface UpdateProfileData {
  fullName?: string;
  email?: string | null;
  avatarUrl?: string | null;
  gender?: Gender | null;
  dateOfBirth?: string | null;
  preferredAreaId?: string | null;
}

export interface CreateAddressData {
  areaId: string;
  label?: string;
  recipientName: string;
  recipientPhone: string;
  street: string;
  building: string;
  floor?: string | null;
  apartment?: string | null;
  landmark?: string | null;
  shortAddress: string;
  latitude?: number | null;
  longitude?: number | null;
  isDefault?: boolean;
}

export interface UpdateAddressData {
  areaId?: string;
  label?: string;
  recipientName?: string;
  recipientPhone?: string;
  street?: string;
  building?: string;
  floor?: string | null;
  apartment?: string | null;
  landmark?: string | null;
  shortAddress?: string;
  latitude?: number | null;
  longitude?: number | null;
  isDefault?: boolean;
}

export interface AccountDeletionResponse {
  deleted: true;
  deletedAt: Date;
}
