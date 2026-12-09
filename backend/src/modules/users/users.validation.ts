import { z } from 'zod';

import { SUPPORTED_LANGUAGES } from '../../common/utils/language.js';

/** Saudi National Address short address (SPL): 4 letters followed by 4 digits, e.g. ABCD1234. */
export const SHORT_ADDRESS_PATTERN = /^[A-Z]{4}[0-9]{4}$/;

export const updateProfileSchema = z
  .object({
    fullName: z
      .string({ message: 'Full name must be a string' })
      .trim()
      .min(2, 'Full name must be at least 2 characters long')
      .max(120, 'Full name cannot exceed 120 characters')
      .optional(),
    email: z
      .string({ message: 'Email must be a string' })
      .trim()
      .email('Invalid email address format')
      .max(191, 'Email cannot exceed 191 characters')
      .nullable()
      .optional(),
    avatarUrl: z
      .string({ message: 'Avatar URL must be a string' })
      .trim()
      .url('Avatar URL must be a valid URL')
      .max(500, 'Avatar URL cannot exceed 500 characters')
      .nullable()
      .optional(),
    gender: z
      .enum(['FEMALE', 'MALE', 'PREFER_NOT_TO_SAY'])
      .nullable()
      .optional(),
    dateOfBirth: z
      .string({ message: 'Date of birth must be a date string' })
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date of birth must follow YYYY-MM-DD format')
      .nullable()
      .optional(),
    preferredAreaId: z
      .string({ message: 'Preferred area ID must be a string' })
      .trim()
      .min(1, 'Invalid preferred area ID')
      .nullable()
      .optional(),
    /** App language used for notifications. */
    preferredLanguage: z
      .string({ message: 'Preferred language must be a string' })
      .trim()
      .toLowerCase()
      .pipe(z.enum(SUPPORTED_LANGUAGES, { message: `Preferred language must be one of: ${SUPPORTED_LANGUAGES.join(', ')}` }))
      .optional(),
  })
  .refine((data) => Object.values(data).some((val) => val !== undefined), {
    message: 'At least one field must be provided for profile update',
  });

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

/** Free-typed place names: surrounding and repeated spaces are dropped. */
const placeName = (label: string) =>
  z
    .string({ message: `${label} must be a string` })
    .transform((value) => value.trim().replace(/\s+/g, ' '))
    .pipe(
      z
        .string()
        .min(2, `${label} must be at least 2 characters long`)
        .max(100, `${label} cannot exceed 100 characters`),
    );

/** An address points at a known area by `areaId`, or names its city and area so any place can be used. */
const addressPlaceFields = {
  areaId: z
    .string({ message: 'Area ID must be a string' })
    .trim()
    .min(1, 'Area ID cannot be empty')
    .optional(),
  cityName: placeName('City').optional(),
  areaName: placeName('Area').optional(),
};

function addPlaceIssues(
  data: { areaId?: string; cityName?: string; areaName?: string },
  ctx: z.RefinementCtx,
  required: boolean,
): void {
  const named = data.cityName !== undefined || data.areaName !== undefined;
  if (named) {
    if (data.cityName === undefined) ctx.addIssue({ code: 'custom', path: ['cityName'], message: 'City is required' });
    if (data.areaName === undefined) ctx.addIssue({ code: 'custom', path: ['areaName'], message: 'Area is required' });
  } else if (required && data.areaId === undefined) {
    ctx.addIssue({ code: 'custom', path: ['cityName'], message: 'City is required' });
    ctx.addIssue({ code: 'custom', path: ['areaName'], message: 'Area is required' });
  }
}

