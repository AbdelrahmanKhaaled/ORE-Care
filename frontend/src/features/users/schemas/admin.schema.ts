import { z } from "zod";

export const STAFF_ROLES = ["ADMIN", "SUPER_ADMIN"] as const;

export const ADMIN_NAME_MAX = 120;
export const ADMIN_EMAIL_MAX = 191;
export const ADMIN_PHONE_MAX = 20;
export const ADMIN_PASSWORD_MIN = 8;
export const ADMIN_PASSWORD_MAX = 128;

/** Mirrors the backend `createAdminSchema`, plus a confirm-password check. */
export const createAdminFormSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must be at least 2 characters")
      .max(ADMIN_NAME_MAX, `Full name cannot exceed ${ADMIN_NAME_MAX} characters`),
    email: z
      .string()
      .trim()
      .min(1, "Email is required")
      .pipe(z.email("Please enter a valid email address"))
      .pipe(z.string().max(ADMIN_EMAIL_MAX, `Email cannot exceed ${ADMIN_EMAIL_MAX} characters`)),
    phone: z
      .string()
      .trim()
      .min(8, "Phone number must be at least 8 characters")
      .max(ADMIN_PHONE_MAX, `Phone number cannot exceed ${ADMIN_PHONE_MAX} characters`),
    password: z
      .string()
      .min(ADMIN_PASSWORD_MIN, `Password must be at least ${ADMIN_PASSWORD_MIN} characters`)
      .max(ADMIN_PASSWORD_MAX, `Password cannot exceed ${ADMIN_PASSWORD_MAX} characters`),
    confirmPassword: z.string().min(1, "Confirm the password"),
    role: z.enum(STAFF_ROLES),
    permissions: z.array(z.string()),
  })
  .superRefine((values, ctx) => {
    if (values.confirmPassword && values.password !== values.confirmPassword) {
      ctx.addIssue({ code: "custom", path: ["confirmPassword"], message: "Passwords don't match" });
    }
    if (values.role === "ADMIN" && values.permissions.length === 0) {
      ctx.addIssue({ code: "custom", path: ["permissions"], message: "Choose at least one permission for this admin" });
    }
  });

export type CreateAdminFormValues = z.infer<typeof createAdminFormSchema>;

export const EMPTY_ADMIN_FORM: CreateAdminFormValues = {
  fullName: "",
  email: "",
  phone: "",
  password: "",
  confirmPassword: "",
  role: "ADMIN",
  permissions: [],
};
