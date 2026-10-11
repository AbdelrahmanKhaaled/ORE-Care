import { z } from 'zod';

import { DiscountType } from '../../generated/prisma/enums.js';

export const COUPON_CODE_PATTERN = /^[A-Z0-9_-]{3,40}$/;
export const COUPON_STATUS_FILTERS = ['ACTIVE', 'SCHEDULED', 'EXPIRED', 'EXHAUSTED', 'INACTIVE'] as const;
const MAX_LIMIT = 1_000_000;

const page = z.coerce.number().int().min(1, 'Page must be at least 1').default(1);
const limit = z.coerce.number().int().min(1, 'Limit must be at least 1').max(100, 'Limit cannot exceed 100').default(20);
const search = z
  .string()
  .trim()
  .max(100, 'Search cannot exceed 100 characters')
  .optional()
  .transform((value) => value || undefined);

const uuid = (label: string) =>
  z
    .string({ message: `${label} is required` })
    .trim()
    .pipe(z.uuid({ message: `${label} must be a valid UUID` }));

const twoDecimals = (value: number) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;

const amount = (label: string) =>
  z
    .number({ message: `${label} must be a number` })
    .positive(`${label} must be greater than 0`)
    .max(9_999_999_999.99, `${label} is too large`)
    .refine(twoDecimals, `${label} can have at most 2 decimals`);

const usageLimit = (label: string) =>
  z
    .number({ message: `${label} must be a number` })
    .int(`${label} must be a whole number`)
    .min(1, `${label} must be at least 1`)
    .max(MAX_LIMIT, `${label} is too large`);

const date = (label: string) => z.coerce.date({ message: `${label} must be a valid date` });

// ---------------------------------------------------------------------------
// Customer
// ---------------------------------------------------------------------------

export const applyCouponSchema = z.object({
  code: z
    .string({ message: 'Coupon code is required' })
    .trim()
    .min(1, 'Enter a coupon code')
    .max(40, 'Coupon code cannot exceed 40 characters')
    .transform((value) => value.toUpperCase()),
});

export type ApplyCouponBodyInput = z.infer<typeof applyCouponSchema>;

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

const couponFields = {
  code: z
    .string({ message: 'Code is required' })
    .trim()
    .transform((value) => value.toUpperCase())
    .pipe(
      z
        .string()
        .regex(COUPON_CODE_PATTERN, 'Code must be 3-40 characters: letters, numbers, dashes or underscores'),
    ),
  description: z
    .string({ message: 'Description must be a string' })
    .trim()
    .max(255, 'Description cannot exceed 255 characters')
    .nullable()
    .optional()
    .transform((value) => (value === '' ? null : value)),
  discountType: z.enum(DiscountType, { message: 'Type must be PERCENTAGE, FIXED_AMOUNT or FREE_DELIVERY' }),
  discountValue: z
    .number({ message: 'Value must be a number' })
    .min(0, 'Value cannot be negative')
    .max(9_999_999_999.99, 'Value is too large')
    .refine(twoDecimals, 'Value can have at most 2 decimals'),
  maxDiscountAmount: amount('Maximum discount').nullable().optional(),
  minOrderAmount: amount('Minimum order').nullable().optional(),
  usageLimitTotal: usageLimit('Usage limit').nullable().optional(),
  usageLimitPerUser: usageLimit('Per-customer limit').nullable().optional(),
  startsAt: date('Start date').nullable().optional(),
  endsAt: date('End date').nullable().optional(),
  isActive: z.boolean({ message: 'Active must be true or false' }).optional(),
};

/** The fields whose combination is validated together, on create and on the merged result of an edit. */
export interface CouponRuleValues {
  discountType: DiscountType;
  discountValue: number;
  maxDiscountAmount: number | null;
  usageLimitTotal: number | null;
  usageLimitPerUser: number | null;
  startsAt: Date | null;
  endsAt: Date | null;
}

