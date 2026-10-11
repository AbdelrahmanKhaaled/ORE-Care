"use client";

import * as React from "react";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { RotateCwIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { BrandButton } from "@/design-system/components/buttons";
import { SearchInput } from "@/design-system/components/inputs";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { adminKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { useLoyaltyCustomers } from "../hooks/use-loyalty";
import { LOYALTY_SEARCH_MAX, loyaltyCustomerSearchSchema } from "../schemas/loyalty.schema";
import { LoyaltyAccessGate } from "./loyalty-access-gate";
import { LoyaltyCustomersTable } from "./loyalty-customers-table";
import { LoyaltyLedger } from "./loyalty-ledger";

const PAGE_SIZE = 20;

type LoyaltyTab = "transactions" | "customers";

const TABS: Array<{ value: LoyaltyTab; label: string }> = [
  { value: "transactions", label: "Transactions" },
  { value: "customers", label: "Customer balances" },
];

const chipClass =
  "inline-flex shrink-0 items-center whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const activeChip = "border-primary bg-primary font-semibold text-primary-foreground shadow-xs";
const idleChip = "border-border bg-card text-muted-foreground hover:border-primary/30 hover:text-foreground";

export function LoyaltyView() {
  return (
    <LoyaltyAccessGate>
      <LoyaltyOverview />
    </LoyaltyAccessGate>
  );
}

function LoyaltyOverview() {
  const [tab, setTab] = React.useState<LoyaltyTab>("transactions");
  const queryClient = useQueryClient();
  const isFetching = useIsFetching({ queryKey: adminKeys.loyalty.all }) > 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Operations"
        title="Loyalty Points"
        description="Customers earn 20 points per 100 SAR of delivered products and spend 10 points per 1 SAR at checkout. Read-only: points change only through orders."
        actions={
          <BrandButton
            variant="outline"
            size="sm"
            onClick={() => queryClient.invalidateQueries({ queryKey: adminKeys.loyalty.all })}
            isLoading={isFetching}
            leftIcon={<RotateCwIcon className="size-3.5" />}
          >
            Refresh
          </BrandButton>
        }
      />

      <div role="group" aria-label="Loyalty view" className="flex gap-1.5">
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

      {tab === "transactions" ? <LoyaltyLedger /> : <CustomerBalances />}
    </div>
  );
}

function CustomerBalances() {
  const [search, setSearch] = React.useState("");
  const [page, setPage] = React.useState(1);

  const validation = loyaltyCustomerSearchSchema.safeParse(search);
  const searchError = validation.success ? undefined : validation.error.issues[0]?.message;
  const debouncedSearch = useDebouncedValue(validation.success ? validation.data : "");

  const query = React.useMemo(
    () => ({ page, limit: PAGE_SIZE, ...(debouncedSearch && { search: debouncedSearch }) }),
    [page, debouncedSearch]
  );
  const { data, isPending, error, refetch, isFetching, isPlaceholderData } = useLoyaltyCustomers(query);
  const hasSearch = search.trim() !== "";

  function changeSearch(next: string) {
    setSearch(next);
    setPage(1);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <SearchInput
          value={search}
          onChange={changeSearch}
          placeholder="Search customer name, phone or email"
          maxLength={LOYALTY_SEARCH_MAX}
          aria-label="Search customers"
          aria-invalid={searchError ? true : undefined}
          aria-describedby={searchError ? "loyalty-customer-search-error" : undefined}
          wrapperClassName="w-full lg:max-w-md"
        />
        {searchError ? (
          <p id="loyalty-customer-search-error" role="alert" className="text-[11px] font-medium text-destructive">
            {searchError}
          </p>
        ) : null}
      </div>

      {error && !data ? (
        <ApiErrorState error={error} resource="customer balances" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <LoyaltyCustomersTable
          customers={data?.items ?? []}
          currency={data?.currency ?? "SAR"}
          isLoading={isPending}
          isRefreshing={isPlaceholderData}
          currentPage={data?.pagination.page ?? 1}
          totalPages={data?.pagination.totalPages ?? 1}
          totalItems={data?.pagination.total ?? 0}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          emptyTitle={hasSearch ? "No matching customers" : "No customers yet"}
          emptyDescription={
            hasSearch
              ? "No customer matches that name, phone or email."
              : "Customer accounts and their points balances appear here."
          }
          emptyAction={
            hasSearch ? (
              <BrandButton variant="outline" size="sm" onClick={() => changeSearch("")}>
                Clear search
              </BrandButton>
            ) : undefined
          }
        />
      )}
    </div>
  );
}
