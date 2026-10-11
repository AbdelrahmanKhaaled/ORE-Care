"use client";

import * as React from "react";
import Link from "next/link";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { PlusIcon, RotateCwIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Can } from "@/components/shared/can";
import { ApiErrorState } from "@/components/ui/errors";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { adminKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { useCoupons, useSetCouponActive } from "../hooks/use-coupons";
import type { CouponFilterValues, CouponItem } from "../types/coupon.types";
import { EMPTY_COUPON_FILTERS, hasActiveFilters, toCouponListQuery } from "../utils/coupon-format";
import { CouponAccessGate } from "./coupon-access-gate";
import { CouponFilters } from "./coupon-filters";
import { CouponRedemptions } from "./coupon-redemptions";
import { CouponsTable } from "./coupons-table";

const PAGE_SIZE = 20;

type CouponsTab = "coupons" | "redemptions";

const TABS: Array<{ value: CouponsTab; label: string }> = [
  { value: "coupons", label: "Coupons" },
  { value: "redemptions", label: "Redemption history" },
];

const chipClass =
  "inline-flex shrink-0 items-center whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const activeChip = "border-primary bg-primary font-semibold text-primary-foreground shadow-xs";
const idleChip = "border-border bg-card text-muted-foreground hover:border-primary/30 hover:text-foreground";

function CreateCouponLink() {
  return (
    <Can permission="coupons.create">
      <Link href="/coupons/create" className={buttonVariants({ variant: "primary", size: "sm" })}>
        <PlusIcon className="size-3.5" aria-hidden="true" />
        Add coupon
      </Link>
    </Can>
  );
}

export function CouponsView() {
  return (
    <CouponAccessGate>
      <CouponsOverview />
    </CouponAccessGate>
  );
}

function CouponsOverview() {
  const [tab, setTab] = React.useState<CouponsTab>("coupons");
  const queryClient = useQueryClient();
  const isFetching = useIsFetching({ queryKey: adminKeys.coupons.all }) > 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Operations"
        title="Coupons"
        description="Codes customers enter in their cart. Discounts are calculated and limits enforced by the server at checkout."
        actions={
          <>
            <BrandButton
              variant="outline"
              size="sm"
              onClick={() => queryClient.invalidateQueries({ queryKey: adminKeys.coupons.all })}
              isLoading={isFetching}
              leftIcon={<RotateCwIcon className="size-3.5" />}
            >
              Refresh
            </BrandButton>
            <CreateCouponLink />
          </>
        }
      />

      <div role="group" aria-label="Coupons view" className="flex gap-1.5">
        {TABS.map((item) => (
          <button
            key={item.value}
            type="button"
            aria-pressed={tab === item.value}
            onClick={() => setTab(item.value)}
            className={cn(chipClass, tab === item.value ? activeChip : idleChip)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "coupons" ? <CouponList /> : <CouponRedemptions />}
    </div>
  );
}

function CouponList() {
  const [filters, setFilters] = React.useState<CouponFilterValues>(EMPTY_COUPON_FILTERS);
  const [page, setPage] = React.useState(1);
  const debouncedSearch = useDebouncedValue(filters.search.trim());
  const toggle = useSetCouponActive();

  const query = React.useMemo(
    () => ({ page, limit: PAGE_SIZE, ...toCouponListQuery(filters, debouncedSearch) }),
    [page, filters, debouncedSearch]
  );
  const { data, isPending, error, refetch, isFetching, isPlaceholderData } = useCoupons(query);
  const hasFilters = hasActiveFilters(filters);

  function onToggle(coupon: CouponItem) {
    if (toggle.isPending) return;
    toggle.mutate({ id: coupon.id, isActive: !coupon.isActive });
  }

  return (
    <div className="flex flex-col gap-4">
      <CouponFilters
        value={filters}
        onChange={(next) => {
          setFilters(next);
          setPage(1);
        }}
      />

      {error && !data ? (
        <ApiErrorState error={error} resource="coupons" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <CouponsTable
          coupons={data?.items ?? []}
          isLoading={isPending}
          isRefreshing={isPlaceholderData}
          currentPage={data?.pagination.page ?? 1}
          totalPages={data?.pagination.totalPages ?? 1}
          totalItems={data?.pagination.total ?? 0}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          onToggle={onToggle}
          togglingId={toggle.isPending ? (toggle.variables?.id ?? null) : null}
          emptyTitle={hasFilters ? "No matching coupons" : "No coupons yet"}
          emptyDescription={hasFilters ? "Try a different code, type or status." : "Create a coupon code for customers to use at checkout."}
          emptyAction={
            hasFilters ? (
              <BrandButton variant="outline" size="sm" onClick={() => setFilters(EMPTY_COUPON_FILTERS)}>
                Clear filters
              </BrandButton>
            ) : (
              <CreateCouponLink />
            )
          }
        />
      )}
    </div>
  );
}
