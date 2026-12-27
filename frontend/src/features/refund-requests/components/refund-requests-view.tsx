"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeftIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { SkeletonCard } from "@/components/ui/loading";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { SurfaceCard } from "@/design-system/components/cards";
import { refundStatusLabel } from "@/features/orders/components/order-badges";
import { fieldClass } from "@/components/shared/form-fields";
import type { AfterSalesRequestType, RefundRequestStatus } from "@/types/admin";
import { useRefundRequests } from "../hooks/use-refund-requests";
import { RefundRequestPanel } from "./refund-request-panel";

export const REFUND_STATUSES: readonly RefundRequestStatus[] = ["REQUESTED", "APPROVED", "PROCESSING", "REFUNDED", "FAILED", "UNKNOWN", "REJECTED", "EXCHANGED"];
const PAGE_SIZE = 20;

export function RefundRequestsView() {
  const [status, setStatus] = useState<RefundRequestStatus | "">("");
  const [page, setPage] = useState(1);
  const [requestType, setRequestType] = useState<AfterSalesRequestType | "">("");
  const [reviewOnly, setReviewOnly] = useState(false);
  const { data, isPending, error, refetch, isFetching } = useRefundRequests({ status: status || undefined, page, limit: PAGE_SIZE,
    requestType: requestType || undefined, reviewRequired: reviewOnly ? "true" : undefined });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Operations · Orders"
        title="After-sales requests"
        description="Returns for refund, exchanges and delay cancellations: review policy decisions, inspect returned items, and track payouts and exchanges."
        actions={
          <Link href="/orders" className={buttonVariants({ variant: "outline", size: "sm" })}>
            <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
            Back to orders
          </Link>
        }
      />

      <div className="flex items-center gap-2">
        <label htmlFor="refund-status-filter" className="text-xs font-semibold">Status</label>
        <select
          id="refund-status-filter"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value as RefundRequestStatus | "");
            setPage(1);
          }}
          className={`${fieldClass} max-w-52`}
        >
          <option value="">All statuses</option>
          {REFUND_STATUSES.map((value) => (
            <option key={value} value={value}>{refundStatusLabel(value)}</option>
          ))}
        </select>
        <label htmlFor="refund-type-filter" className="text-xs font-semibold">Type</label>
        <select id="refund-type-filter" value={requestType} className={`${fieldClass} max-w-44`}
          onChange={(event) => { setRequestType(event.target.value as AfterSalesRequestType | ""); setPage(1); }}>
          <option value="">All types</option>
          <option value="REFUND">Return for refund</option>
          <option value="EXCHANGE">Exchange</option>
          <option value="CANCELLATION">Delay cancellation</option>
        </select>
        <label className="flex items-center gap-1.5 text-xs font-semibold">
          <input type="checkbox" checked={reviewOnly} onChange={(event) => { setReviewOnly(event.target.checked); setPage(1); }} />
          Manual-review queue
        </label>
      </div>

      {isPending ? (
        <SkeletonCard className="h-40" />
      ) : error && !data ? (
        <ApiErrorState error={error} resource="refund requests" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : data && data.items.length > 0 ? (
        <div className="flex flex-col gap-4">
          {data.items.map((request) => (
            <SurfaceCard key={request.id} className="p-4 sm:p-4">
              <RefundRequestPanel request={request} showOrderLink />
            </SurfaceCard>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No refund requests{status ? ` with status ${refundStatusLabel(status).toLowerCase()}` : ""}.</p>
      )}

      {data ? (
        <div className="flex items-center gap-3">
          <BrandButton size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</BrandButton>
          <span className="text-sm">Page {page} of {Math.max(1, data.pagination.totalPages)}</span>
          <BrandButton size="sm" variant="outline" disabled={page >= Math.max(1, data.pagination.totalPages)} onClick={() => setPage((value) => value + 1)}>Next</BrandButton>
        </div>
      ) : null}
    </div>
  );
}
