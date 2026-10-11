import { z } from 'zod';

import { AppError } from '../../common/errors/AppError.js';

export interface NormalizedPhone {
  phoneE164: string;
  countryCode: string;
  nationalNumber: string;
}

/** Mobile ranges accepted at sign-up: Egypt and the six GCC states. */
export const SUPPORTED_PHONE_COUNTRIES = [
  { iso: 'EG', dialCode: '+20', mobile: /^1[0125]\d{8}$/ },
  { iso: 'SA', dialCode: '+966', mobile: /^5\d{8}$/ },
  { iso: 'AE', dialCode: '+971', mobile: /^5\d{8}$/ },
  { iso: 'KW', dialCode: '+965', mobile: /^[569]\d{7}$/ },
  { iso: 'QA', dialCode: '+974', mobile: /^[3567]\d{7}$/ },
  { iso: 'BH', dialCode: '+973', mobile: /^[36]\d{7}$/ },
  { iso: 'OM', dialCode: '+968', mobile: /^[79]\d{7}$/ },
] as const;

export const INVALID_PHONE_MESSAGE =
  'Enter a valid mobile number from Egypt or the Gulf (e.g. +201012345678 or +966501234567).';

/**
 * Normalizes a mobile number to E.164. Accepts `+<code>`, `00<code>` or `<code>` prefixes (a trunk 0
 * after the code is dropped) and the Egyptian local form `01XXXXXXXXX`.
 */
export function normalizePhone(rawPhone: string): NormalizedPhone {
  const cleaned = rawPhone.trim().replace(/[\s\-().]/g, '');

  if (/^01[0125]\d{8}$/.test(cleaned)) {
    const nationalNumber = cleaned.slice(1);
    return { phoneE164: `+20${nationalNumber}`, countryCode: '+20', nationalNumber };
  }

  const digits = cleaned.replace(/^(\+|00)/, '');
  if (/^\d+$/.test(digits)) {
    for (const country of SUPPORTED_PHONE_COUNTRIES) {
      const code = country.dialCode.slice(1);
      if (!digits.startsWith(code)) continue;
      const nationalNumber = digits.slice(code.length).replace(/^0/, '');
      if (country.mobile.test(nationalNumber)) {
        return { phoneE164: `${country.dialCode}${nationalNumber}`, countryCode: country.dialCode, nationalNumber };
      }
    }
  }

  throw AppError.badRequest(INVALID_PHONE_MESSAGE);
}

const phoneField = z
  .string({ message: 'Phone number is required' })
  .trim()
  .min(8, 'Phone number must be at least 8 digits')
  .max(20, 'Phone number must not exceed 20 characters');

const otpCodeField = z
  .string({ message: 'Verification code is required' })
  .trim()
  .regex(/^\d{4,8}$/, 'Verification code must be between 4 and 8 digits');

/** Customer passwords: 8-64 characters with at least one letter and one number. */
export const passwordField = z
  .string({ message: 'Password is required' })
  .min(8, 'Password must be at least 8 characters')
  .max(64, 'Password must not exceed 64 characters')
  .regex(/\p{L}/u, 'Password must include at least one letter')
  .regex(/\d/, 'Password must include at least one number');

export const registerRequestOtpSchema = z.object({
  fullName: z
    .string({ message: 'Full name is required' })
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(120, 'Full name must not exceed 120 characters'),
  phone: phoneField,
  password: passwordField,
  acceptTerms: z.literal(true, { message: 'You must accept the terms and privacy policy' }),
});

export const registerResendSchema = z.object({
  phone: phoneField,
});

export const registerVerifySchema = z.object({
  phone: phoneField,
  otpCode: otpCodeField,
});

export const customerLoginSchema = z.object({
  phone: phoneField,
  password: z.string({ message: 'Password is required' }).min(1, 'Password is required').max(128),
});

export const forgotPasswordSchema = z.object({
  phone: phoneField,
});

export const resetPasswordSchema = z.object({
  phone: phoneField,
  otpCode: otpCodeField,
  password: passwordField,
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

export type RegisterRequestOtpBody = z.infer<typeof registerRequestOtpSchema>;
export type RegisterResendBody = z.infer<typeof registerResendSchema>;
export type RegisterVerifyBody = z.infer<typeof registerVerifySchema>;
export type CustomerLoginBody = z.infer<typeof customerLoginSchema>;
export type ForgotPasswordBody = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordBody = z.infer<typeof resetPasswordSchema>;
export type AdminLoginBody = z.infer<typeof adminLoginSchema>;
export type RefreshTokenBody = z.infer<typeof refreshTokenSchema>;
