"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { PencilIcon, PowerIcon, PowerOffIcon, TicketPercentIcon } from "lucide-react";
import {
  DataTableContainer,
  TableEmptyState,
  TablePagination,
  TableSkeletonRows,
  TableStateRow,
  tableHeadClass,
} from "@/design-system/components/tables";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { Can } from "@/components/shared/can";
import { formatDate, formatMoney } from "@/lib/format";
import type { CouponItem } from "../types/coupon.types";
import { COUPON_TYPE_LABEL, couponUsageLabel, couponValueLabel } from "../utils/coupon-format";
import { CouponStatusBadge } from "./coupon-status-badge";

const COLUMN_COUNT = 7;

const linkClass =
  "font-mono font-semibold text-foreground underline-offset-2 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

interface CouponsTableProps {
  coupons: CouponItem[];
  isLoading: boolean;
  isRefreshing?: boolean;
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onToggle: (coupon: CouponItem) => void;
  togglingId: string | null;
  emptyTitle: string;
  emptyDescription: string;
  emptyAction?: ReactNode;
}

function validityLabel(coupon: CouponItem): string {
  if (!coupon.startsAt && !coupon.endsAt) return "Always";
  if (!coupon.endsAt) return `From ${formatDate(coupon.startsAt)}`;
  if (!coupon.startsAt) return `Until ${formatDate(coupon.endsAt)}`;
  return `${formatDate(coupon.startsAt)} – ${formatDate(coupon.endsAt)}`;
}

export function CouponsTable({
  coupons,
  isLoading,
  isRefreshing,
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  onToggle,
  togglingId,
  emptyTitle,
  emptyDescription,
  emptyAction,
}: CouponsTableProps) {
  return (
    <DataTableContainer label="Coupons" isRefreshing={isRefreshing}>
      <table className="w-full min-w-[920px] text-left text-xs">
        <thead className={tableHeadClass}>
          <tr>
            <th scope="col" className="p-4">Code</th>
            <th scope="col" className="p-4">Discount</th>
            <th scope="col" className="p-4">Minimum order</th>
            <th scope="col" className="p-4 text-right">Used</th>
            <th scope="col" className="p-4">Valid</th>
            <th scope="col" className="p-4">Status</th>
            <th scope="col" className="p-4 text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>

        {isLoading ? (
          <TableSkeletonRows cols={COLUMN_COUNT} rows={6} />
        ) : coupons.length === 0 ? (
          <TableStateRow colSpan={COLUMN_COUNT}>
            <TableEmptyState icon={TicketPercentIcon} title={emptyTitle} description={emptyDescription} action={emptyAction} />
          </TableStateRow>
        ) : (
          <tbody className="divide-y divide-border/60">
            {coupons.map((coupon) => (
              <tr key={coupon.id} className="transition-colors hover:bg-primary/[0.03]">
                <td className="p-4">
                  <div className="flex max-w-[220px] flex-col gap-0.5">
                    <Link href={`/coupons/${coupon.id}`} className={linkClass}>
                      {coupon.code}
                    </Link>
                    {coupon.description ? (
                      <span className="truncate text-[11px] text-muted-foreground">{coupon.description}</span>
                    ) : null}
                  </div>
                </td>
                <td className="p-4">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-semibold text-foreground">{couponValueLabel(coupon)}</span>
                    <span className="text-[11px] text-muted-foreground">{COUPON_TYPE_LABEL[coupon.discountType]}</span>
                  </div>
                </td>
                <td className="whitespace-nowrap p-4 tabular-nums text-foreground/85">
                  {coupon.minOrderAmount === null ? "—" : formatMoney(coupon.minOrderAmount)}
                </td>
                <td className="whitespace-nowrap p-4 text-right font-semibold tabular-nums text-foreground">
                  {couponUsageLabel(coupon)}
                </td>
                <td className="whitespace-nowrap p-4 text-muted-foreground">{validityLabel(coupon)}</td>
                <td className="p-4">
                  <CouponStatusBadge status={coupon.status} />
                </td>
                <td className="p-4 text-right">
                  <div className="flex items-center justify-end gap-1.5">
                    <Can permission="coupons.update">
                      <Link
                        href={`/coupons/${coupon.id}/edit`}
                        className={buttonVariants({ variant: "outline", size: "iconSm" })}
                        aria-label={`Edit ${coupon.code}`}
                        title={`Edit ${coupon.code}`}
                      >
                        <PencilIcon className="size-3.5" aria-hidden="true" />
                      </Link>
                      <BrandButton
                        variant="outline"
                        size="iconSm"
                        onClick={() => onToggle(coupon)}
                        isLoading={togglingId === coupon.id}
                        aria-label={coupon.isActive ? `Disable ${coupon.code}` : `Enable ${coupon.code}`}
                        title={coupon.isActive ? `Disable ${coupon.code}` : `Enable ${coupon.code}`}
                      >
                        {coupon.isActive ? (
                          <PowerOffIcon className="size-3.5" aria-hidden="true" />
                        ) : (
                          <PowerIcon className="size-3.5" aria-hidden="true" />
                        )}
                      </BrandButton>
                    </Can>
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
