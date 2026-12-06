import { z } from 'zod';

export const productListQuerySchema = z.object({
  page: z
    .string()
    .optional()
    .transform((val) => (val ? Math.max(1, parseInt(val, 10) || 1) : 1)),
  limit: z
    .string()
    .optional()
    .transform((val) => {
      if (!val) return 20;
      const parsed = parseInt(val, 10);
      if (isNaN(parsed) || parsed < 1) return 20;
      return Math.min(parsed, 100);
    }),
  search: z
    .string({ message: 'Search must be a string' })
    .trim()
    .max(100, 'Search query cannot exceed 100 characters')
    .optional(),
  category: z
    .string({ message: 'Category must be a string' })
    .trim()
    .max(120, 'Category slug cannot exceed 120 characters')
    .optional(),
  brand: z
    .string({ message: 'Brand must be a string' })
    .trim()
    .max(120, 'Brand slug cannot exceed 120 characters')
    .optional(),
  sort: z
    .enum(['newest', 'price_asc', 'price_desc', 'popularity', 'price-asc', 'price-desc'], {
      message: 'Invalid sort option. Allowed: newest, price_asc, price_desc, popularity',
    })
    .optional()
    .default('newest')
    .transform((val) => {
      if (val === 'price-asc') return 'price_asc';
      if (val === 'price-desc') return 'price_desc';
      return val;
    }),
});

export const flashDealsQuerySchema = productListQuerySchema.pick({ page: true, limit: true });
export type FlashDealsQueryInput = z.infer<typeof flashDealsQuerySchema>;

export type ProductListQueryInput = z.infer<typeof productListQuerySchema>;

export const slugParamSchema = z.object({
  slug: z
    .string({ message: 'Slug parameter is required' })
    .trim()
    .min(1, 'Slug cannot be empty')
    .max(220, 'Slug is too long')
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/i, 'Invalid slug format. Must contain alphanumeric characters separated by hyphens'),
});

export type SlugParamInput = z.infer<typeof slugParamSchema>;
