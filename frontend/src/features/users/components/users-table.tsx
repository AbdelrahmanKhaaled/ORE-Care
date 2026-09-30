"use client";

import { EyeIcon, ShieldAlertIcon, ShieldCheckIcon, UsersIcon } from "lucide-react";
import {
  DataTableContainer,
  TableEmptyState,
  TablePagination,
  TableSkeletonRows,
  TableStateRow,
  tableHeadClass,
} from "@/design-system/components/tables";
import { StatusBadge } from "@/design-system/components/badges";
import { BrandButton } from "@/design-system/components/buttons";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { formatDate, humanizeEnum } from "@/lib/format";
import type { UserSummary } from "@/types/admin";

interface UsersTableProps {
  users: UserSummary[];
  isLoading: boolean;
  isRefreshing?: boolean;
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onViewUser: (user: UserSummary) => void;
  onToggleStatus: (user: UserSummary) => void;
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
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
  onViewUser,
  onToggleStatus,
}: UsersTableProps) {
  return (
    <DataTableContainer label="Users" isRefreshing={isRefreshing}>
      <table className="w-full min-w-[860px] text-left text-xs">
        <thead className={tableHeadClass}>
          <tr>
            <th scope="col" className="p-4">User</th>
            <th scope="col" className="p-4">Contact</th>
            <th scope="col" className="p-4">Role</th>
            <th scope="col" className="p-4">Status</th>
            <th scope="col" className="p-4">Orders</th>
            <th scope="col" className="p-4">Joined</th>
            <th scope="col" className="p-4 text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>

        {isLoading ? (
          <TableSkeletonRows cols={7} rows={6} leading="avatar" />
        ) : users.length === 0 ? (
          <TableStateRow colSpan={7}>
            <TableEmptyState
              icon={UsersIcon}
              title="No users found"
              description="No accounts match your search, role, or status filter."
            />
          </TableStateRow>
        ) : (
          <tbody className="divide-y divide-border/60">
            {users.map((user) => (
              <tr key={user.id} className="transition-colors hover:bg-primary/[0.03]">
                <td className="p-4">
                  <div className="flex items-center gap-3">
                    <Avatar size="sm">
                      <AvatarFallback className="bg-primary/10 font-bold text-primary">
                        {initials(user.fullName)}
                      </AvatarFallback>
                    </Avatar>
                    <span className="max-w-[200px] truncate font-semibold text-foreground">{user.fullName}</span>
                  </div>
                </td>

                <td className="p-4">
                  <div className="flex flex-col text-[11px]">
                    <span className="font-mono font-medium text-foreground" dir="ltr">{user.phoneE164}</span>
                    <span className="max-w-[220px] truncate text-muted-foreground">{user.email ?? "No email"}</span>
                  </div>
                </td>

                <td className="p-4">
                  <StatusBadge
                    variant={user.role === "SUPER_ADMIN" ? "superAdmin" : user.role === "ADMIN" ? "admin" : "customer"}
                    dot={false}
                  >
                    {humanizeEnum(user.role)}
                  </StatusBadge>
                </td>

                <td className="p-4">
                  <StatusBadge variant={user.status === "ACTIVE" ? "active" : "suspended"}>
                    {humanizeEnum(user.status)}
                  </StatusBadge>
                </td>

                <td className="p-4 font-semibold tabular-nums text-foreground">{user.orderCount}</td>

                <td className="whitespace-nowrap p-4 text-muted-foreground">{formatDate(user.createdAt)}</td>

                <td className="p-4 text-right">
                  <div className="flex items-center justify-end gap-1.5">
                    <BrandButton
                      variant="outline"
                      size="iconSm"
                      onClick={() => onViewUser(user)}
                      title={`View ${user.fullName}`}
                    >
                      <EyeIcon className="size-3.5" aria-hidden="true" />
                    </BrandButton>

                    {user.role === "CUSTOMER" && (
                      <BrandButton
                        variant={user.status === "ACTIVE" ? "dangerOutline" : "brandOutline"}
                        size="iconSm"
                        onClick={() => onToggleStatus(user)}
                        title={user.status === "ACTIVE" ? `Suspend ${user.fullName}` : `Activate ${user.fullName}`}
                      >
                        {user.status === "ACTIVE" ? (
                          <ShieldAlertIcon className="size-3.5" aria-hidden="true" />
                        ) : (
                          <ShieldCheckIcon className="size-3.5" aria-hidden="true" />
                        )}
                      </BrandButton>
                    )}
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
