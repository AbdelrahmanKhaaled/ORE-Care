import type { FieldPath, FieldValues, UseFormSetError } from "react-hook-form";
import { isApiError } from "@/types/api-error";

/**
 * Copies backend validation issues (`{ path, message }`) onto matching form fields.
 * Returns true when at least one issue was attached to a field.
 */
export function applyApiFieldErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fields: readonly string[],
): boolean {
  if (!isApiError(error)) return false;
  let applied = false;
  for (const issue of error.errors) {
    if (fields.includes(issue.path.split(".")[0])) {
      setError(issue.path as FieldPath<T>, { type: "server", message: issue.message });
      applied = true;
    }
  }
  return applied;
}

/** Maps a 409 conflict message ("...slug...", "...name...") to the field it is about. */
export function conflictField(error: unknown, fields: readonly string[]): string | null {
  if (!isApiError(error) || error.status !== 409) return null;
  const message = error.message.toLowerCase();
  return fields.find((field) => message.includes(field.toLowerCase())) ?? null;
}
