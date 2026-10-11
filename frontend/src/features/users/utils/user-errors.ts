import { isApiError } from "@/types/api-error";

export type UserErrorKind = "session" | "forbidden" | "notFound" | "conflict" | "validation" | "unknown";

export interface UserErrorInfo {
  kind: UserErrorKind;
  message: string;
  /** The cached user no longer matches the server and should be refetched. */
  refresh: boolean;
}

/** Friendly copy for status-update failures (401, 403, 404, 409, 422). */
export function describeUserStatusError(error: unknown): UserErrorInfo {
  if (!isApiError(error)) {
    return { kind: "unknown", message: "Could not update the account. Check your connection and try again.", refresh: false };
  }

  switch (error.status) {
    case 401:
      return { kind: "session", message: "Your session has expired. Sign in again to manage accounts.", refresh: false };
    case 403:
      return {
        kind: "forbidden",
        message: error.message.toLowerCase().includes("own account")
          ? "You can't change the status of your own account."
          : "You don't have permission to change this account's status.",
        refresh: true,
      };
    case 404:
      return { kind: "notFound", message: "This account no longer exists.", refresh: true };
    case 409:
      return {
        kind: "conflict",
        message: "Someone else updated this account a moment ago. It now shows the latest status.",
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
        message: error.status >= 500 ? "The server could not update the account. Please try again." : error.message,
        refresh: false,
      };
  }
}
