import type { OtpChannel, OtpPurpose, UserRole, UserStatus } from '../../generated/prisma/enums.js';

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
  mockOtp?: string;
}

export interface RequestOtpInput {
  phone: string;
  channel?: OtpChannel;
}

export interface VerifyOtpInput {
  phone: string;
  otpCode: string;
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