export function couponRuleIssues(values: CouponRuleValues): Array<{ path: string; message: string }> {
  const issues: Array<{ path: string; message: string }> = [];

  if (values.discountType === DiscountType.PERCENTAGE) {
    if (values.discountValue <= 0 || values.discountValue > 100) {
      issues.push({ path: 'discountValue', message: 'Percentage must be greater than 0 and at most 100' });
    }
  } else if (values.discountType === DiscountType.FIXED_AMOUNT) {
    if (values.discountValue <= 0) {
      issues.push({ path: 'discountValue', message: 'Amount must be greater than 0' });
    }
  } else if (values.discountValue !== 0) {
    issues.push({ path: 'discountValue', message: 'Free delivery coupons have no value; use 0' });
  }

  if (values.maxDiscountAmount !== null && values.discountType !== DiscountType.PERCENTAGE) {
    issues.push({ path: 'maxDiscountAmount', message: 'A maximum discount only applies to percentage coupons' });
  }

  if (
    values.usageLimitTotal !== null &&
    values.usageLimitPerUser !== null &&
    values.usageLimitPerUser > values.usageLimitTotal
  ) {
    issues.push({ path: 'usageLimitPerUser', message: 'Per-customer limit cannot exceed the usage limit' });
  }

  if (values.startsAt && values.endsAt && values.endsAt <= values.startsAt) {
    issues.push({ path: 'endsAt', message: 'End date must be after the start date' });
  }

  return issues;
}

export const createCouponSchema = z.object(couponFields).superRefine((value, ctx) => {
  const issues = couponRuleIssues({
    discountType: value.discountType,
    discountValue: value.discountValue,
    maxDiscountAmount: value.maxDiscountAmount ?? null,
    usageLimitTotal: value.usageLimitTotal ?? null,
    usageLimitPerUser: value.usageLimitPerUser ?? null,
    startsAt: value.startsAt ?? null,
    endsAt: value.endsAt ?? null,
  });
  for (const issue of issues) ctx.addIssue({ code: 'custom', path: [issue.path], message: issue.message });
});

export type CreateCouponBodyInput = z.infer<typeof createCouponSchema>;

export const updateCouponSchema = z
  .object({
    ...couponFields,
    code: couponFields.code.optional(),
    discountType: couponFields.discountType.optional(),
    discountValue: couponFields.discountValue.optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: 'Provide at least one field to update',
  });

export type UpdateCouponBodyInput = z.infer<typeof updateCouponSchema>;

export const couponStatusSchema = z.object({
  isActive: z.boolean({ message: 'isActive must be true or false' }),
});

export type CouponStatusBodyInput = z.infer<typeof couponStatusSchema>;

export const couponIdParamSchema = z.object({ id: uuid('Coupon ID') });

export type CouponIdParamInput = z.infer<typeof couponIdParamSchema>;

export const adminCouponListQuerySchema = z.object({
  page,
  limit,
  search,
  type: z.enum(DiscountType, { message: 'type must be PERCENTAGE, FIXED_AMOUNT or FREE_DELIVERY' }).optional(),
  status: z
    .enum(COUPON_STATUS_FILTERS, { message: 'status must be ACTIVE, SCHEDULED, EXPIRED, EXHAUSTED or INACTIVE' })
    .optional(),
});

export type AdminCouponListQueryInput = z.infer<typeof adminCouponListQuerySchema>;

export const adminCouponRedemptionListQuerySchema = z
  .object({
    page,
    limit,
    search,
    couponId: z.uuid({ message: 'couponId must be a valid coupon ID' }).optional(),
    from: date('From').optional(),
    to: date('To').optional(),
  })
  .refine((data) => !data.from || !data.to || data.from <= data.to, {
    message: 'From must be before or equal to To',
    path: ['from'],
  });

export type AdminCouponRedemptionListQueryInput = z.infer<typeof adminCouponRedemptionListQuerySchema>;
