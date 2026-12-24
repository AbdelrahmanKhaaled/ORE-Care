import { apiErrorReason, isApiError } from "@/types/api-error";

export type OrderErrorKind = "session" | "forbidden" | "notFound" | "stock" | "stale" | "erpApproval" | "transition" | "validation" | "unknown";

export interface OrderErrorInfo {
  kind: OrderErrorKind;
  message: string;
  /** The cached order no longer matches the server and should be refetched. */
  refresh: boolean;
}

/** Friendly copy for status-update failures (401, 403, 404, 409, 422). */
export function describeOrderUpdateError(error: unknown): OrderErrorInfo {
  if (!isApiError(error)) {
    return { kind: "unknown", message: "Could not update the order. Check your connection and try again.", refresh: false };
  }

  const serverMessage = error.message;
  switch (error.status) {
    case 401:
      return { kind: "session", message: "Your session has expired. Sign in again to update orders.", refresh: false };
    case 403:
      return { kind: "forbidden", message: "You don't have permission to change this order's status.", refresh: false };
    case 404:
      return { kind: "notFound", message: "This order no longer exists.", refresh: true };
    case 409: {
      if (apiErrorReason(error) === "ERP_ORDER_APPROVAL_REQUIRED") {
        return {
          kind: "erpApproval",
          message: "This order has not yet been approved in INBUCO ERP.",
          refresh: true,
        };
      }
      const lower = serverMessage.toLowerCase();
      if (lower.includes("insufficient stock")) {
        return {
          kind: "stock",
          message: `Not enough stock to confirm this order. ${serverMessage}. Restock the variant and try again.`,
          refresh: false,
        };
      }
      if (lower.includes("another operation")) {
        return {
          kind: "stale",
          message: "Someone else updated this order a moment ago. It now shows the latest status.",
          refresh: true,
        };
      }
      return {
        kind: "transition",
        message: "This order can't move to that status anymore. It now shows its current status.",
        refresh: true,
      };
    }
    case 422:
      return {
        kind: "validation",
        message: error.errors[0]?.message ?? "Some details are invalid. Review them and try again.",
        refresh: false,
      };
    default:
      return {
        kind: "unknown",
        message: error.status >= 500 ? "The server could not update the order. Please try again." : serverMessage,
        refresh: false,
      };
  }
}
