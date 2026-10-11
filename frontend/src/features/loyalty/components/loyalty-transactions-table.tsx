"use client";

import type { ReactNode } from "react";
import { HistoryIcon } from "lucide-react";
import Link from "next/link";
import { PermissionLink } from "@/components/shared/permission-link";
import { StatusBadge } from "@/design-system/components/badges";
import {
  DataTableContainer,
  TableEmptyState,
  TablePagination,
  TableSkeletonRows,
  TableStateRow,
  tableHeadClass,
} from "@/design-system/components/tables";
import { formatDate, formatMoney, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { LoyaltyTransactionItem, LoyaltyTransactionType } from "../types/loyalty.types";
import { LOYALTY_TYPE_LABEL, formatPoints, formatPointsDelta, loyaltyEntryLabel } from "../utils/loyalty-format";

const TYPE_VARIANT: Record<LoyaltyTransactionType, "delivered" | "confirmed" | "cancelled"> = {
  EARN: "delivered",
  REDEEM: "confirmed",
  REVERSAL: "cancelled",
};

const linkClass =
  "font-semibold text-foreground underline-offset-2 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

interface LoyaltyTransactionsTableProps {
  transactions: LoyaltyTransactionItem[];
  currency: string;
  /** Hidden on a customer's own page, where every row is theirs. */
  showCustomer: boolean;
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

export function LoyaltyTransactionsTable({
  transactions,
  currency,
  showCustomer,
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
}: LoyaltyTransactionsTableProps) {
  const columns = showCustomer ? 7 : 6;

  return (
    <DataTableContainer label="Points transactions" isRefreshing={isRefreshing}>
      <table className="w-full min-w-[880px] text-left text-xs">
        <thead className={tableHeadClass}>
          <tr>
            <th scope="col" className="p-4">Date</th>
            {showCustomer ? <th scope="col" className="p-4">Customer</th> : null}
            <th scope="col" className="p-4">Type</th>
            <th scope="col" className="p-4 text-right">Points</th>
            <th scope="col" className="p-4 text-right">Amount</th>
            <th scope="col" className="p-4">Order</th>
            <th scope="col" className="p-4 text-right">Balance after</th>
          </tr>
        </thead>

        {isLoading ? (
          <TableSkeletonRows cols={columns} rows={6} />
        ) : transactions.length === 0 ? (
          <TableStateRow colSpan={columns}>
            <TableEmptyState icon={HistoryIcon} title={emptyTitle} description={emptyDescription} action={emptyAction} />
          </TableStateRow>
        ) : (
          <tbody className="divide-y divide-border/60">
            {transactions.map((entry) => (
              <tr key={entry.id} className="align-top transition-colors hover:bg-primary/[0.03]">
                <td className="whitespace-nowrap p-4 text-muted-foreground">
                  <time dateTime={entry.createdAt} className="flex flex-col">
                    <span className="text-foreground/85">{formatDate(entry.createdAt)}</span>
                    <span className="text-[11px]">{formatTime(entry.createdAt)}</span>
                  </time>
                </td>

                {showCustomer ? (
                  <td className="p-4">
                    <div className="flex flex-col gap-0.5">
                      <Link href={`/loyalty/${entry.customer.id}`} className={cn(linkClass, "max-w-[180px] truncate")}>
                        {entry.customer.fullName}
                      </Link>
                      <span className="text-[11px] text-muted-foreground" dir="ltr">{entry.customer.phoneE164}</span>
                    </div>
                  </td>
                ) : null}

                <td className="p-4">
                  <div className="flex flex-col items-start gap-1">
                    <StatusBadge variant={TYPE_VARIANT[entry.type]}>{LOYALTY_TYPE_LABEL[entry.type]}</StatusBadge>
                    <span className="text-[11px] text-muted-foreground">{loyaltyEntryLabel(entry)}</span>
                  </div>
                </td>

                <td
                  className={cn(
                    "whitespace-nowrap p-4 text-right font-semibold tabular-nums",
                    entry.pointsDelta > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400"
                  )}
                >
                  {formatPointsDelta(entry.pointsDelta)}
                </td>

                <td className="whitespace-nowrap p-4 text-right tabular-nums text-foreground/85">
                  {formatMoney(entry.monetaryAmount, currency)}
                </td>

                <td className="p-4">
                  {entry.order ? (
                    <PermissionLink
                      permission="orders.view"
                      href={`/orders/${entry.order.id}`}
                      className={linkClass}
                      fallbackClassName="font-semibold text-foreground"
                    >
                      {entry.order.orderNumber}
                    </PermissionLink>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>

                <td className="whitespace-nowrap p-4 text-right tabular-nums text-foreground/85">
                  {formatPoints(entry.balanceAfter)}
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
