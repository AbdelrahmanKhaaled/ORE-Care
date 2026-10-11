import { z } from "zod";

/** Mirrors the backend code format (e.g. PRODUCTS_VIEW). */
export const permissionCodeSchema = z
  .string()
  .regex(/^[A-Z][A-Z0-9_]*$/, "Permission codes are uppercase letters, numbers and underscores")
  .max(80);

/** Validates a selection against the catalog the admin was shown. */
export function permissionSelectionSchema(knownCodes: ReadonlySet<string>) {
  return z
    .array(permissionCodeSchema)
    .max(100, "No more than 100 permissions can be assigned at once")
    .refine((codes) => new Set(codes).size === codes.length, "A permission was selected twice")
    .refine((codes) => codes.every((code) => knownCodes.has(code)), "The selection contains an unknown permission");
}

export const updatePermissionsInputSchema = z.object({
  userId: z.uuid("Invalid user"),
  permissions: z.array(permissionCodeSchema),
  expectedVersion: z.string().min(1).max(64),
});

export type UpdatePermissionsInput = z.infer<typeof updatePermissionsInputSchema>;
