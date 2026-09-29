import { z } from 'zod';

const permissionCode = z
  .string({ message: 'Permission code must be a string' })
  .trim()
  .min(1, 'Permission code cannot be empty')
  .max(80, 'Permission code cannot exceed 80 characters')
  .regex(/^[A-Z][A-Z0-9_]*$/, 'Permission code must be uppercase letters, numbers and underscores');

const permissionCodes = z
  .array(permissionCode, { message: 'permissions must be an array of permission codes' })
  .max(100, 'No more than 100 permissions can be assigned at once')
  .refine((codes) => new Set(codes).size === codes.length, 'permissions must not contain duplicates');

export const createAdminSchema = z.object({
  fullName: z
    .string({ message: 'Full name is required' })
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(120, 'Full name cannot exceed 120 characters'),
  email: z
    .string({ message: 'Email is required' })
    .trim()
    .email('Please enter a valid email address')
    .max(191, 'Email cannot exceed 191 characters'),
  password: z
    .string({ message: 'Password is required' })
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password cannot exceed 128 characters'),
  phone: z
    .string({ message: 'Phone is required' })
    .trim()
    .min(8, 'Phone number must be at least 8 characters')
    .max(20, 'Phone number cannot exceed 20 characters'),
  permissions: permissionCodes,
});

export const updateAdminPermissionsSchema = z.object({
  permissions: permissionCodes,
});

export const auditListQuerySchema = z.object({
  page: z.coerce.number().int().min(1, 'Page must be at least 1').default(1),
  limit: z.coerce.number().int().min(1, 'Limit must be at least 1').max(100, 'Limit cannot exceed 100').default(20),
  module: z
    .string()
    .trim()
    .min(1)
    .max(50)
    .regex(/^[A-Z][A-Z0-9_]*$/, 'module must be an uppercase code')
    .optional(),
  action: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[A-Z][A-Z0-9_]*$/, 'action must be an uppercase code')
    .optional(),
});

export type CreateAdminBodyInput = z.infer<typeof createAdminSchema>;
export type UpdateAdminPermissionsBodyInput = z.infer<typeof updateAdminPermissionsSchema>;
export type AuditListQueryInput = z.infer<typeof auditListQuerySchema>;
