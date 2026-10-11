import { isApiError } from "@/types/api-error";

export type ReviewErrorKind = "session" | "forbidden" | "notFound" | "conflict" | "validation" | "unknown";

export interface ReviewErrorInfo {
  kind: ReviewErrorKind;
  message: string;
  /** The cached list no longer matches the server and should be refetched. */
  refresh: boolean;
}

/** Friendly copy for moderation failures (401, 403, 404, 409, 422). */
export function describeReviewStatusError(error: unknown): ReviewErrorInfo {
  if (!isApiError(error)) {
    return { kind: "unknown", message: "Could not update the review. Check your connection and try again.", refresh: false };
  }

  switch (error.status) {
    case 401:
      return { kind: "session", message: "Your session has expired. Sign in again to moderate reviews.", refresh: false };
    case 403:
      return { kind: "forbidden", message: "You don't have permission to moderate reviews.", refresh: false };
    case 404:
      return { kind: "notFound", message: "This review no longer exists. The list has been refreshed.", refresh: true };
    case 409:
      return {
        kind: "conflict",
        message: "Someone else moderated this review a moment ago. It now shows the latest status.",
        refresh: true,
      };
    case 422:
      return {
        kind: "validation",
        message: error.errors[0]?.message ?? "The requested status is not valid.",
        refresh: false,
      };
    default:
      return {
        kind: "unknown",
        message: error.status >= 500 ? "The server could not update the review. Please try again." : error.message,
        refresh: false,
      };
  }
}
