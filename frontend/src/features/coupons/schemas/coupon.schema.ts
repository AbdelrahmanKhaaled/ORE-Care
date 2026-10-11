import { z } from "zod";

/** Mirrors `COUPON_CODE_PATTERN` and the limits in backend `coupons.validation.ts`. */
export const COUPON_CODE_PATTERN = /^[A-Z0-9_-]{3,40}$/;
export const COUPON_CODE_MAX = 40;
export const COUPON_DESCRIPTION_MAX = 255;
export const COUPON_SEARCH_MAX = 100;
export const COUPON_TYPES = ["PERCENTAGE", "FIXED_AMOUNT", "FREE_DELIVERY"] as const;
export const COUPON_STATUSES = ["ACTIVE", "SCHEDULED", "EXPIRED", "EXHAUSTED", "INACTIVE"] as const;

const MAX_AMOUNT = 9_999_999_999.99;
const MAX_LIMIT = 1_000_000;
const DECIMAL = /^\d+(\.\d{1,2})?$/;
const WHOLE = /^\d+$/;

const isDateTime = (value: string) => value === "" || !Number.isNaN(new Date(value).getTime());

/**
 * Field-by-field and cross-field rules match the backend, so most mistakes are caught before the
 * request; anything the backend still refuses is shown on the field it names.
 */
export const couponFormSchema = z
  .object({
    code: z
      .string()
      .trim()
      .refine((value) => value !== "", "Enter a code")
      .refine(
        (value) => value === "" || COUPON_CODE_PATTERN.test(value.toUpperCase()),
        "Use 3-40 letters, numbers, dashes or underscores"
      ),
    description: z.string().trim().max(COUPON_DESCRIPTION_MAX, `Description cannot exceed ${COUPON_DESCRIPTION_MAX} characters`),
    discountType: z.enum(COUPON_TYPES),
    discountValue: z.string().trim(),
    maxDiscountAmount: z.string().trim(),
    minOrderAmount: z.string().trim(),
    usageLimitTotal: z.string().trim(),
    usageLimitPerUser: z.string().trim(),
    startsAt: z.string().refine(isDateTime, "Enter a valid start date"),
    endsAt: z.string().refine(isDateTime, "Enter a valid end date"),
    isActive: z.boolean(),
  })
  .superRefine((values, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });

    if (values.discountType === "PERCENTAGE") {
      const value = Number(values.discountValue);
      if (!DECIMAL.test(values.discountValue)) issue("discountValue", "Enter a percentage with up to 2 decimals");
      else if (value <= 0 || value > 100) issue("discountValue", "Percentage must be greater than 0 and at most 100");
    } else if (values.discountType === "FIXED_AMOUNT") {
      const value = Number(values.discountValue);
      if (!DECIMAL.test(values.discountValue)) issue("discountValue", "Enter an amount with up to 2 decimals");
      else if (value <= 0) issue("discountValue", "Amount must be greater than 0");
      else if (value > MAX_AMOUNT) issue("discountValue", "Amount is too large");
    }

    const optionalAmount = (path: "maxDiscountAmount" | "minOrderAmount", label: string) => {
      const raw = values[path];
      if (raw === "") return;
      if (!DECIMAL.test(raw)) issue(path, `${label} must be a number with up to 2 decimals`);
      else if (Number(raw) <= 0) issue(path, `${label} must be greater than 0`);
      else if (Number(raw) > MAX_AMOUNT) issue(path, `${label} is too large`);
    };
    if (values.discountType === "PERCENTAGE") optionalAmount("maxDiscountAmount", "Maximum discount");
    optionalAmount("minOrderAmount", "Minimum order");

    const optionalLimit = (path: "usageLimitTotal" | "usageLimitPerUser", label: string) => {
      const raw = values[path];
      if (raw === "") return;
      if (!WHOLE.test(raw)) issue(path, `${label} must be a whole number`);
      else if (Number(raw) < 1) issue(path, `${label} must be at least 1`);
      else if (Number(raw) > MAX_LIMIT) issue(path, `${label} cannot exceed ${MAX_LIMIT.toLocaleString()}`);
    };
    optionalLimit("usageLimitTotal", "Usage limit");
    optionalLimit("usageLimitPerUser", "Per-customer limit");
    if (
      WHOLE.test(values.usageLimitTotal) &&
      WHOLE.test(values.usageLimitPerUser) &&
      Number(values.usageLimitPerUser) > Number(values.usageLimitTotal)
    ) {
      issue("usageLimitPerUser", "Per-customer limit cannot exceed the usage limit");
    }

    if (values.startsAt && values.endsAt && isDateTime(values.startsAt) && isDateTime(values.endsAt)) {
      if (new Date(values.endsAt).getTime() <= new Date(values.startsAt).getTime()) {
        issue("endsAt", "End date must be after the start date");
      }
    }
  });

const isoDay = z
  .string()
  .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Use a valid date")
  .refine((value) => !value || !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), "Use a valid date");

/** Mirrors the backend redemption list query so invalid filters never reach the API. */
export const redemptionFiltersSchema = z
  .object({
    search: z.string().trim().max(COUPON_SEARCH_MAX, `Search cannot exceed ${COUPON_SEARCH_MAX} characters`),
    from: isoDay,
    to: isoDay,
  })
  .refine((value) => !value.from || !value.to || value.from <= value.to, {
    message: "The start date must be on or before the end date",
    path: ["from"],
  });

export const couponIdSchema = z.uuid();
