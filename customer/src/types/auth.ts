/** Mirrors `AuthUserDto` (backend/src/modules/auth/auth.types.ts). */
export interface CustomerUser {
  id: string;
  fullName: string;
  phoneE164: string;
  email: string | null;
  role: "CUSTOMER";
  status: "ACTIVE" | "SUSPENDED";
  avatarUrl: string | null;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

/** What the same-origin auth routes hand to the browser: never the refresh token. */
export interface CustomerSession {
  user: CustomerUser;
  accessToken: string;
  isNewUser?: boolean;
}

export type OtpChannel = "WHATSAPP" | "SMS";

/** Mirrors `RequestOtpResponseData`. `mockOtp` only exists outside production. */
export interface RequestOtpResult {
  phoneE164: string;
  channel: OtpChannel;
  expiresInSeconds: number;
  mockOtp?: string;
}

/** Mirrors `UserProfileResponse` (backend/src/modules/users/users.types.ts). */
export interface CustomerProfile {
  id: string;
  fullName: string;
  phoneE164: string;
  phoneCountryCode: string;
  phoneNumber: string;
  email: string | null;
  role: string;
  status: string;
  phoneVerifiedAt: string | null;
  avatarUrl: string | null;
  gender: "FEMALE" | "MALE" | "PREFER_NOT_TO_SAY" | null;
  dateOfBirth: string | null;
  preferredAreaId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type Gender = NonNullable<CustomerProfile["gender"]>;

/** Body of `PATCH /users/me` for the fields customers edit here (`updateProfileSchema`). */
export interface ProfileUpdateInput {
  fullName?: string;
  email?: string | null;
  gender?: Gender | null;
  dateOfBirth?: string | null;
}
