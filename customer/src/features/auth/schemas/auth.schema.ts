import { z } from "zod";

import {
  PHONE_COUNTRIES,
  normalizeEgyptianPhone,
  normalizeMobilePhone,
  phoneCountry,
  type PhoneCountryCode,
} from "@/lib/phone";

export const OTP_LENGTH = 6;

/** Delivery phones: accepts 01x, 1x, 201x and +201x mobile numbers and outputs E.164, like the backend. */
export const phoneSchema = z
  .string()
  .trim()
  .min(1, "Enter your mobile number")
  .transform((value, context) => {
    const normalized = normalizeEgyptianPhone(value);
    if (!normalized) {
      context.addIssue({ code: "custom", message: "Enter a valid Egyptian mobile number, e.g. 010 1234 5678" });
      return z.NEVER;
    }
    return normalized;
  });

/** Name limits mirror `updateProfileSchema` (backend/src/modules/users/users.validation.ts). */
export const fullNameSchema = z
  .string()
  .trim()
  .min(2, "Enter your full name (at least 2 characters)")
  .max(120, "Full name can't be longer than 120 characters");

/** Mirrors the backend `passwordField` (backend/src/modules/auth/auth.validation.ts). */
export const newPasswordSchema = z
  .string()
  .min(8, "Use at least 8 characters")
  .max(64, "Use 64 characters or fewer")
  .regex(/\p{L}/u, "Include at least one letter")
  .regex(/\d/, "Include at least one number");

export const PASSWORD_HINT = "At least 8 characters, with a letter and a number.";

const countryField = z.enum(PHONE_COUNTRIES.map((country) => country.code) as [PhoneCountryCode, ...PhoneCountryCode[]]);
const phoneField = z.string().trim().min(1, "Enter your mobile number");

interface PhoneValues {
  country: PhoneCountryCode;
  phone: string;
}

const isValidPhone = (value: PhoneValues) => normalizeMobilePhone(value.phone, value.country) !== null;

/** Runs as soon as the phone fields themselves are valid, so it reports alongside other field errors. */
const phoneCheck = {
  path: ["phone"],
  when: (payload: z.core.ParsePayload) =>
    payload.issues.every((issue) => issue.path?.[0] !== "phone" && issue.path?.[0] !== "country"),
  error: (issue: { input?: unknown }) => {
    const { name, placeholder } = phoneCountry((issue.input as PhoneValues).country);
    return `Enter a valid ${name} mobile number, e.g. ${placeholder}`;
  },
};

/** Swaps the typed number for its E.164 form, using the picked country unless the number has its own prefix. */
const toE164 = <T extends PhoneValues>(value: T): T => ({
  ...value,
  phone: normalizeMobilePhone(value.phone, value.country) ?? value.phone,
});

export const loginSchema = z
  .object({ country: countryField, phone: phoneField, password: z.string().min(1, "Enter your password") })
  .refine(isValidPhone, phoneCheck)
  .transform(toE164);

export const signupSchema = z
  .object({
    fullName: fullNameSchema,
    country: countryField,
    phone: phoneField,
    password: newPasswordSchema,
    acceptTerms: z.literal(true, { message: "Please accept the terms to continue" }),
  })
  .refine(isValidPhone, phoneCheck)
  .transform(toE164);

export const forgotPasswordSchema = z
  .object({ country: countryField, phone: phoneField })
  .refine(isValidPhone, phoneCheck)
  .transform(toE164);

export const otpSchema = z.string().regex(new RegExp(`^\\d{${OTP_LENGTH}}$`), `Enter the ${OTP_LENGTH}-digit code`);

type FieldErrors<T extends string> = Partial<Record<T, string>>;

/** First message per field, for rendering under each control. */
export function fieldErrorsOf<T extends string>(error: z.ZodError): FieldErrors<T> {
  const result: FieldErrors<T> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "") as T;
    if (key && !result[key]) result[key] = issue.message;
  }
  return result;
}
