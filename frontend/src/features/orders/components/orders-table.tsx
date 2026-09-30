"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { EyeIcon, ShoppingBagIcon } from "lucide-react";
import {
  DataTableContainer,
  TableEmptyState,
  TablePagination,
  TableSkeletonRows,
  TableStateRow,
  tableHeadClass,
} from "@/design-system/components/tables";
import { OrderStatusBadge } from "@/design-system/components/badges";
import { buttonVariants } from "@/design-system/components/buttons";
import { formatDate, formatMoney, formatTime } from "@/lib/format";
import type { OrderSummary } from "@/types/admin";
import { PaymentMethodLabel, PaymentStatusBadge } from "./order-badges";
import { OrderStatusActions } from "./order-status-actions";

const COLUMNS = 9;

interface OrdersTableProps {
  orders: OrderSummary[];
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

export function OrdersTable({
  orders,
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
}: OrdersTableProps) {
  const router = useRouter();

  return (
    <DataTableContainer label="Orders" isRefreshing={isRefreshing}>
      <table className="w-full min-w-[1080px] text-left text-xs">
        <thead className={tableHeadClass}>
          <tr>
            <th scope="col" className="p-4">Order number</th>
            <th scope="col" className="p-4">Customer</th>
            <th scope="col" className="p-4 text-center">Items</th>
            <th scope="col" className="p-4 text-right">Total</th>
            <th scope="col" className="p-4">Payment method</th>
            <th scope="col" className="p-4">Payment status</th>
            <th scope="col" className="p-4">Order status</th>
            <th scope="col" className="p-4">Created</th>
            <th scope="col" className="p-4 text-right">Actions</th>
          </tr>
        </thead>

        {isLoading ? (
          <TableSkeletonRows cols={COLUMNS} rows={6} />
        ) : orders.length === 0 ? (
          <TableStateRow colSpan={COLUMNS}>
            <TableEmptyState icon={ShoppingBagIcon} title={emptyTitle} description={emptyDescription} action={emptyAction} />
          </TableStateRow>
        ) : (
          <tbody className="divide-y divide-border/60">
            {orders.map((order) => (
              <tr
                key={order.id}
                className="group cursor-pointer transition-colors hover:bg-primary/[0.03]"
                onClick={() => router.push(`/orders/${order.id}`)}
              >
                <td className="p-4">
                  <span className="font-mono text-[13px] font-bold text-foreground transition-colors group-hover:text-primary">
                    {order.orderNumber}
                  </span>
                </td>
                <td className="p-4">
                  <div className="flex min-w-0 flex-col">
                    <span className="max-w-44 truncate font-semibold text-foreground">{order.customerName}</span>
                    <span className="text-[11px] tabular-nums text-muted-foreground">{order.customerPhone}</span>
                  </div>
                </td>
                <td className="p-4 text-center">
                  <span className="inline-flex min-w-7 justify-center rounded-md bg-muted px-1.5 py-0.5 font-semibold tabular-nums text-foreground">
                    {order.itemCount}
                  </span>
                </td>
                <td className="whitespace-nowrap p-4 text-right font-bold tabular-nums text-foreground">
                  {formatMoney(order.totalAmount, order.currency)}
                </td>
                <td className="p-4">
                  <PaymentMethodLabel method={order.paymentMethod} />
                </td>
                <td className="p-4">
                  <PaymentStatusBadge status={order.paymentStatus} />
                </td>
                <td className="p-4">
                  <OrderStatusBadge status={order.status} />
                </td>
                <td className="whitespace-nowrap p-4 text-muted-foreground">
                  {formatDate(order.placedAt)}
                  <div className="text-[10px] text-muted-foreground/80">{formatTime(order.placedAt)}</div>
                </td>
                <td className="p-4" onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center justify-end gap-1.5">
                    <OrderStatusActions order={order} variant="compact" />
                    <Link
                      href={`/orders/${order.id}`}
                      className={buttonVariants({ variant: "outline", size: "xs" })}
                      aria-label={`View order ${order.orderNumber}`}
                    >
                      <EyeIcon className="size-3" aria-hidden="true" />
                      View
                    </Link>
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
