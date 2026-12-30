import { z } from 'zod';

import { AgeRange, ProductPreference } from '../../generated/prisma/enums.js';

export const MAX_CONCERN_SELECTIONS = 10;
export const MAX_GOAL_SELECTIONS = 10;

const uuid = (label: string) =>
  z
    .string({ message: `${label} must be a string` })
    .trim()
    .pipe(z.uuid({ message: `${label} must be a valid UUID` }));

const uniqueIdArray = (label: string, max: number) =>
  z
    .array(uuid(label), { message: `${label}s must be an array` })
    .max(max, `No more than ${max} ${label.toLowerCase()}s can be selected`)
    .refine((ids) => new Set(ids).size === ids.length, `${label}s must not contain duplicates`);

// The values this contract has always had. Newer ones exist only in the questionnaire.
const ageRangeValues = [AgeRange.AGE_18_25, AgeRange.AGE_25_35, AgeRange.AGE_35_PLUS] as const;
const productPreferenceValues = [ProductPreference.NATURAL, ProductPreference.PREMIUM, ProductPreference.SIMPLE_ROUTINE] as const;

const profileFields = {
  skinTypeId: uuid('Skin type ID'),
  concernIds: uniqueIdArray('Concern ID', MAX_CONCERN_SELECTIONS),
  beautyGoalIds: uniqueIdArray('Beauty goal ID', MAX_GOAL_SELECTIONS),
  ageRange: z.enum(ageRangeValues, { message: `Age range must be one of: ${ageRangeValues.join(', ')}` }),
  productPreference: z.enum(productPreferenceValues, {
    message: `Product preference must be one of: ${productPreferenceValues.join(', ')}`,
  }),
};

export const createSkinProfileSchema = z.object(profileFields);

export type CreateSkinProfileBodyInput = z.infer<typeof createSkinProfileSchema>;

export const updateSkinProfileSchema = z
  .object({
    skinTypeId: profileFields.skinTypeId.optional(),
    concernIds: profileFields.concernIds.optional(),
    beautyGoalIds: profileFields.beautyGoalIds.optional(),
    ageRange: profileFields.ageRange.optional(),
    productPreference: profileFields.productPreference.optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'At least one field must be provided for skin profile update',
  });

export type UpdateSkinProfileBodyInput = z.infer<typeof updateSkinProfileSchema>;
