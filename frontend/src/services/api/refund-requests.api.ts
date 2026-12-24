import { get, patch, post } from "./client";
import type { RefundRequest, RefundRequestStatus, RefundRequestsResponse } from "@/types/admin";

export interface RefundRequestListQuery {
  status?: RefundRequestStatus;
  orderId?: string;
  page?: number;
  limit?: number;
}

export type RefundDecisionInput =
  | { status: "APPROVED"; note?: string; approvedAmount?: number }
  | { status: "REJECTED"; note: string };

export type RefundResultInput =
  | { outcome: "REFUNDED"; payoutReference: string; confirmPayoutCompleted: true; note?: string }
  | { outcome: "FAILED" | "UNKNOWN"; error: string; note?: string };

const BASE = "/orders/admin/refund-requests";

export function getRefundRequests(query?: RefundRequestListQuery) {
  return get<RefundRequestsResponse>(BASE, query as Record<string, unknown>);
}

export function decideRefundRequest(id: string, input: RefundDecisionInput) {
  return patch<RefundRequest>(`${BASE}/${id}`, input);
}

/** Starts the (manual) payout attempt: APPROVED | FAILED -> PROCESSING. Approval itself never returns money. */
export function processRefundRequest(id: string, note?: string) {
  return post<RefundRequest>(`${BASE}/${id}/process`, { note });
}

export interface PayoutDestination { payoutMethod: string | null; destination: string; payoutMask: string | null }

/** Decrypts the customer's payout destination. Audited by the server; the value is shown once and never cached. */
export function revealPayoutDestination(id: string) {
  return get<PayoutDestination>(`${BASE}/${id}/payout-destination`);
}

export function recordRefundResult(id: string, input: RefundResultInput) {
  return post<RefundRequest>(`${BASE}/${id}/result`, input);
}
