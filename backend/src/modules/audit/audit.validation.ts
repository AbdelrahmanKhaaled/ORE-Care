import { z } from 'zod';

const upperCode = (field: string, max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[A-Z][A-Z0-9_]*$/, `${field} must be an uppercase code`)
    .optional();

export const auditListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1, 'Page must be at least 1').default(1),
    limit: z.coerce.number().int().min(1, 'Limit must be at least 1').max(100, 'Limit cannot exceed 100').default(20),
    search: z
      .string()
      .trim()
      .max(100, 'Search cannot exceed 100 characters')
      .optional()
      .transform((value) => value || undefined),
    module: upperCode('module', 50),
    /** Everything that belongs to one part of the dashboard, whatever module it was recorded under. */
    area: z.enum(['SKIN_INTELLIGENCE']).optional(),
    action: upperCode('action', 100),
    actor: z.uuid({ message: 'actor must be a valid user ID' }).optional(),
    from: z.coerce.date({ message: 'From must be a valid date' }).optional(),
    to: z.coerce.date({ message: 'To must be a valid date' }).optional(),
  })
  .refine((data) => !data.from || !data.to || data.from <= data.to, {
    message: 'From must be before or equal to To',
    path: ['from'],
  });

export const auditIdParamSchema = z.object({
  id: z
    .string({ message: 'Audit log ID is required' })
    .trim()
    .pipe(z.uuid({ message: 'Audit log ID must be a valid UUID' })),
});

export type AuditListQueryInput = z.infer<typeof auditListQuerySchema>;
export type AuditIdParamInput = z.infer<typeof auditIdParamSchema>;
