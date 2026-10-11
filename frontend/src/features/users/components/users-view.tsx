"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { RotateCwIcon, ShieldIcon, UserPlusIcon, UsersIcon } from "lucide-react";
import { Can } from "@/components/shared/can";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import type { UserListQuery } from "@/services/api/users.api";
import { useUsers } from "../hooks/use-users";
import { userFiltersSchema } from "../schemas/user.schema";
import type { UserFilterValues, UserTab } from "../types/user.types";
import { ROLE_FILTER_LABEL } from "../utils/user-format";
import { emptyFiltersFor, hasActiveUserFilters } from "../utils/user-status";
import { UserFilters } from "./user-filters";
import { UsersAccessGate } from "./users-access-gate";
import { UsersTable } from "./users-table";

const PAGE_SIZE = 10;

const TABS: { value: UserTab; label: string; icon: typeof UsersIcon }[] = [
  { value: "customers", label: "Customers", icon: UsersIcon },
  { value: "admins", label: "Admins", icon: ShieldIcon },
];

export function UsersView({ initialTab = "customers" }: { initialTab?: UserTab }) {
  return (
    <UsersAccessGate>
      <UsersList initialTab={initialTab} />
    </UsersAccessGate>
  );
}

function UsersList({ initialTab }: { initialTab: UserTab }) {
  const router = useRouter();
  const pathname = usePathname();
  const [tab, setTab] = React.useState<UserTab>(initialTab);
  const [filters, setFilters] = React.useState<UserFilterValues>(() => emptyFiltersFor(initialTab));
  const [page, setPage] = React.useState(1);

  const validation = userFiltersSchema.safeParse(filters);
  const searchError = validation.success ? undefined : validation.error.issues[0]?.message;
  const debouncedSearch = useDebouncedValue(validation.success ? validation.data.search : "");

  const query = React.useMemo<UserListQuery>(
    () => ({
      page,
      limit: PAGE_SIZE,
      search: debouncedSearch || undefined,
      role: filters.role,
      status: filters.status || undefined,
    }),
    [page, debouncedSearch, filters.role, filters.status]
  );

  const { data, isPending, error, refetch, isFetching, isPlaceholderData } = useUsers(query);
  const hasFilters = hasActiveUserFilters(filters);
  const roleLabel = tab === "admins" && filters.role === "STAFF" ? "admins" : ROLE_FILTER_LABEL[filters.role].toLowerCase();

  function handleFiltersChange(next: UserFilterValues) {
    setFilters(next);
    setPage(1);
  }

  function handleTabChange(next: UserTab) {
    if (next === tab) return;
    setTab(next);
    setFilters(emptyFiltersFor(next));
    setPage(1);
    router.replace(next === "admins" ? `${pathname}?tab=admins` : pathname, { scroll: false });
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Operations"
        title="Users"
        description="Browse customer and staff accounts, review their activity and control account access."
        actions={
          <>
            <BrandButton
              variant="outline"
              size="sm"
              onClick={() => refetch()}
              isLoading={isFetching && !isPending}
              leftIcon={<RotateCwIcon className="size-3.5" />}
            >
              Refresh
            </BrandButton>
            {tab === "admins" ? (
              <Can permission="users.manage_admins">
                <Link href="/users/admins/create" className={buttonVariants({ variant: "primary", size: "sm" })}>
                  <UserPlusIcon className="size-3.5" aria-hidden="true" />
                  Add admin
                </Link>
              </Can>
            ) : null}
          </>
        }
      />

      <UserTabSwitcher value={tab} onChange={handleTabChange} />

      <UserFilters tab={tab} value={filters} onChange={handleFiltersChange} error={searchError} />

      {error && !data ? (
        <ApiErrorState error={error} resource="users" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <UsersTable
          users={data?.items ?? []}
          isLoading={isPending}
          isRefreshing={isPlaceholderData}
          currentPage={data?.pagination.page ?? 1}
          totalPages={data?.pagination.totalPages ?? 1}
          totalItems={data?.pagination.total ?? 0}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          emptyTitle={hasFilters ? `No matching ${roleLabel}` : `No ${roleLabel} yet`}
          emptyDescription={
            hasFilters
              ? "No accounts match your search or filters. Try a different name, email or phone."
              : tab === "customers"
                ? "Customers appear here once they register on the storefront."
                : `There are no ${roleLabel} accounts.`
          }
          emptyAction={
            hasFilters ? (
              <BrandButton variant="outline" size="sm" onClick={() => handleFiltersChange(emptyFiltersFor(tab))}>
                Clear filters
              </BrandButton>
            ) : undefined
          }
        />
      )}
    </div>
  );
}

function UserTabSwitcher({ value, onChange }: { value: UserTab; onChange: (next: UserTab) => void }) {
  return (
    <div
      role="group"
      aria-label="Account type"
      className="inline-flex w-full rounded-xl border border-border bg-muted/40 p-1 sm:w-auto sm:self-start"
    >
      {TABS.map(({ value: option, label, icon: Icon }) => {
        const active = option === value;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option)}
            className={cn(
              "inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-none",
              active ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            {label}
          </button>
        );
      })}
    </div>
  );
}