export const createAddressSchema = z.object({
  ...addressPlaceFields,
  label: z
    .string({ message: 'Label must be a string' })
    .trim()
    .max(50, 'Label cannot exceed 50 characters')
    .default('Home'),
  recipientName: z
    .string({ message: 'Recipient name is required' })
    .trim()
    .min(2, 'Recipient name must be at least 2 characters long')
    .max(120, 'Recipient name cannot exceed 120 characters'),
  recipientPhone: z
    .string({ message: 'Recipient phone is required' })
    .trim()
    .regex(/^(\+?[0-9\s\-()]{9,20})$/, 'Recipient phone must be a valid phone number'),
  street: z
    .string({ message: 'Street is required' })
    .trim()
    .min(2, 'Street must be at least 2 characters long')
    .max(150, 'Street cannot exceed 150 characters'),
  building: z
    .string({ message: 'Building is required' })
    .trim()
    .min(1, 'Building is required')
    .max(50, 'Building cannot exceed 50 characters'),
  floor: z
    .string({ message: 'Floor must be a string' })
    .trim()
    .max(20, 'Floor cannot exceed 20 characters')
    .nullable()
    .optional(),
  apartment: z
    .string({ message: 'Apartment must be a string' })
    .trim()
    .max(20, 'Apartment cannot exceed 20 characters')
    .nullable()
    .optional(),
  shortAddress: z
    .string({ message: 'Short address is required' })
    .trim()
    .transform((v) => v.toUpperCase())
    .pipe(z.string().regex(SHORT_ADDRESS_PATTERN, 'Short address must be 4 letters followed by 4 digits, e.g. ABCD1234')),
  landmark: z
    .string({ message: 'Landmark must be a string' })
    .trim()
    .max(255, 'Landmark cannot exceed 255 characters')
    .nullable()
    .optional(),
  latitude: z
    .number({ message: 'Latitude must be a number' })
    .min(-90, 'Latitude must be between -90 and 90')
    .max(90, 'Latitude must be between -90 and 90')
    .nullable()
    .optional(),
  longitude: z
    .number({ message: 'Longitude must be a number' })
    .min(-180, 'Longitude must be between -180 and 180')
    .max(180, 'Longitude must be between -180 and 180')
    .nullable()
    .optional(),
  isDefault: z
    .boolean({ message: 'isDefault must be a boolean' })
    .default(false),
}).superRefine((data, ctx) => addPlaceIssues(data, ctx, true));

export type CreateAddressInput = z.infer<typeof createAddressSchema>;

export const updateAddressSchema = z
  .object({
    ...addressPlaceFields,
    label: z
      .string({ message: 'Label must be a string' })
      .trim()
      .max(50, 'Label cannot exceed 50 characters')
      .optional(),
    recipientName: z
      .string({ message: 'Recipient name must be a string' })
      .trim()
      .min(2, 'Recipient name must be at least 2 characters long')
      .max(120, 'Recipient name cannot exceed 120 characters')
      .optional(),
    recipientPhone: z
      .string({ message: 'Recipient phone must be a string' })
      .trim()
      .regex(/^(\+?[0-9\s\-()]{9,20})$/, 'Recipient phone must be a valid phone number')
      .optional(),
    street: z
      .string({ message: 'Street must be a string' })
      .trim()
      .min(2, 'Street must be at least 2 characters long')
      .max(150, 'Street cannot exceed 150 characters')
      .optional(),
    building: z
      .string({ message: 'Building must be a string' })
      .trim()
      .min(1, 'Building is required')
      .max(50, 'Building cannot exceed 50 characters')
      .optional(),
    floor: z
      .string({ message: 'Floor must be a string' })
      .trim()
      .max(20, 'Floor cannot exceed 20 characters')
      .nullable()
      .optional(),
    apartment: z
      .string({ message: 'Apartment must be a string' })
      .trim()
      .max(20, 'Apartment cannot exceed 20 characters')
      .nullable()
      .optional(),
    shortAddress: z
      .string({ message: 'Short address is required' })
      .trim()
      .transform((v) => v.toUpperCase())
      .pipe(z.string().regex(SHORT_ADDRESS_PATTERN, 'Short address must be 4 letters followed by 4 digits, e.g. ABCD1234'))
      .optional(),
    landmark: z
      .string({ message: 'Landmark must be a string' })
      .trim()
      .max(255, 'Landmark cannot exceed 255 characters')
      .nullable()
      .optional(),
    latitude: z
      .number({ message: 'Latitude must be a number' })
      .min(-90, 'Latitude must be between -90 and 90')
      .max(90, 'Latitude must be between -90 and 90')
      .nullable()
      .optional(),
    longitude: z
      .number({ message: 'Longitude must be a number' })
      .min(-180, 'Longitude must be between -180 and 180')
      .max(180, 'Longitude must be between -180 and 180')
      .nullable()
      .optional(),
    isDefault: z
      .boolean({ message: 'isDefault must be a boolean' })
      .optional(),
  })
  .refine((data) => Object.values(data).some((val) => val !== undefined), {
    message: 'At least one field must be provided for address update',
  })
  .superRefine((data, ctx) => addPlaceIssues(data, ctx, false));

export type UpdateAddressInput = z.infer<typeof updateAddressSchema>;

export const addressIdParamSchema = z.object({
  id: z
    .string({ message: 'Address ID is required' })
    .trim()
    .min(1, 'Address ID cannot be empty'),
});

export type AddressIdParamInput = z.infer<typeof addressIdParamSchema>;
