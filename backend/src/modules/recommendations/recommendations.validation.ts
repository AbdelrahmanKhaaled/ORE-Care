import { z } from 'zod';

const slugField = (label: string) =>
  z
    .string({ message: `${label} must be a string` })
    .trim()
    .min(1, `${label} cannot be empty`)
    .max(120, `${label} cannot exceed 120 characters`)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, `${label} must be a valid slug`);

export const recommendationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1, 'Page must be at least 1').default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1, 'Limit must be at least 1')
    .max(50, 'Limit cannot exceed 50')
    .default(20),
  category: slugField('Category').optional(),
  brand: slugField('Brand').optional(),
});

export type RecommendationsQueryInput = z.infer<typeof recommendationsQuerySchema>;
