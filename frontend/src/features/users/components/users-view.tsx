"use client";

import * as React from "react";
import { RotateCwIcon } from "lucide-react";
import { useUsers, useUpdateUserStatus } from "../hooks/use-users";
import { UsersTable } from "./users-table";
import { UserDetailSheet } from "./user-detail-sheet";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { SearchInput, FilterSelect } from "@/design-system/components/inputs";
import { BrandButton } from "@/design-system/components/buttons";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import type { UserSummary, UserStatus, UserRole } from "@/types/admin";

const PAGE_SIZE = 10;

export function UsersView() {
  const [search, setSearch] = React.useState("");
  const [status, setStatus] = React.useState<UserStatus | undefined>(undefined);
  const [role, setRole] = React.useState<UserRole>("CUSTOMER");
  const [page, setPage] = React.useState(1);
  const debouncedSearch = useDebouncedValue(search.trim());

  const [selectedUserId, setSelectedUserId] = React.useState<string | null>(null);
  const [userToToggle, setUserToToggle] = React.useState<UserSummary | null>(null);

  const query = React.useMemo(
    () => ({ page, limit: PAGE_SIZE, search: debouncedSearch || undefined, status, role }),
    [page, debouncedSearch, status, role]
  );

  const { data, isPending, error, refetch, isFetching, isPlaceholderData } = useUsers(query);
  const updateStatusMutation = useUpdateUserStatus();

  function handleConfirmToggleStatus() {
    if (!userToToggle) return;
    updateStatusMutation.mutate(
      { id: userToToggle.id, status: userToToggle.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE" },
      { onSettled: () => setUserToToggle(null) },
    );
  }

  const isSuspending = userToToggle?.status === "ACTIVE";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Operations"
        title="Users"
        description="Browse customer and admin accounts and control account access."
        actions={
          <BrandButton
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            isLoading={isFetching && !isPending}
            leftIcon={<RotateCwIcon className="size-3.5" />}
          >
            Refresh
          </BrandButton>
        }
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <SearchInput
          value={search}
          onChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          placeholder="Search by name, phone (+20…), or email"
          wrapperClassName="w-full lg:max-w-md"
        />

        <div className="flex flex-wrap items-center gap-3">
          <FilterSelect
            label="Role"
            value={role}
            onChange={(e) => {
              setRole(e.target.value as UserRole);
              setPage(1);
            }}
          >
            <option value="CUSTOMER">Customers</option>
            <option value="ADMIN">Admins</option>
            <option value="SUPER_ADMIN">Super admins</option>
          </FilterSelect>

          <FilterSelect
            label="Status"
            value={status ?? ""}
            onChange={(e) => {
              setStatus((e.target.value as UserStatus) || undefined);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="SUSPENDED">Suspended</option>
          </FilterSelect>
        </div>
      </div>

      {error && !data ? (
        <ApiErrorState error={error} resource="users" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <UsersTable
          users={data?.items ?? []}
          isLoading={isPending}
          isRefreshing={isPlaceholderData}
          currentPage={data?.pagination?.page ?? 1}
          totalPages={data?.pagination?.totalPages ?? 1}
          totalItems={data?.pagination?.total ?? 0}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          onViewUser={(user) => setSelectedUserId(user.id)}
          onToggleStatus={setUserToToggle}
        />
      )}

      <UserDetailSheet userId={selectedUserId} onClose={() => setSelectedUserId(null)} />

      <ConfirmDialog
        open={Boolean(userToToggle)}
        onOpenChange={(open) => !open && setUserToToggle(null)}
        title={isSuspending ? "Suspend account" : "Activate account"}
        description={
          isSuspending
            ? `${userToToggle?.fullName} will be signed out and unable to log in or place orders.`
            : `${userToToggle?.fullName} will regain access immediately.`
        }
        confirmLabel={isSuspending ? "Suspend" : "Activate"}
        pending={updateStatusMutation.isPending}
        onConfirm={handleConfirmToggleStatus}
      />
    </div>
  );
}
