"use client";

import * as React from "react";
import { ApiErrorState } from "@/components/ui/errors";
import { BrandButton } from "@/design-system/components/buttons";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import type { LoyaltyTransactionListQuery } from "@/services/api/loyalty.api";
import { useLoyaltyTransactions } from "../hooks/use-loyalty";
import { loyaltyTransactionFiltersSchema } from "../schemas/loyalty.schema";
import type { LoyaltyTransactionFilterValues } from "../types/loyalty.types";
import { EMPTY_LOYALTY_FILTERS, hasActiveLoyaltyFilters, toLoyaltyTransactionQuery } from "../utils/loyalty-format";
import { LoyaltyTransactionFilters, type LoyaltyFilterErrors } from "./loyalty-transaction-filters";
import { LoyaltyTransactionsTable } from "./loyalty-transactions-table";

const PAGE_SIZE = 20;

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Points ledger with type and date filters; scoped to one customer when `userId` is set. */
export function LoyaltyLedger({ userId }: { userId?: string }) {
  const [filters, setFilters] = React.useState<LoyaltyTransactionFilterValues>(EMPTY_LOYALTY_FILTERS);
  const [applied, setApplied] = React.useState<LoyaltyTransactionFilterValues>(EMPTY_LOYALTY_FILTERS);
  const [page, setPage] = React.useState(1);
  const [today] = React.useState(todayUtc);

  const validation = loyaltyTransactionFiltersSchema.safeParse(filters);
  const errors: LoyaltyFilterErrors = {};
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

  const query = React.useMemo<LoyaltyTransactionListQuery>(
    () => ({
      page,
      limit: PAGE_SIZE,
      ...(userId && { userId }),
      ...toLoyaltyTransactionQuery({ type: applied.type, from: applied.from, to: applied.to }, debouncedSearch),
    }),
    [page, userId, debouncedSearch, applied.type, applied.from, applied.to]
  );

  const { data, isPending, error, refetch, isFetching, isPlaceholderData } = useLoyaltyTransactions(query);
  const hasFilters = hasActiveLoyaltyFilters(filters);

  function handleFiltersChange(next: LoyaltyTransactionFilterValues) {
    setFilters(next);
    setPage(1);
  }

  return (
    <div className="flex flex-col gap-4">
      <LoyaltyTransactionFilters
        value={filters}
        today={today}
        errors={errors}
        onChange={handleFiltersChange}
        showSearch={!userId}
      />

      {error && !data ? (
        <ApiErrorState error={error} resource="points transactions" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <LoyaltyTransactionsTable
          transactions={data?.items ?? []}
          currency={data?.currency ?? "SAR"}
          showCustomer={!userId}
          isLoading={isPending}
          isRefreshing={isPlaceholderData}
          currentPage={data?.pagination.page ?? 1}
          totalPages={data?.pagination.totalPages ?? 1}
          totalItems={data?.pagination.total ?? 0}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          emptyTitle={hasFilters ? "No matching transactions" : "No points activity yet"}
          emptyDescription={
            hasFilters
              ? "No points transactions match these filters. Try widening the date range or clearing filters."
              : "Points are earned when an order is delivered and used at checkout. Activity appears here."
          }
          emptyAction={
            hasFilters ? (
              <BrandButton variant="outline" size="sm" onClick={() => handleFiltersChange(EMPTY_LOYALTY_FILTERS)}>
                Clear filters
              </BrandButton>
            ) : undefined
          }
        />
      )}
    </div>
  );
}
