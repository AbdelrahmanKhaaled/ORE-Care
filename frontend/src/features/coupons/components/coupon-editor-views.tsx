"use client";

import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { SkeletonCard } from "@/components/ui/loading";
import { useCoupon } from "../hooks/use-coupons";
import { couponIdSchema } from "../schemas/coupon.schema";
import { CouponAccessGate } from "./coupon-access-gate";
import { BackToCoupons, CouponNotFound } from "./coupon-detail-view";
import { CouponForm } from "./coupon-form";

export function CouponCreateView() {
  return (
    <CouponAccessGate permission="coupons.create">
      <div className="flex flex-col gap-6">
        <PageHeader
          eyebrow="Operations · Coupons"
          title="Add coupon"
          description="Create a code customers can apply in their cart."
          actions={<BackToCoupons />}
        />
        <CouponForm />
      </div>
    </CouponAccessGate>
  );
}

export function CouponEditView({ id }: { id: string }) {
  return (
    <CouponAccessGate permission="coupons.update">
      {couponIdSchema.safeParse(id).success ? <CouponEditor id={id} /> : <CouponNotFound />}
    </CouponAccessGate>
  );
}

function CouponEditor({ id }: { id: string }) {
  const { data: coupon, isPending, error, refetch, isFetching } = useCoupon(id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Operations · Coupons"
        title={coupon ? `Edit ${coupon.code}` : "Edit coupon"}
        description="Changes apply to future carts and orders; placed orders keep the discount they were charged."
        actions={<BackToCoupons />}
      />
      {isPending ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]" aria-busy="true">
          <div className="flex flex-col gap-6">
            <SkeletonCard className="h-72" />
            <SkeletonCard className="h-40" />
          </div>
          <div className="flex flex-col gap-6">
            <SkeletonCard className="h-32" />
            <SkeletonCard className="h-48" />
          </div>
        </div>
      ) : error ? (
        <ApiErrorState error={error} resource="coupon" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <CouponForm key={coupon.updatedAt} coupon={coupon} />
      )}
    </div>
  );
}
