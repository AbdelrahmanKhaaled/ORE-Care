"use client";

import { RotateCcwIcon } from "lucide-react";
import { ApiErrorState } from "@/components/ui/errors";
import { SkeletonCard } from "@/components/ui/loading";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { useRefundRequests } from "../hooks/use-refund-requests";
import { RefundRequestPanel } from "./refund-request-panel";

/** The order's post-delivery refund requests (admin order detail). */
export function RefundRequestsCard({ orderId }: { orderId: string }) {
  const { data, isPending, error, refetch, isFetching } = useRefundRequests({ orderId, limit: 50 });
  const items = data?.items ?? [];

  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading
        icon={RotateCcwIcon}
        title="Refund requests"
        description={items.length ? `${items.length} ${items.length === 1 ? "request" : "requests"}` : "Post-delivery refunds requested by the customer"}
      />
      {isPending ? (
        <SkeletonCard className="h-24" />
      ) : error && !data ? (
        <ApiErrorState error={error} resource="refund requests" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : items.length === 0 ? (
        <p className="text-xs text-muted-foreground">No refund requests for this order.</p>
      ) : (
        <div className="flex flex-col gap-4">
          {items.map((request) => (
            <RefundRequestPanel key={request.id} request={request} />
          ))}
        </div>
      )}
    </SurfaceCard>
  );
}
