import { z } from 'zod';

import { AppError } from '../../common/errors/AppError.js';

export interface NormalizedPhone {
  phoneE164: string;
  countryCode: string;
  nationalNumber: string;
}

/**
 * Normalizes input phone numbers to E.164 international standard.
 * Supports Egyptian national prefixes (010, 011, 012, 015) as well as full E.164 strings.
 */
export function normalizePhone(rawPhone: string): NormalizedPhone {
  const cleaned = rawPhone.trim().replace(/[\s\-\(\)]/g, '');

  // Case 1: Egyptian domestic mobile format (e.g. 01012345678)
  if (/^01[0125]\d{8}$/.test(cleaned)) {
    const nationalNumber = cleaned.slice(1); // 1012345678
    return {
      phoneE164: `+20${cleaned.slice(1)}`,
      countryCode: '+20',
      nationalNumber,
    };
  }

  // Case 2: Egyptian international without plus (e.g. 201012345678)
  if (/^201[0125]\d{8}$/.test(cleaned)) {
    return {
      phoneE164: `+${cleaned}`,
      countryCode: '+20',
      nationalNumber: cleaned.slice(2),
    };
  }

  // Case 3: International E.164 format with plus (e.g. +201012345678 or other country codes)
  if (/^\+[1-9]\d{6,14}$/.test(cleaned)) {
    // Basic country code extraction (e.g., +20 for Egypt or +1 for US/CA)
    let countryCode = '+20';
    let nationalNumber = cleaned.replace(/^\+20/, '');

    if (cleaned.startsWith('+20')) {
      countryCode = '+20';
      nationalNumber = cleaned.slice(3);
    } else {
      countryCode = cleaned.slice(0, 3);
      nationalNumber = cleaned.slice(3);
    }

    return {
      phoneE164: cleaned,
      countryCode,
      nationalNumber,
    };
  }

  throw AppError.badRequest(
    'Invalid phone number format. Please provide a valid phone number (e.g. 01012345678 or +201012345678)',
  );
}

export const requestOtpSchema = z.object({
  phone: z
    .string({ message: 'Phone number is required' })
    .min(8, 'Phone number must be at least 8 digits')
    .max(20, 'Phone number must not exceed 20 characters'),
  channel: z.enum(['WHATSAPP', 'SMS']).default('WHATSAPP'),
});

export const verifyOtpSchema = z.object({
  phone: z
    .string({ message: 'Phone number is required' })
    .min(8, 'Phone number must be at least 8 digits')
    .max(20, 'Phone number must not exceed 20 characters'),
  otpCode: z
    .string({ message: 'OTP code is required' })
    .regex(/^\d{4,8}$/, 'OTP code must be between 4 and 8 digits'),
});

export const adminLoginSchema = z.object({
  email: z
    .string({ message: 'Email is required' })
    .email('Please enter a valid email address'),
  password: z
    .string({ message: 'Password is required' })
    .min(1, 'Password is required'),
});

export const refreshTokenSchema = z.object({
  refreshToken: z
    .string({ message: 'Refresh token is required' })
    .min(1, 'Refresh token cannot be empty'),
});

export type RequestOtpBody = z.infer<typeof requestOtpSchema>;
export type VerifyOtpBody = z.infer<typeof verifyOtpSchema>;
export type AdminLoginBody = z.infer<typeof adminLoginSchema>;
export type RefreshTokenBody = z.infer<typeof refreshTokenSchema>;
