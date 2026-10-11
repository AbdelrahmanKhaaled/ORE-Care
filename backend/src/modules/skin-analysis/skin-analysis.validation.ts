import { z } from 'zod';

export const MAX_IMAGE_URL_LENGTH = 2048;

/** Without an image, the analysis runs on the user's skin questionnaire alone. */
export const createAnalysisSchema = z.object({
  imageUrl: z
    .string({ message: 'Image URL must be a string' })
    .trim()
    .max(MAX_IMAGE_URL_LENGTH, `Image URL cannot exceed ${MAX_IMAGE_URL_LENGTH} characters`)
    .pipe(z.url({ protocol: /^https?$/, message: 'Image URL must be a valid http(s) URL' }))
    .optional(),
});

export type CreateAnalysisBodyInput = z.infer<typeof createAnalysisSchema>;

export const analysisIdParamSchema = z.object({
  id: z
    .string({ message: 'Analysis ID is required' })
    .trim()
    .pipe(z.uuid({ message: 'Analysis ID must be a valid UUID' })),
});

export type AnalysisIdParamInput = z.infer<typeof analysisIdParamSchema>;

export const analysisListQuerySchema = z.object({
  page: z.coerce.number().int().min(1, 'Page must be at least 1').default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1, 'Limit must be at least 1')
    .max(100, 'Limit cannot exceed 100')
    .default(20),
});

export type AnalysisListQueryInput = z.infer<typeof analysisListQuerySchema>;
