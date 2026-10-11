import type { OtpChannel, UserRole, UserStatus } from '../../generated/prisma/enums.js';

export interface AuthUserDto {
  id: string;
  fullName: string;
  phoneE164: string;
  email: string | null;
  role: UserRole;
  status: UserStatus;
  avatarUrl?: string | null;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface AuthResponseData {
  user: AuthUserDto;
  tokens: AuthTokens;
  isNewUser?: boolean;
}

export interface RequestOtpResponseData {
  phoneE164: string;
  channel: OtpChannel;
  expiresInSeconds: number;
  /** Only present with the mock OTP provider outside production. */
  mockOtp?: string;
}

export interface OtpProviderSettings {
  /** `OTP_PROVIDER`; only `mock` uses the fixed code and echoes it back. */
  provider: string;
  mockCode: string;
  nodeEnv: string;
}

/** Sign-up details parked on the REGISTRATION code until the phone is proven. */
export interface PendingRegistration {
  fullName: string;
  passwordHash: string;
  countryCode: string;
  nationalNumber: string;
  termsAcceptedAt: string;
}

export interface RegisterRequestOtpInput {
  fullName: string;
  phone: string;
  password: string;
  acceptTerms: true;
}

export interface VerifyOtpInput {
  phone: string;
  otpCode: string;
}

export interface CustomerLoginInput {
  phone: string;
  password: string;
}

export interface ForgotPasswordInput {
  phone: string;
}

export interface ResetPasswordInput {
  phone: string;
  otpCode: string;
  password: string;
}

export interface AdminLoginInput {
  email: string;
  password: string;
}

export interface RefreshTokenInput {
  refreshToken: string;
}

export interface RequestMetadata {
  ipAddress?: string;
  userAgent?: string;
}
