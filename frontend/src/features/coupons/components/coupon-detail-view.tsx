"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeftIcon, BanknoteIcon, PencilIcon, PowerIcon, PowerOffIcon, SearchXIcon, TicketCheckIcon, UsersIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Can } from "@/components/shared/can";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { ApiErrorState, EmptyState } from "@/components/ui/errors";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { CardHeading, MetricCard, SurfaceCard } from "@/design-system/components/cards";
import { formatDate, formatMoney, formatTime } from "@/lib/format";
import { useCoupon, useSetCouponActive } from "../hooks/use-coupons";
import { couponIdSchema } from "../schemas/coupon.schema";
import type { CouponDetail } from "../types/coupon.types";
import { COUPON_STATUS_HINT, COUPON_TYPE_LABEL, couponValueLabel } from "../utils/coupon-format";
import { CouponAccessGate } from "./coupon-access-gate";
import { CouponRedemptions } from "./coupon-redemptions";
import { CouponStatusBadge } from "./coupon-status-badge";

export function BackToCoupons() {
  return (
    <Link href="/coupons" className={buttonVariants({ variant: "outline", size: "sm" })}>
      <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
      Back to coupons
    </Link>
  );
}

export function CouponNotFound() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Operations · Coupons" title="Coupon not found" actions={<BackToCoupons />} />
      <EmptyState
        icon={SearchXIcon}
        title="This link doesn't point to a coupon"
        description="Check the address or go back to the coupons list."
      />
    </div>
  );
}

export function CouponDetailView({ id }: { id: string }) {
  return <CouponAccessGate>{couponIdSchema.safeParse(id).success ? <CouponDetailContent id={id} /> : <CouponNotFound />}</CouponAccessGate>;
}

function dateTime(value: string | null, empty: string): string {
  return value ? `${formatDate(value)} ${formatTime(value)}` : empty;
}

function CouponDetailContent({ id }: { id: string }) {
  const { data, isPending, error, refetch, isFetching } = useCoupon(id);
  const toggle = useSetCouponActive();
  const [confirmDisable, setConfirmDisable] = React.useState(false);

  function setActive(coupon: CouponDetail, isActive: boolean) {
    toggle.mutate({ id: coupon.id, isActive }, { onSettled: () => setConfirmDisable(false) });
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Operations · Coupons"
        title={data?.code ?? "Coupon"}
        description={data ? `${couponValueLabel(data)} · ${COUPON_TYPE_LABEL[data.discountType]}` : "Coupon settings and usage."}
        actions={
          <>
            <BackToCoupons />
            {data ? (
              <Can permission="coupons.update">
                <BrandButton
                  variant="outline"
                  size="sm"
                  isLoading={toggle.isPending}
                  onClick={() => (data.isActive ? setConfirmDisable(true) : setActive(data, true))}
                  leftIcon={data.isActive ? <PowerOffIcon className="size-3.5" /> : <PowerIcon className="size-3.5" />}
                >
                  {data.isActive ? "Disable" : "Enable"}
                </BrandButton>
                <Link href={`/coupons/${data.id}/edit`} className={buttonVariants({ variant: "primary", size: "sm" })}>
                  <PencilIcon className="size-3.5" aria-hidden="true" />
                  Edit
                </Link>
              </Can>
            ) : null}
          </>
        }
      />

      {error && !data ? (
        <ApiErrorState error={error} resource="coupon" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <>
          <section aria-label="Usage summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="Uses"
              icon={TicketCheckIcon}
              isLoading={isPending}
              value={data ? data.usage.redemptions.toLocaleString() : undefined}
              hint={
                data
                  ? data.usage.remainingUses === null
                    ? "No total limit"
                    : `${data.usage.remainingUses.toLocaleString()} of ${data.usageLimitTotal?.toLocaleString()} left`
                  : undefined
              }
              data-testid="coupon-uses"
            />
            <MetricCard
              label="Customers"
              icon={UsersIcon}
              accent="violet"
              isLoading={isPending}
              value={data ? data.usage.uniqueCustomers.toLocaleString() : undefined}
              hint="Distinct customers who used it"
            />
            <MetricCard
              label="Discount given"
              icon={BanknoteIcon}
              accent="slate"
              isLoading={isPending}
              value={data ? formatMoney(data.usage.totalDiscount) : undefined}
              hint="On orders that were not cancelled"
            />
            <MetricCard
              label="Cancelled orders"
              icon={PowerOffIcon}
              accent="amber"
              isLoading={isPending}
              value={data ? data.usage.cancelledRedemptions.toLocaleString() : undefined}
              hint="Their uses were given back"
            />
          </section>

          {data ? (
            <SurfaceCard>
              <CardHeading icon={TicketCheckIcon} title="Settings" description={COUPON_STATUS_HINT[data.status]} />
              <dl className="mt-4 grid gap-x-6 gap-y-3 text-xs sm:grid-cols-2 xl:grid-cols-3">
                <Setting term="Status">
                  <CouponStatusBadge status={data.status} />
                </Setting>
                <Setting term="Discount">{couponValueLabel(data)}</Setting>
                <Setting term="Minimum order">{data.minOrderAmount === null ? "None" : formatMoney(data.minOrderAmount)}</Setting>
                <Setting term="Usage limit">
                  {data.usageLimitTotal === null ? "Unlimited" : data.usageLimitTotal.toLocaleString()}
                </Setting>
                <Setting term="Per-customer limit">
                  {data.usageLimitPerUser === null ? "Unlimited" : data.usageLimitPerUser.toLocaleString()}
                </Setting>
                <Setting term="Times used">{data.timesUsed.toLocaleString()}</Setting>
                <Setting term="Starts">{dateTime(data.startsAt, "Immediately")}</Setting>
                <Setting term="Ends">{dateTime(data.endsAt, "Never")}</Setting>
                <Setting term="Last updated">{dateTime(data.updatedAt, "—")}</Setting>
                {data.description ? (
                  <Setting term="Internal note" className="sm:col-span-2 xl:col-span-3">
                    {data.description}
                  </Setting>
                ) : null}
              </dl>
            </SurfaceCard>
          ) : null}

          <section aria-labelledby="coupon-redemptions-heading" className="flex flex-col gap-3">
            <h2 id="coupon-redemptions-heading" className="text-sm font-semibold text-foreground">
              Redemption history
            </h2>
            <CouponRedemptions couponId={id} />
          </section>
        </>
      )}

      <ConfirmDialog
        open={confirmDisable}
        onOpenChange={(open) => !open && setConfirmDisable(false)}
        title="Disable coupon"
        description={`Customers will no longer be able to use ${data?.code ?? "this coupon"}. Carts that already have it will show it as no longer valid. Orders already placed keep their discount.`}
        confirmLabel="Disable"
        pending={toggle.isPending}
        onConfirm={() => data && setActive(data, false)}
      />
    </div>
  );
}

function Setting({ term, children, className }: { term: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{term}</dt>
      <dd className="mt-0.5 font-medium text-foreground">{children}</dd>
    </div>
  );
}
