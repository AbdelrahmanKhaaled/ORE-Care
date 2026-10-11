"use client";

import * as React from "react";
import Link from "next/link";
import { FilterXIcon, HistoryIcon } from "lucide-react";
import { PermissionLink } from "@/components/shared/permission-link";
import { ApiErrorState } from "@/components/ui/errors";
import { OrderStatusBadge } from "@/design-system/components/badges";
import { BrandButton } from "@/design-system/components/buttons";
import { SearchInput } from "@/design-system/components/inputs";
import {
  DataTableContainer,
  TableEmptyState,
  TablePagination,
  TableSkeletonRows,
  TableStateRow,
  tableHeadClass,
} from "@/design-system/components/tables";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { formatDate, formatMoney, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CouponRedemptionListQuery } from "@/services/api/coupons.api";
import { useCouponRedemptions } from "../hooks/use-coupons";
import { COUPON_SEARCH_MAX, redemptionFiltersSchema } from "../schemas/coupon.schema";
import type { CouponRedemptionItem, RedemptionFilterValues } from "../types/coupon.types";
import { EMPTY_REDEMPTION_FILTERS, hasActiveFilters, toRedemptionQuery } from "../utils/coupon-format";

const PAGE_SIZE = 20;

const dateInputClass =
  "h-9 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground shadow-2xs focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30 aria-invalid:border-destructive aria-invalid:ring-destructive/20";

const linkClass =
  "font-semibold text-foreground underline-offset-2 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Redemption history with search and date filters; scoped to one coupon when `couponId` is set. */
export function CouponRedemptions({ couponId }: { couponId?: string }) {
  const [filters, setFilters] = React.useState<RedemptionFilterValues>(EMPTY_REDEMPTION_FILTERS);
  const [applied, setApplied] = React.useState<RedemptionFilterValues>(EMPTY_REDEMPTION_FILTERS);
  const [page, setPage] = React.useState(1);
  const [today] = React.useState(todayUtc);

  const validation = redemptionFiltersSchema.safeParse(filters);
  const errors: { search?: string; range?: string } = {};
  if (!validation.success) {
    for (const issue of validation.error.issues) {
      if (issue.path[0] === "search") errors.search ??= issue.message;
      else errors.range ??= issue.message;
    }
  }

  // Keep querying with the last valid filters while the admin fixes an invalid one.
  if (validation.success && JSON.stringify(validation.data) !== JSON.stringify(applied)) {
    setApplied(validation.data);
  }

  const debouncedSearch = useDebouncedValue(applied.search);
  const query = React.useMemo<CouponRedemptionListQuery>(
    () => ({
      page,
      limit: PAGE_SIZE,
      ...(couponId && { couponId }),
      ...toRedemptionQuery({ from: applied.from, to: applied.to }, debouncedSearch),
    }),
    [page, couponId, debouncedSearch, applied.from, applied.to]
  );

  const { data, isPending, error, refetch, isFetching, isPlaceholderData } = useCouponRedemptions(query);
  const hasFilters = hasActiveFilters(filters);

  function changeFilters(next: RedemptionFilterValues) {
    setFilters(next);
    setPage(1);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-xs sm:p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <SearchInput
              value={filters.search}
              onChange={(search) => changeFilters({ ...filters, search })}
              placeholder={couponId ? "Search customer, phone or order number" : "Search code, customer, phone or order"}
              maxLength={COUPON_SEARCH_MAX}
              aria-label="Search redemptions"
              aria-invalid={errors.search ? true : undefined}
              wrapperClassName="w-full sm:w-72"
            />
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">From</span>
              <input
                type="date"
                value={filters.from}
                max={filters.to || today}
                onChange={(event) => changeFilters({ ...filters, from: event.target.value })}
                aria-invalid={errors.range ? true : undefined}
                aria-describedby={errors.range ? "redemption-range-error" : undefined}
                className={dateInputClass}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">To</span>
              <input
                type="date"
                value={filters.to}
                min={filters.from || undefined}
                max={today}
                onChange={(event) => changeFilters({ ...filters, to: event.target.value })}
                aria-invalid={errors.range ? true : undefined}
                aria-describedby={errors.range ? "redemption-range-error" : undefined}
                className={dateInputClass}
              />
            </label>
          </div>
          {hasFilters ? (
            <BrandButton
              variant="ghost"
              size="sm"
              onClick={() => changeFilters(EMPTY_REDEMPTION_FILTERS)}
              leftIcon={<FilterXIcon className="size-3.5" />}
            >
              Clear filters
            </BrandButton>
          ) : null}
        </div>
        {errors.search ? (
          <p role="alert" className="text-[11px] font-medium text-destructive">
            {errors.search}
          </p>
        ) : null}
        {errors.range ? (
          <p id="redemption-range-error" role="alert" className="text-[11px] font-medium text-destructive">
            {errors.range} — showing results for the last valid filters.
          </p>
        ) : null}
        <p className="text-[11px] text-muted-foreground">Dates are whole days in UTC.</p>
      </div>

      {error && !data ? (
        <ApiErrorState error={error} resource="coupon redemptions" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <RedemptionsTable
          redemptions={data?.items ?? []}
          showCoupon={!couponId}
          isLoading={isPending}
          isRefreshing={isPlaceholderData}
          currentPage={data?.pagination.page ?? 1}
          totalPages={data?.pagination.totalPages ?? 1}
          totalItems={data?.pagination.total ?? 0}
          onPageChange={setPage}
          emptyTitle={hasFilters ? "No matching redemptions" : "No redemptions yet"}
          emptyDescription={
            hasFilters
              ? "No redemptions match these filters. Try widening the date range or clearing filters."
              : "Each order placed with a coupon appears here."
          }
        />
      )}
    </div>
  );
}

