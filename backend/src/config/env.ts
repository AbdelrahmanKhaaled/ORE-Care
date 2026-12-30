import { config as loadEnv } from 'dotenv';
import { z } from 'zod';

loadEnv({ quiet: true });

const booleanFromString = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    API_PREFIX: z
      .string()
      .regex(/^\/[a-z0-9/_-]*[a-z0-9]$/i, 'API_PREFIX must start with "/" and not end with "/"')
      .default('/api/v1'),
    CORS_ORIGINS: z
      .string()
      .default('http://localhost:3000')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
      ),

    DATABASE_URL: z
      .string()
      .min(1, 'DATABASE_URL is required')
      .refine((value) => value.startsWith('mysql://'), 'DATABASE_URL must be a mysql:// URL'),

    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
    JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters').optional(),
    JWT_REFRESH_EXPIRES_IN: z.string().default('30d'),

    SWAGGER_ENABLED: booleanFromString,

    /** true: POST /orders refuses requests without an Idempotency-Key header (enable once every client sends one). */
    ORDER_IDEMPOTENCY_REQUIRED: booleanFromString,

    /** Customer features that wait for the owner's release. Anything but "true" keeps them off (see modules/features). */
    SKIN_ROUTINE_ENABLED: booleanFromString,
    PERSONALIZED_RECOMMENDATIONS_ENABLED: booleanFromString,

    UPLOADS_DIR: z.string().trim().min(1).default('uploads'),
    PUBLIC_BASE_URL: z
      .string()
      .trim()
      .regex(/^https?:\/\/[^/\s]+$/, 'PUBLIC_BASE_URL must be an http(s) origin without a path or trailing slash')
      .optional(),

    OTP_PROVIDER: z.enum(['mock', 'whatsapp_cloud']).default('mock'),
    MOCK_OTP_CODE: z
      .string()
      .regex(/^\d{4,8}$/, 'MOCK_OTP_CODE must be 4-8 digits')
      .default('123456'),
    WHATSAPP_CLOUD_ACCESS_TOKEN: z.string().trim().optional(),
    WHATSAPP_CLOUD_PHONE_NUMBER_ID: z.string().trim().optional(),
    WHATSAPP_CLOUD_OTP_TEMPLATE: z.string().trim().min(1).default('otp_code'),
    WHATSAPP_CLOUD_TEMPLATE_LANGUAGE: z.string().trim().min(2).default('en'),
    WHATSAPP_CLOUD_API_VERSION: z
      .string()
      .regex(/^v\d+\.\d+$/, 'WHATSAPP_CLOUD_API_VERSION must look like v21.0')
      .default('v21.0'),
    OTP_RATE_LIMIT_ENABLED: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),

    /**
     * Path of the Firebase Admin service-account JSON used for push notifications (FCM). Relative paths are
     * resolved from the working directory, then from the repository root. Unset or empty = push disabled.
     * The file is a secret: keep it outside Git (backend/.secrets/ is ignored).
     */
    FIREBASE_SERVICE_ACCOUNT_PATH: z
      .string()
      .trim()
      .optional()
      .transform((value) => value || undefined),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && !env.OTP_RATE_LIMIT_ENABLED) {
      ctx.addIssue({
        code: 'custom',
        path: ['OTP_RATE_LIMIT_ENABLED'],
        message: 'OTP rate limiting cannot be disabled in production',
      });
    }
    if (env.NODE_ENV === 'production' && env.OTP_PROVIDER === 'mock') {
      ctx.addIssue({
        code: 'custom',
        path: ['OTP_PROVIDER'],
        message: 'The mock OTP provider is development-only and cannot run in production',
      });
    }
    if (env.OTP_PROVIDER === 'whatsapp_cloud') {
      for (const key of ['WHATSAPP_CLOUD_ACCESS_TOKEN', 'WHATSAPP_CLOUD_PHONE_NUMBER_ID'] as const) {
        if (!env[key]) {
          ctx.addIssue({ code: 'custom', path: [key], message: `${key} is required when OTP_PROVIDER=whatsapp_cloud` });
        }
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }

  return result.data;
}

export const env: Env = parseEnv(process.env);
