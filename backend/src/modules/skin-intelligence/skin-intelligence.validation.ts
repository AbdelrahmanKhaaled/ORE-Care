import { z } from 'zod';

import { productListQuerySchema } from '../admin/admin.validation.js';
import { SECTIONS } from '../recommendations/recommendation-settings.js';

export const MAX_RANGE_DAYS = 366;
const DAY = 24 * 60 * 60_000;

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be a date like 2027-01-31')
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value), 'Must be an existing date');

const range = {
  /** First and last day, both included, in UTC. */
  from: date.optional(),
  to: date.optional(),
  interval: z.enum(['day', 'week']).optional(),
};
const daysIn = ({ from, to }: { from?: string | undefined; to?: string | undefined }) => (from && to ? (Date.parse(to) - Date.parse(from)) / DAY + 1 : 1);
const together = <T extends { from?: string | undefined; to?: string | undefined }>(schema: z.ZodType<T>) =>
  schema
    .refine((value) => (value.from === undefined) === (value.to === undefined), { path: ['to'], message: 'Send both dates or neither' })
    .refine((value) => daysIn(value) >= 1, { path: ['from'], message: 'From must be before or equal to To' })
    .refine((value) => daysIn(value) <= MAX_RANGE_DAYS, { path: ['from'], message: `No more than ${MAX_RANGE_DAYS} days` });

export const rangeQuerySchema = together(z.object(range));
export const productPerformanceQuerySchema = together(
  z.object({
    ...range,
    section: z.enum(SECTIONS).optional(),
    sort: z.enum(['impressions', 'clicks', 'cartAdds', 'purchases']).default('clicks'),
    page: z.coerce.number().int().min(1).max(500).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
);
export const jobListQuerySchema = z.object({
  type: z.enum(['RECOMMENDATION_REFRESH', 'ROUTINE_REMINDER']).optional(),
  status: z.enum(['PENDING', 'PROCESSING', 'SUCCEEDED', 'DEAD', 'CANCELLED']).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const jobIdSchema = z.object({ id: z.uuid({ message: 'Must be a valid ID' }) });
export const catalogueExportQuerySchema = productListQuerySchema.omit({ page: true, limit: true });

export type RangeQuery = z.infer<typeof rangeQuerySchema>;
export type ProductPerformanceQuery = z.infer<typeof productPerformanceQuerySchema>;
export type JobListQuery = z.infer<typeof jobListQuerySchema>;
export type CatalogueExportQuery = z.infer<typeof catalogueExportQuerySchema>;
