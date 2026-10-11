"use client";

import type { ReactNode } from "react";
import { UsersIcon } from "lucide-react";
import Link from "next/link";
import {
  DataTableContainer,
  TableEmptyState,
  TablePagination,
  TableSkeletonRows,
  TableStateRow,
  tableHeadClass,
} from "@/design-system/components/tables";
import { buttonVariants } from "@/design-system/components/buttons";
import { UserAvatar } from "@/features/users/components/user-badges";
import { formatMoney } from "@/lib/format";
import type { LoyaltyCustomerSummary } from "../types/loyalty.types";
import { formatPoints } from "../utils/loyalty-format";

const COLUMN_COUNT = 5;

interface LoyaltyCustomersTableProps {
  customers: LoyaltyCustomerSummary[];
  currency: string;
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

export function LoyaltyCustomersTable({
  customers,
  currency,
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
}: LoyaltyCustomersTableProps) {
  return (
    <DataTableContainer label="Customer points balances" isRefreshing={isRefreshing}>
      <table className="w-full min-w-[720px] text-left text-xs">
        <thead className={tableHeadClass}>
          <tr>
            <th scope="col" className="p-4">Customer</th>
            <th scope="col" className="p-4">Contact</th>
            <th scope="col" className="p-4 text-right">Balance</th>
            <th scope="col" className="p-4 text-right">Value</th>
            <th scope="col" className="p-4 text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>

        {isLoading ? (
          <TableSkeletonRows cols={COLUMN_COUNT} rows={6} leading="avatar" />
        ) : customers.length === 0 ? (
          <TableStateRow colSpan={COLUMN_COUNT}>
            <TableEmptyState icon={UsersIcon} title={emptyTitle} description={emptyDescription} action={emptyAction} />
          </TableStateRow>
        ) : (
          <tbody className="divide-y divide-border/60">
            {customers.map(({ customer, balance, balanceValue }) => (
              <tr key={customer.id} className="transition-colors hover:bg-primary/[0.03]">
                <td className="p-4">
                  <div className="flex items-center gap-2.5">
                    <UserAvatar name={customer.fullName} size="sm" />
                    <span className="max-w-[200px] truncate font-semibold text-foreground">{customer.fullName}</span>
                  </div>
                </td>
                <td className="p-4 text-muted-foreground">
                  <div className="flex flex-col gap-0.5">
                    <span dir="ltr">{customer.phoneE164}</span>
                    {customer.email ? <span className="max-w-[220px] truncate text-[11px]">{customer.email}</span> : null}
                  </div>
                </td>
                <td className="whitespace-nowrap p-4 text-right font-semibold tabular-nums text-foreground">
                  {formatPoints(balance)}
                </td>
                <td className="whitespace-nowrap p-4 text-right tabular-nums text-foreground/85">
                  {formatMoney(balanceValue, currency)}
                </td>
                <td className="p-4 text-right">
                  <Link
                    href={`/loyalty/${customer.id}`}
                    className={buttonVariants({ variant: "outline", size: "xs" })}
                    aria-label={`View points history for ${customer.fullName}`}
                  >
                    History
                  </Link>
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
