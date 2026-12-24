import type { ReactNode } from "react";
import { CreditCardIcon, ShieldCheckIcon, MailIcon, MapPinIcon, PhoneIcon, StickyNoteIcon, UserIcon, type LucideIcon } from "lucide-react";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { formatDate, formatMoney, formatTime } from "@/lib/format";
import type { OrderDetail } from "@/types/admin";
import { formatAddressLine } from "../utils/order-query";
import { ErpApprovalBadge, PaymentMethodLabel, PaymentStatusBadge } from "./order-badges";

function InfoRow({ icon: Icon, label, children }: { icon?: LucideIcon; label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 text-xs">
      <dt className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
        {Icon ? <Icon className="size-3.5" aria-hidden="true" /> : null}
        {label}
      </dt>
      <dd className="min-w-0 break-words text-right font-medium text-foreground">{children}</dd>
    </div>
  );
}

export function OrderCustomerCard({ customer }: { customer: OrderDetail["customer"] }) {
  const initials = customer.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading icon={UserIcon} title="Customer" />
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary to-[#7C3AED] text-sm font-bold text-white"
        >
          {initials || "?"}
        </span>
        <p className="min-w-0 truncate text-sm font-semibold text-foreground">{customer.name}</p>
      </div>
      <dl className="flex flex-col gap-2.5">
        <InfoRow icon={PhoneIcon} label="Phone">
          <a href={`tel:${customer.phone}`} className="tabular-nums hover:text-primary hover:underline">
            {customer.phone}
          </a>
        </InfoRow>
        <InfoRow icon={MailIcon} label="Email">
          {customer.email ? (
            <a href={`mailto:${customer.email}`} className="hover:text-primary hover:underline">
              {customer.email}
            </a>
          ) : (
            <span className="text-muted-foreground">Not provided</span>
          )}
        </InfoRow>
      </dl>
    </SurfaceCard>
  );
}

export function OrderDeliveryCard({ address }: { address: OrderDetail["deliveryAddress"] }) {
  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading icon={MapPinIcon} tone="violet" title="Delivery" description="Home delivery" />
      {address ? (
        <dl className="flex flex-col gap-2.5">
          <InfoRow label="Recipient">{address.recipientName}</InfoRow>
          <InfoRow label="Phone">
            <span className="tabular-nums">{address.recipientPhone}</span>
          </InfoRow>
          <InfoRow label="Address">{formatAddressLine(address)}</InfoRow>
          <InfoRow label="Area">{address.areaName}</InfoRow>
          <InfoRow label="City">{address.cityName}</InfoRow>
          {address.landmark ? <InfoRow label="Landmark">{address.landmark}</InfoRow> : null}
          {address.shortAddress ? <InfoRow label="Short address (SPL)">{address.shortAddress}</InfoRow> : null}
        </dl>
      ) : (
        <p className="text-xs text-muted-foreground">No delivery address was saved with this order.</p>
      )}
    </SurfaceCard>
  );
}

export function OrderPaymentCard({ order }: { order: OrderDetail }) {
  const payment = order.payment;
  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading icon={CreditCardIcon} title="Payment" />
      {payment ? (
        <dl className="flex flex-col gap-2.5">
          <InfoRow label="Method">
            <PaymentMethodLabel method={payment.method} className="justify-end" />
          </InfoRow>
          <InfoRow label="Status">
            <PaymentStatusBadge status={payment.status} />
          </InfoRow>
          <InfoRow label="Amount">
            <span className="text-sm font-bold tabular-nums">{formatMoney(payment.amount, order.currency)}</span>
          </InfoRow>
          {payment.paidAt ? (
            <InfoRow label="Paid at">
              {formatDate(payment.paidAt)} · {formatTime(payment.paidAt)}
            </InfoRow>
          ) : null}
        </dl>
      ) : (
        <p className="text-xs text-muted-foreground">No payment record exists for this order.</p>
      )}
    </SurfaceCard>
  );
}

export function OrderNotesCard({ order }: { order: OrderDetail }) {
  if (!order.notes && !order.cancelReason) return null;
  return (
    <SurfaceCard className="flex flex-col gap-3">
      <CardHeading icon={StickyNoteIcon} tone="amber" title="Notes" />
      {order.notes ? (
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Customer note</span>
          <p className="rounded-lg bg-amber-50 p-3 text-xs leading-relaxed text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            {order.notes}
          </p>
        </div>
      ) : null}
      {order.cancelReason ? (
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Cancellation reason</span>
          <p className="rounded-lg bg-rose-50 p-3 text-xs leading-relaxed text-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
            {order.cancelReason}
          </p>
        </div>
      ) : null}
    </SurfaceCard>
  );
}

/** INBUCO ERP approval of the order; only rendered for orders that have one (not PENDING / CANCELLED). */
export function OrderErpApprovalCard({ approval }: { approval: NonNullable<OrderDetail["erpApproval"]> }) {
  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading icon={ShieldCheckIcon} title="ERP approval" description="INBUCO ERP" />
      <dl className="flex flex-col gap-2.5">
        <InfoRow label="Status">
          <ErpApprovalBadge status={approval.status} />
        </InfoRow>
        {approval.status === "APPROVED" ? (
          <>
            <InfoRow label="Approved at">
              {approval.approvedAt ? `${formatDate(approval.approvedAt)} · ${formatTime(approval.approvedAt)}` : "—"}
            </InfoRow>
            <InfoRow label="Invoice number">{approval.invoiceNumber ?? "—"}</InfoRow>
          </>
        ) : (
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            The order stays Confirmed until INBUCO approves it. Move it to Preparing yourself once approval arrives; it is never advanced automatically.
          </p>
        )}
      </dl>
    </SurfaceCard>
  );
}
