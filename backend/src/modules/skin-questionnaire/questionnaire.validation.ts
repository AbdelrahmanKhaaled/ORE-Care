import { z } from 'zod';

import { QUESTION_KEYS, SCREEN_KEYS, type QuestionKey } from './questionnaire.catalogue.js';

const text = (max: number) => z.string().trim().min(1, 'This text is required').max(max, `No more than ${max} characters`);
const optionalText = z
  .string()
  .trim()
  .max(500, 'No more than 500 characters')
  .transform((value) => (value === '' ? null : value))
  .nullable();
const texts = { titleEn: text(150), titleAr: text(150), descriptionEn: optionalText, descriptionAr: optionalText };
const code = z.string().regex(/^[A-Z][A-Z0-9_]{0,49}$/, 'Invalid answer code');
const questionKey = z.enum(QUESTION_KEYS as [QuestionKey, ...QuestionKey[]]);

/** Shape only; what may be combined is decided by `findConfigProblems`. Unknown keys are refused. */
export const questionnaireConfigSchema = z.strictObject({
  screens: z
    .array(
      z.strictObject({
        key: z.enum(SCREEN_KEYS),
        ...texts,
        questions: z
          .array(
            z.strictObject({
              key: questionKey,
              ...texts,
              isActive: z.boolean(),
              visibleWhen: z.strictObject({ question: questionKey, in: z.array(code).max(20) }).nullable(),
              options: z.array(z.strictObject({ code, isActive: z.boolean(), labelEn: text(100), labelAr: text(100) })).max(20),
            }),
          )
          .max(20),
      }),
    )
    .max(20),
});

const expectedRevision = z.number({ message: 'expectedRevision is required' }).int().min(0);
export const saveDraftSchema = z.strictObject({ expectedRevision, config: questionnaireConfigSchema });
export const draftRevisionSchema = z.strictObject({ expectedRevision });
export const versionParamSchema = z.object({ version: z.coerce.number().int().min(1) });

export type SaveDraftInput = z.infer<typeof saveDraftSchema>;
export type DraftRevisionInput = z.infer<typeof draftRevisionSchema>;
export type VersionParam = z.infer<typeof versionParamSchema>;
