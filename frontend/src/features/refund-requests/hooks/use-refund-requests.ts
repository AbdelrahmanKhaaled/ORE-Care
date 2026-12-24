"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  decideRefundRequest,
  getRefundRequests,
  processRefundRequest,
  recordRefundResult,
  type RefundDecisionInput,
  type RefundRequestListQuery,
  type RefundResultInput,
} from "@/services/api/refund-requests.api";
import { notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import type { RefundRequestsResponse } from "@/types/admin";
import { describeRefundError } from "../utils/refund-errors";

export function useRefundRequests(query: RefundRequestListQuery, options: { enabled?: boolean } = {}) {
  return useQuery<RefundRequestsResponse>({
    queryKey: adminKeys.refundRequests.list(query),
    queryFn: () => getRefundRequests(query),
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  });
}

export type RefundAction =
  | { kind: "decide"; id: string; input: RefundDecisionInput }
  | { kind: "process"; id: string; note?: string }
  | { kind: "result"; id: string; input: RefundResultInput };

const SUCCESS_COPY = {
  decide: "Refund request updated. No money has been sent yet.",
  process: "Payout started.",
  result: "Payout result recorded.",
} as const;

/** One mutation for every refund workflow step; refund state changes also touch the order's own queries. */
export function useRefundAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (action: RefundAction) =>
      action.kind === "decide"
        ? decideRefundRequest(action.id, action.input)
        : action.kind === "process"
          ? processRefundRequest(action.id, action.note)
          : recordRefundResult(action.id, action.input),
    onSuccess: (_data, action) => {
      queryClient.invalidateQueries({ queryKey: adminKeys.refundRequests.all });
      queryClient.invalidateQueries({ queryKey: adminKeys.orders.all });
      notifySuccess(SUCCESS_COPY[action.kind]);
    },
    onError: (error) => {
      const info = describeRefundError(error);
      if (info.refresh) queryClient.invalidateQueries({ queryKey: adminKeys.refundRequests.all });
      toast.error(info.message);
    },
  });
}
