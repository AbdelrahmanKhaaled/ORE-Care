import { z } from 'zod';

import { AgeRange, CurrentRoutine, FragrancePreference, OwnedProductUsage, ProductPreference, RoutineComplexity, SkinSensitivity } from '../../generated/prisma/enums.js';
import { QUESTIONS } from '../skin-questionnaire/questionnaire.catalogue.js';

const uuid = z.uuid({ message: 'Must be a valid ID' });
const unique = <T>(values: T[]) => new Set(values).size === values.length;
export const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time such as 07:30');
export const timezone = z
  .string()
  .max(64)
  .refine((value) => {
    if (!/^[A-Za-z]/.test(value)) return false;
    try {
      new Intl.DateTimeFormat('en', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, 'Unknown time zone');

/**
 * Answers by question key. A key that is left out keeps its stored answer; null clears an optional one. Unknown keys and
 * free text are refused. Whether an answer is allowed in the submitted questionnaire version is checked when merging.
 */
const answersSchema = z.strictObject({
  ageRange: z.enum(AgeRange).optional(),
  skinType: z.union([z.literal('NOT_SURE'), uuid], { message: 'Choose a skin type or NOT_SURE' }).optional(),
  sensitivity: z.enum(SkinSensitivity).optional(),
  concerns: z
    .array(z.union([z.literal('NONE'), uuid]))
    .min(1, 'Choose at least one, or NONE')
    .max(QUESTIONS.concerns.maxSelections)
    .refine(unique, 'Choose each option once')
    .refine((ids) => ids.length === 1 || !ids.includes('NONE'), 'NONE cannot be combined with other choices')
    .optional(),
  goals: z.array(uuid).max(QUESTIONS.goals.maxSelections).refine(unique, 'Choose each option once').nullable().optional(),
  allergies: z
    .strictObject({
      selection: z.array(z.enum(QUESTIONS.allergies.options)).min(1, 'Choose an answer').refine(unique, 'Choose each option once'),
      ingredientIds: z.array(uuid).max(QUESTIONS.allergies.maxSelections).refine(unique, 'Choose each ingredient once').default([]),
    })
    .superRefine(({ selection, ingredientIds }, ctx) => {
      if (selection.length > 1 && (selection.includes('NONE') || selection.includes('NOT_SURE'))) {
        ctx.addIssue({ code: 'custom', path: ['selection'], message: 'NONE and NOT_SURE cannot be combined with other choices' });
      }
      if (selection.includes('KNOWN') !== ingredientIds.length > 0) {
        ctx.addIssue({ code: 'custom', path: ['ingredientIds'], message: 'Choose the ingredients you are allergic to' });
      }
    })
    .optional(),
  currentRoutine: z.enum(CurrentRoutine).nullable().optional(),
  routineComplexity: z.enum(RoutineComplexity).nullable().optional(),
  textures: z
    .array(z.enum(QUESTIONS.textures.options))
    .refine(unique, 'Choose each option once')
    .refine((codes) => codes.length <= 1 || !codes.includes('NO_PREFERENCE'), 'NO_PREFERENCE cannot be combined with other choices')
    .nullable()
    .optional(),
  fragrance: z.enum(FragrancePreference).nullable().optional(),
  productPreference: z.enum(ProductPreference).nullable().optional(),
  budget: z
    .number()
    .min(QUESTIONS.budget.min)
    .max(QUESTIONS.budget.max)
    .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, 'No more than two decimals')
    .nullable()
    .optional(),
  morningTime: time.nullable().optional(),
  eveningTime: time.nullable().optional(),
  timezone: timezone.nullable().optional(),
});

export const submitAnswersSchema = z.strictObject({
  questionnaireVersion: z.number().int().min(1),
  /** The profile version the customer was looking at; 0 when there was no profile. */
  expectedProfileVersion: z.number().int().min(0),
  noticeVersion: z.string().min(1).max(50),
  answers: answersSchema,
});

export const ingredientSearchSchema = z.object({ search: z.string().trim().min(2, 'Type at least 2 characters').max(100) });
export const ownedProductParamSchema = z.object({ productId: uuid });
export const ownedProductSchema = z.strictObject({ usage: z.enum(OwnedProductUsage).default('IN_USE') });
export const personalizationSchema = z.strictObject({ granted: z.boolean(), noticeVersion: z.string().min(1).max(50) });

export type SubmittedAnswers = z.infer<typeof answersSchema>;
export type SubmitAnswersInput = z.infer<typeof submitAnswersSchema>;
export type OwnedProductInput = z.infer<typeof ownedProductSchema>;
export type PersonalizationInput = z.infer<typeof personalizationSchema>;
