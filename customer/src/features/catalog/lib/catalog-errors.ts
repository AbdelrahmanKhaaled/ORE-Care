import { isApiError } from "@/types/api-error";

/** A missing or inactive entity is a 404; a malformed slug in the URL is rejected with 422. */
export function isNotFoundError(error: unknown): boolean {
  return isApiError(error) && (error.status === 404 || error.status === 422);
}
