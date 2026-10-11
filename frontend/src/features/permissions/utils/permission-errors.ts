import { isApiError } from "@/types/api-error";

export interface PermissionErrorInfo {
  message: string;
  /** The cached permissions no longer match the server and should be refetched. */
  refresh: boolean;
}

/** Friendly copy for permission-save failures (401, 403, 404, 409, 422). */
export function describePermissionSaveError(error: unknown): PermissionErrorInfo {
  if (!isApiError(error)) {
    return { message: "Could not save permissions. Check your connection and try again.", refresh: false };
  }

  switch (error.status) {
    case 401:
      return { message: "Your session has expired. Sign in again to manage permissions.", refresh: false };
    case 403: {
      const text = error.message.toLowerCase();
      if (text.includes("your own")) return { message: "You can't change your own permissions.", refresh: false };
      if (text.includes("only be assigned")) {
        return { message: "Permissions can only be assigned to admin accounts. The page now shows the latest role.", refresh: true };
      }
      return { message: "Only a super admin can change admin permissions.", refresh: false };
    }
    case 404:
      return { message: "This account no longer exists.", refresh: true };
    case 409:
      return {
        message: "Someone else changed these permissions a moment ago. The latest permissions are loaded — review them and save again.",
        refresh: true,
      };
    case 422:
      return {
        message: error.errors[0]?.message ?? "Some selected permissions are not valid. Reload the page and try again.",
        refresh: true,
      };
    default:
      return {
        message: error.status >= 500 ? "The server could not save permissions. Please try again." : error.message,
        refresh: false,
      };
  }
}
