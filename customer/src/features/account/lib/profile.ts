import { z } from "zod";

import { fullNameSchema } from "@/features/auth/schemas/auth.schema";
import { isApiError } from "@/types/api-error";
import type { CustomerProfile, Gender, ProfileUpdateInput } from "@/types/auth";

export const ACCOUNT_PATH = "/account";
export const ADDRESSES_PATH = "/account/addresses";
export const WISHLIST_PATH = "/wishlist";

export const GENDER_LABELS: Record<Gender, string> = {
  FEMALE: "Female",
  MALE: "Male",
  PREFER_NOT_TO_SAY: "Prefer not to say",
};

const todayIso = () => new Date().toISOString().slice(0, 10);

/** Limits mirror `updateProfileSchema` (backend/src/modules/users/users.validation.ts). */
export const profileSchema = z.object({
  fullName: fullNameSchema,
  email: z
    .string()
    .trim()
    .max(191, "Email can't be longer than 191 characters")
    .refine((value) => value === "" || z.email().safeParse(value).success, "Enter a valid email address, e.g. name@example.com")
    .transform((value) => (value === "" ? null : value)),
  gender: z.enum(["", "FEMALE", "MALE", "PREFER_NOT_TO_SAY"]).transform((value) => (value === "" ? null : value)),
  dateOfBirth: z
    .string()
    .trim()
    .refine((value) => value === "" || /^\d{4}-\d{2}-\d{2}$/.test(value), "Use the format YYYY-MM-DD")
    .refine((value) => value === "" || value <= todayIso(), "Date of birth can't be in the future")
    .transform((value) => (value === "" ? null : value)),
});

export type ProfileFormValues = z.input<typeof profileSchema>;
export type ProfileField = keyof ProfileFormValues;

const PROFILE_FIELDS: Record<ProfileField, true> = { fullName: true, email: true, gender: true, dateOfBirth: true };

export function profileFormValues(profile: CustomerProfile): ProfileFormValues {
  return {
    fullName: profile.fullName,
    email: profile.email ?? "",
    gender: profile.gender ?? "",
    dateOfBirth: profile.dateOfBirth ?? "",
  };
}

/** Only what changed, so an untouched field is never overwritten; empty means nothing to save. */
export function profileChanges(profile: CustomerProfile, parsed: z.output<typeof profileSchema>): ProfileUpdateInput {
  const changes: ProfileUpdateInput = {};
  if (parsed.fullName !== profile.fullName) changes.fullName = parsed.fullName;
  if (parsed.email !== (profile.email ?? null)) changes.email = parsed.email;
  if (parsed.gender !== (profile.gender ?? null)) changes.gender = parsed.gender;
  if (parsed.dateOfBirth !== (profile.dateOfBirth ?? null)) changes.dateOfBirth = parsed.dateOfBirth;
  return changes;
}

/** Field errors from a rejected save; a taken email (409) belongs under the email field. */
export function profileSaveErrors(error: unknown): { fields: Partial<Record<ProfileField, string>>; message: string } {
  if (!isApiError(error)) {
    return { fields: {}, message: "We couldn't save your details. Please check your connection and try again." };
  }
  if (error.status === 409) {
    return { fields: { email: "This email is already used by another account." }, message: "This email is already used by another account." };
  }
  const fields: Partial<Record<ProfileField, string>> = {};
  for (const issue of error.errors) {
    const key = issue.path.split(".").pop() as ProfileField | undefined;
    if (key && key in PROFILE_FIELDS && !fields[key]) fields[key] = issue.message;
  }
  if (error.status === 422 || error.status === 400) {
    return { fields, message: error.errors[0]?.message ?? "Some details are invalid. Please check and try again." };
  }
  if (error.status === 0) return { fields, message: "We couldn't reach ORÈ CARE. Check your connection and try again." };
  return { fields, message: "We couldn't save your details right now. Please try again." };
}
