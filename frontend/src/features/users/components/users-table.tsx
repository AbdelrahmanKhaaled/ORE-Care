"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { EyeIcon, UsersIcon } from "lucide-react";
import {
  DataTableContainer,
  TableEmptyState,
  TablePagination,
  TableSkeletonRows,
  TableStateRow,
  tableHeadClass,
} from "@/design-system/components/tables";
import { buttonVariants } from "@/design-system/components/buttons";
import { formatDate } from "@/lib/format";
import { useAuthStore } from "@/stores/auth.store";
import type { UserSummary } from "@/types/admin";
import { RoleBadge, UserAvatar, UserStatusBadge, YouBadge } from "./user-badges";
import { UserStatusAction } from "./user-status-action";

const COLUMN_COUNT = 7;

interface UsersTableProps {
  users: UserSummary[];
  isLoading: boolean;
  isRefreshing?: boolean;
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  emptyTitle: string;
  emptyDescription: string;
  emptyAction?: ReactNode;
}

export function UsersTable({
  users,
  isLoading,
  isRefreshing,
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  emptyTitle,
  emptyDescription,
  emptyAction,
}: UsersTableProps) {
  const currentUserId = useAuthStore((state) => state.user?.id);

  return (
    <DataTableContainer label="Users" isRefreshing={isRefreshing}>
      <table className="w-full min-w-[920px] text-left text-xs">
        <thead className={tableHeadClass}>
          <tr>
            <th scope="col" className="p-4">Name</th>
            <th scope="col" className="p-4">Email</th>
            <th scope="col" className="p-4">Phone</th>
            <th scope="col" className="p-4">Role</th>
            <th scope="col" className="p-4">Status</th>
            <th scope="col" className="p-4">Registered</th>
            <th scope="col" className="p-4 text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>

        {isLoading ? (
          <TableSkeletonRows cols={COLUMN_COUNT} rows={6} leading="avatar" />
        ) : users.length === 0 ? (
          <TableStateRow colSpan={COLUMN_COUNT}>
            <TableEmptyState icon={UsersIcon} title={emptyTitle} description={emptyDescription} action={emptyAction} />
          </TableStateRow>
        ) : (
          <tbody className="divide-y divide-border/60">
            {users.map((user, index) => (
              <tr
                key={user.id}
                className="group transition-colors animate-in fade-in hover:bg-primary/[0.03]"
                style={{ animationDelay: `${Math.min(index, 10) * 25}ms`, animationFillMode: "backwards" }}
              >
                <td className="p-4">
                  <div className="flex items-center gap-3">
                    <UserAvatar name={user.fullName} size="sm" className="transition-transform group-hover:scale-105" />
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Link
                        href={`/users/${user.id}`}
                        className="max-w-[200px] truncate font-semibold text-foreground underline-offset-2 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {user.fullName}
                      </Link>
                      {user.id === currentUserId ? <YouBadge /> : null}
                    </div>
                  </div>
                </td>

                <td className="max-w-[220px] truncate p-4 text-muted-foreground">
                  {user.email ?? <span className="italic text-muted-foreground/70">Not provided</span>}
                </td>

                <td className="whitespace-nowrap p-4 font-mono text-[11px] font-medium text-foreground" dir="ltr">
                  {user.phoneE164}
                </td>

                <td className="p-4">
                  <RoleBadge role={user.role} />
                </td>

                <td className="p-4">
                  <UserStatusBadge status={user.status} />
                </td>

                <td className="whitespace-nowrap p-4 text-muted-foreground">
                  <time dateTime={user.createdAt}>{formatDate(user.createdAt)}</time>
                </td>

                <td className="p-4 text-right">
                  <div className="flex items-center justify-end gap-1.5">
                    <Link
                      href={`/users/${user.id}`}
                      className={buttonVariants({ variant: "outline", size: "iconSm" })}
                      aria-label={`View ${user.fullName}`}
                      title={`View ${user.fullName}`}
                    >
                      <EyeIcon className="size-3.5" aria-hidden="true" />
                    </Link>
                    <UserStatusAction user={user} compact />
                  </div>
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
          pageSize={pageSize}
          onPageChange={onPageChange}
        />
      )}
    </DataTableContainer>
  );
}
