import { z } from 'zod';

export const healthQuerySchema = z
  .object({
    checks: z
      .enum(['true', 'false'], { message: 'checks must be "true" or "false"' })
      .default('false')
      .transform((value) => value === 'true'),
  })
  .strict();

export type HealthQuery = z.infer<typeof healthQuerySchema>;
