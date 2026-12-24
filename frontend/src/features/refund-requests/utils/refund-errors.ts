import { apiErrorReason, isApiError } from "@/types/api-error";

const REASON_MESSAGE: Record<string, string> = {
  REFUND_REQUEST_INVALID_STATE: "This refund request can't move to that status anymore. It now shows its current status.",
  REFUND_EXCEEDS_PAID: "The amount is more than what can still be refunded for this order (paid amount minus other active refund requests).",
  REFUND_APPROVED_ABOVE_REQUESTED: "The approved amount can't be higher than the amount the customer requested. Enter the requested amount or less.",
  REFUND_PAYOUT_DETAILS_MISSING: "The customer has not provided payout details (IBAN or e-wallet) yet. The payout can start once they do.",
  REFUND_ORDER_NOT_RECEIVED: "The order has not been delivered or collected yet.",
  REFUND_PAYMENT_NOT_PAID: "The order payment has not been paid.",
  REFUND_RETURN_EXISTS: "A return already exists for this order.",
  REFUND_NOTHING_LEFT: "Nothing is left to refund on this order.",
  REFUND_QUANTITY_EXCEEDED: "The quantity exceeds what is still refundable.",
};

export interface RefundErrorInfo {
  message: string;
  /** Cached data no longer matches the server. */
  refresh: boolean;
}

/** Readable copy for refund workflow failures; 409 `details.reason` codes come from docs/api/refund-requests.md. */
export function describeRefundError(error: unknown): RefundErrorInfo {
  if (!isApiError(error)) return { message: "Could not update the refund request. Check your connection and try again.", refresh: false };
  const reason = apiErrorReason(error);
  if (error.status === 409) {
    return { message: (reason && REASON_MESSAGE[reason]) || error.message || "This refund request changed. It now shows its latest state.", refresh: true };
  }
  if (error.status === 401) return { message: "Your session has expired. Sign in again.", refresh: false };
  if (error.status === 403) return { message: "You don't have permission to change refund requests.", refresh: false };
  if (error.status === 404) return { message: "This refund request no longer exists.", refresh: true };
  if (error.status === 422) return { message: error.errors[0]?.message ?? "Some details are invalid. Review them and try again.", refresh: false };
  return { message: error.status >= 500 ? "The server could not update the refund request. Please try again." : error.message, refresh: false };
}
