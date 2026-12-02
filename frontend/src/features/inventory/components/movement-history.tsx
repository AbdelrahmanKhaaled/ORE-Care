"use client";

import { HistoryIcon, UserIcon } from "lucide-react";
import { PermissionLink } from "@/components/shared/permission-link";
import { CardHeading } from "@/design-system/components/cards";
import {
  DataTableContainer,
  TableEmptyState,
  TablePagination,
  TableSkeletonRows,
  TableStateRow,
  tableHeadClass,
} from "@/design-system/components/tables";
import { ApiErrorState } from "@/components/ui/errors";
import { formatDate, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AdminStockMovement } from "@/types/admin";
import { formatDelta } from "../utils/inventory-stock";
import { MovementTypeBadge } from "./inventory-badges";

const COLUMN_COUNT = 6;

function PerformedBy({ movement }: { movement: AdminStockMovement }) {
  if (movement.performer) {
    return (
      <span className="inline-flex items-center gap-1.5 text-foreground/85">
        <span
          aria-hidden="true"
          className="flex size-5 items-center justify-center rounded-full bg-primary/10 text-[10px] font-bold text-primary"
        >
          {movement.performer.fullName.charAt(0).toUpperCase()}
        </span>
        {movement.performer.fullName}
      </span>
    );
  }
  if (movement.orderId) {
    return (
      <PermissionLink
        permission="orders.view"
        href={`/orders/${movement.orderId}`}
        className="text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        fallbackClassName="text-foreground/85"
      >
        Order system
      </PermissionLink>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
      <UserIcon className="size-3" aria-hidden="true" />
      System
    </span>
  );
}

export function MovementHistory({
  movements,
  isLoading,
  isRefreshing,
  error,
  onRetry,
  isRetrying,
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
}: {
  movements: AdminStockMovement[];
  isLoading: boolean;
  isRefreshing?: boolean;
  error: unknown;
  onRetry: () => void;
  isRetrying?: boolean;
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
}) {
  return (
    <section className="flex flex-col gap-4" aria-label="Reservation history">
      <CardHeading
        icon={HistoryIcon}
        tone="violet"
        title="Reservation history"
        description="Local reservations by orders and releases on cancellation — newest first. ERP stock changes arrive through the sync."
        className="border-b-0 pb-0"
      />

      {error && movements.length === 0 && !isLoading ? (
        <ApiErrorState error={error} resource="stock movements" onRetry={onRetry} isRetrying={isRetrying} />
      ) : (
        <DataTableContainer label="Reservation movements" isRefreshing={isRefreshing}>
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead className={tableHeadClass}>
              <tr>
                <th scope="col" className="p-4">Type</th>
                <th scope="col" className="p-4 text-right">Sellable change</th>
                <th scope="col" className="p-4 text-right">Sellable after</th>
                <th scope="col" className="p-4">Note</th>
                <th scope="col" className="p-4">Performed by</th>
                <th scope="col" className="p-4 text-right">Date</th>
              </tr>
            </thead>

            {isLoading ? (
              <TableSkeletonRows cols={COLUMN_COUNT} rows={5} />
            ) : movements.length === 0 ? (
              <TableStateRow colSpan={COLUMN_COUNT}>
                <TableEmptyState
                  icon={HistoryIcon}
                  title="No reservations yet"
                  description="Reservations appear here when orders for this product are placed or cancelled."
                />
              </TableStateRow>
            ) : (
              <tbody className="divide-y divide-border/60">
                {movements.map((movement, index) => (
                  <tr
                    key={movement.id}
                    className="transition-colors animate-in fade-in slide-in-from-bottom-1 hover:bg-primary/[0.03]"
                    style={{ animationDelay: `${Math.min(index, 10) * 30}ms`, animationFillMode: "backwards" }}
                  >
                    <td className="p-4">
                      <MovementTypeBadge type={movement.type} />
                    </td>
                    <td className="p-4 text-right">
                      <span
                        className={cn(
                          "font-mono text-sm font-bold tabular-nums",
                          movement.quantityDelta > 0
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-rose-700 dark:text-rose-400"
                        )}
                      >
                        {formatDelta(movement.quantityDelta)}
                      </span>
                    </td>
                    <td className="p-4 text-right font-mono font-semibold tabular-nums text-foreground">
                      {movement.quantityAfter.toLocaleString()}
                    </td>
                    <td className="max-w-[280px] p-4 text-muted-foreground">
                      {movement.note ? (
                        <span className="line-clamp-2" title={movement.note}>
                          {movement.note}
                        </span>
                      ) : (
                        <span aria-label="No note">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap p-4">
                      <PerformedBy movement={movement} />
                    </td>
                    <td className="whitespace-nowrap p-4 text-right text-muted-foreground">
                      <time dateTime={movement.createdAt} className="flex flex-col items-end">
                        <span className="text-foreground/85">{formatDate(movement.createdAt)}</span>
                        <span className="text-[11px]">{formatTime(movement.createdAt)}</span>
                      </time>
                    </td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>

          {!isLoading && totalItems > 0 ? (
            <TablePagination
              currentPage={currentPage}
              totalPages={totalPages}
              totalItems={totalItems}
              pageSize={pageSize}
              onPageChange={onPageChange}
            />
          ) : null}
        </DataTableContainer>
      )}
    </section>
  );
}