interface RedemptionsTableProps {
  redemptions: CouponRedemptionItem[];
  showCoupon: boolean;
  isLoading: boolean;
  isRefreshing?: boolean;
  currentPage: number;
  totalPages: number;
  totalItems: number;
  onPageChange: (page: number) => void;
  emptyTitle: string;
  emptyDescription: string;
}

function RedemptionsTable({
  redemptions,
  showCoupon,
  isLoading,
  isRefreshing,
  currentPage,
  totalPages,
  totalItems,
  onPageChange,
  emptyTitle,
  emptyDescription,
}: RedemptionsTableProps) {
  const columns = showCoupon ? 6 : 5;

  return (
    <DataTableContainer label="Coupon redemptions" isRefreshing={isRefreshing}>
      <table className="w-full min-w-[820px] text-left text-xs">
        <thead className={tableHeadClass}>
          <tr>
            <th scope="col" className="p-4">Date</th>
            {showCoupon ? <th scope="col" className="p-4">Coupon</th> : null}
            <th scope="col" className="p-4">Customer</th>
            <th scope="col" className="p-4">Order</th>
            <th scope="col" className="p-4 text-right">Discount</th>
            <th scope="col" className="p-4 text-right">Order total</th>
          </tr>
        </thead>

        {isLoading ? (
          <TableSkeletonRows cols={columns} rows={6} />
        ) : redemptions.length === 0 ? (
          <TableStateRow colSpan={columns}>
            <TableEmptyState icon={HistoryIcon} title={emptyTitle} description={emptyDescription} />
          </TableStateRow>
        ) : (
          <tbody className="divide-y divide-border/60">
            {redemptions.map((entry) => (
              <tr key={entry.id} className="align-top transition-colors hover:bg-primary/[0.03]">
                <td className="whitespace-nowrap p-4 text-muted-foreground">
                  <time dateTime={entry.createdAt} className="flex flex-col">
                    <span className="text-foreground/85">{formatDate(entry.createdAt)}</span>
                    <span className="text-[11px]">{formatTime(entry.createdAt)}</span>
                  </time>
                </td>
                {showCoupon ? (
                  <td className="p-4">
                    <Link href={`/coupons/${entry.couponId}`} className={cn(linkClass, "font-mono")}>
                      {entry.couponCode}
                    </Link>
                  </td>
                ) : null}
                <td className="p-4">
                  <div className="flex flex-col gap-0.5">
                    <PermissionLink
                      permission="users.view"
                      href={`/users/${entry.customer.id}`}
                      className={cn(linkClass, "max-w-[180px] truncate")}
                      fallbackClassName="max-w-[180px] truncate font-semibold text-foreground"
                    >
                      {entry.customer.fullName}
                    </PermissionLink>
                    <span className="text-[11px] text-muted-foreground" dir="ltr">
                      {entry.customer.phone}
                    </span>
                  </div>
                </td>
                <td className="p-4">
                  <div className="flex flex-col items-start gap-1">
                    <PermissionLink
                      permission="orders.view"
                      href={`/orders/${entry.order.id}`}
                      className={linkClass}
                      fallbackClassName="font-semibold text-foreground"
                    >
                      {entry.order.orderNumber}
                    </PermissionLink>
                    <OrderStatusBadge status={entry.order.status} />
                  </div>
                </td>
                <td className="whitespace-nowrap p-4 text-right font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {entry.discountAmount > 0 ? `− ${formatMoney(entry.discountAmount)}` : "Free delivery"}
                </td>
                <td className="whitespace-nowrap p-4 text-right tabular-nums text-foreground/85">
                  {formatMoney(entry.order.totalAmount)}
                </td>
              </tr>
            ))}
          </tbody>
        )}
      </table>

      {!isLoading && totalItems > 0 && (
        <TablePagination
          currentPage={currentPage}
          totalPages={totalPages}
          totalItems={totalItems}
          pageSize={PAGE_SIZE}
          onPageChange={onPageChange}
        />
      )}
    </DataTableContainer>
  );
}
