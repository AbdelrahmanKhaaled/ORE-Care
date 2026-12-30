import { z } from 'zod';

import { AgeRange, RoutineComplexity, SkinSensitivity } from '../../generated/prisma/enums.js';
import { time, timezone } from '../skin-profile/questionnaire-answers.validation.js';
import { MAX_STEPS_PER_PERIOD, REQUIREMENTS } from './routine-template.js';

const uuid = z.uuid({ message: 'Must be a valid ID' });
const unique = <T>(values: T[]) => new Set(values).size === values.length;
const expectedVersion = z.number({ message: 'expectedVersion is required' }).int().min(1);

export const routineIdSchema = z.object({ id: uuid });
export const routineStepSchema = z.object({ id: uuid, stepId: uuid });
export const routineListSchema = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(50).default(20) });

export const generateRoutineSchema = z.strictObject({ useOwnedProducts: z.boolean().default(true) });

/** STEP replaces this step only; SAME_PRODUCT also replaces the other step that uses the same product. */
export const replaceStepSchema = z.strictObject({ expectedVersion, productId: uuid, applyTo: z.enum(['STEP', 'SAME_PRODUCT']).default('STEP') });

export const scheduleSchema = z.strictObject({
  expectedVersion,
  morningTime: time.nullable(),
  eveningTime: time.nullable(),
  timezone: timezone.nullable(),
  remindersEnabled: z.boolean(),
  /** Days for products that are not used every day; 0 is Sunday. A step that is left out keeps its days. */
  steps: z
    .array(z.strictObject({ stepId: uuid, days: z.array(z.number().int().min(0).max(6)).max(7).refine(unique, 'The same day is listed twice') }))
    .max(MAX_STEPS_PER_PERIOD * 2)
    .refine((steps) => unique(steps.map((s) => s.stepId)), 'The same step is listed twice')
    .default([]),
});

export const versionSchema = z.strictObject({ expectedVersion });

export const addToCartSchema = z
  .strictObject({
    /** Only these steps. Without it, every step of `scope`. */
    stepIds: z.array(uuid).min(1, 'Choose at least one step').max(MAX_STEPS_PER_PERIOD * 2).optional(),
    scope: z.enum(['ALL', 'REQUIRED']).default('ALL'),
    /** Buy a product again although the customer has it. Only for steps they chose themselves. */
    includeOwned: z.boolean().default(false),
  })
  .refine((input) => !input.includeOwned || input.stepIds !== undefined, { path: ['includeOwned'], message: 'Choose the steps to buy again' });

// ---- administration ----

const text = (max: number) => z.string().trim().min(1, 'This text is required').max(max, `No more than ${max} characters`);
const optionalText = z.string().trim().max(500, 'No more than 500 characters').transform((value) => (value === '' ? null : value)).nullable();
const requirement = z.enum(REQUIREMENTS);
const period = z.strictObject({
  titleEn: text(100),
  titleAr: text(100),
  descriptionEn: optionalText,
  descriptionAr: optionalText,
  steps: z
    .array(
      z.strictObject({
        code: z.string().regex(/^[A-Z][A-Z0-9_]{0,49}$/, 'Invalid step'),
        basic: requirement,
        complete: requirement,
        generalCare: z.boolean(),
        descriptionEn: optionalText,
        descriptionAr: optionalText,
      }),
    )
    .max(20),
});
export const templateConfigSchema = z.strictObject({ morning: period, evening: period });
export const saveTemplateSchema = z.strictObject({ expectedVersion, config: templateConfigSchema, note: optionalText.optional() });
export const templateVersionSchema = z.object({ version: z.coerce.number().int().min(1) });

/** A made-up customer. No real customer can be named here, so a preview never reads anyone's answers. */
export const syntheticProfileSchema = z.strictObject({
  ageRange: z.enum(AgeRange).nullable(),
  skinTypeId: uuid.nullable(),
  sensitivity: z.enum(SkinSensitivity),
  concernIds: z.array(uuid).max(10).refine(unique, 'The same concern is listed twice').default([]),
  goalIds: z.array(uuid).max(10).refine(unique, 'The same goal is listed twice').default([]),
  allergyIngredientIds: z.array(uuid).max(50).refine(unique, 'The same ingredient is listed twice').default([]),
  complexity: z.enum(RoutineComplexity).default('BASIC'),
  budget: z.number().min(0).max(100_000).nullable().default(null),
  /** The customer is not sure about their allergies. Nothing may then be chosen for them. */
  allergiesUnknown: z.boolean().default(false),
  /** Whether they allowed the use of their answers. */
  personalization: z.enum(['GRANTED', 'DECLINED']).default('GRANTED'),
});
export const previewSchema = z.strictObject({ config: templateConfigSchema.optional(), profile: syntheticProfileSchema });

export type RoutineIdParam = z.infer<typeof routineIdSchema>;
export type RoutineStepParam = z.infer<typeof routineStepSchema>;
export type RoutineListQuery = z.infer<typeof routineListSchema>;
export type GenerateRoutineInput = z.infer<typeof generateRoutineSchema>;
export type ReplaceStepInput = z.infer<typeof replaceStepSchema>;
export type ScheduleInput = z.infer<typeof scheduleSchema>;
export type VersionInput = z.infer<typeof versionSchema>;
export type AddToCartInput = z.infer<typeof addToCartSchema>;
export type SaveTemplateInput = z.infer<typeof saveTemplateSchema>;
export type TemplateVersionParam = z.infer<typeof templateVersionSchema>;
export type PreviewInput = z.infer<typeof previewSchema>;
