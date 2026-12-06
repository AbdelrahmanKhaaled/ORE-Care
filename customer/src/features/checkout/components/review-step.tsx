"use client";

import { Banknote, MapPin, Truck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CatalogImage } from "@/features/catalog/components/catalog-image";
import { NOTES_MAX_LENGTH, PAYMENT_METHOD_LABELS, addressLine, orderAddressRegion } from "@/features/checkout/lib/checkout";
import { formatPrice } from "@/lib/format";
import { formatPhoneForDisplay } from "@/lib/phone";
import { cn } from "@/lib/utils";
import type { OrderPreview, PaymentMethod } from "@/types/order";

interface ReviewStepProps {
  preview: OrderPreview;
  addressLabel: string;
  paymentMethod: PaymentMethod | null;
  onPaymentMethod: (method: PaymentMethod) => void;
  paymentError?: string | null;
  notes: string;
  onNotes: (notes: string) => void;
  onChangeAddress: () => void;
  disabled: boolean;
  /** The loyalty points section, shown after the payment method. */
  loyalty?: React.ReactNode;
}

function Section({ title, id, children, action }: { title: string; id: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id={id} className="text-lg font-bold tracking-tight text-ink">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Products, delivery, address and payment exactly as the backend priced them. */
export function ReviewStep({
  preview,
  addressLabel,
  paymentMethod,
  onPaymentMethod,
  paymentError,
  notes,
  onNotes,
  onChangeAddress,
  disabled,
  loyalty,
}: ReviewStepProps) {
  const address = preview.deliveryAddress;

  return (
    <div className="flex flex-col gap-8">
      <Section title="Products" id="review-products-heading">
        <ul className="flex flex-col gap-3">
          {preview.items.map((item, index) => (
            <li
              key={item.productId ?? `${item.sku}-${index}`}
              className="flex items-center gap-3.5 rounded-panel border border-line bg-surface p-3 shadow-soft sm:gap-4"
            >
              <span className="relative size-18 shrink-0 overflow-hidden rounded-card bg-lavender sm:size-20">
                <CatalogImage src={item.imageUrl} alt="" sizes="80px" eager={index < 3} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                {item.brandName ? <span className="truncate text-xs font-semibold tracking-wide text-muted uppercase">{item.brandName}</span> : null}
                <span className="line-clamp-2 text-[0.9375rem] leading-snug font-bold text-ink">{item.productName}</span>
                <span className="text-xs text-muted">
                  {[item.sizeLabel, `SKU ${item.sku}`].filter(Boolean).join(" • ")}
                </span>
                <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 pt-0.5">
                  <span className="text-base font-bold text-brand-700">
                    {formatPrice(item.unitPrice)}
                    <span className="sr-only"> each</span>
                  </span>
                  <span className="text-sm font-semibold text-ink-soft">Qty: {item.quantity}</span>
                </span>
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Fulfillment method" id="review-method-heading">
        <div className="flex items-center gap-3 rounded-panel border border-brand-500 bg-brand-50/60 p-4">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-gradient text-white">
            <Truck aria-hidden="true" className="size-5" />
          </span>
          <span className="flex flex-col">
            <span className="font-bold text-ink">{preview.fulfillmentType === "PICKUP" ? "Branch pickup" : "Home delivery"}</span>
            <span className="text-sm text-muted">{preview.fulfillmentType === "PICKUP" ? "We will notify you of your collection branch after confirmation." : "Delivered to your address."}</span>
          </span>
        </div>
      </Section>

      {address ? <Section
        title="Delivery address"
        id="review-address-heading"
        action={
          <Button variant="link" onClick={onChangeAddress} aria-disabled={disabled || undefined} aria-label="Change delivery address">
            Change
          </Button>
        }
      >
        <div className="flex items-start gap-3 rounded-panel border border-line bg-surface p-4 shadow-soft">
          <MapPin aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-brand-600" />
          <span className="flex min-w-0 flex-col gap-1">
            <span className="font-bold text-ink">{addressLabel}</span>
            <span className="text-sm break-words text-ink-soft">{addressLine(address)}</span>
            <span className="text-sm text-muted">{orderAddressRegion(address)}</span>
            {address.landmark ? <span className="text-sm text-muted">Landmark: {address.landmark}</span> : null}
            {address.shortAddress ? <span className="text-sm text-muted">Short address: {address.shortAddress}</span> : null}
            <span className="text-sm text-muted">
              {address.recipientName} · <span className="whitespace-nowrap">{formatPhoneForDisplay(address.recipientPhone)}</span>
            </span>
          </span>
        </div>
      </Section>

      : null}

      <Section title="Payment method" id="review-payment-heading">
        <fieldset aria-describedby={paymentError ? "payment-error" : undefined} className="flex flex-col gap-3">
          <legend className="sr-only">Choose a payment method</legend>
          {preview.paymentMethods.map((method) => {
            const selected = method === paymentMethod;
            return (
              <label
                key={method}
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-panel border bg-surface p-4 shadow-soft transition-colors has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-brand-500",
                  selected ? "border-brand-500 bg-brand-50/60" : "border-line hover:border-brand-200",
                )}
              >
                <input
                  type="radio"
                  name="payment-method"
                  value={method}
                  checked={selected}
                  disabled={disabled}
                  onChange={() => onPaymentMethod(method)}
                  className="size-5 shrink-0 accent-brand-600"
                />
                <Banknote aria-hidden="true" className="size-5 shrink-0 text-success" />
                <span className="flex flex-col">
                  <span className="font-bold text-ink">{PAYMENT_METHOD_LABELS[method].title}</span>
                  <span className="text-sm text-muted">{PAYMENT_METHOD_LABELS[method].description}</span>
                </span>
              </label>
            );
          })}
          {paymentError ? (
            <p id="payment-error" role="alert" className="text-[0.8125rem] font-medium text-danger">
              {paymentError}
            </p>
          ) : null}
        </fieldset>
      </Section>

      {loyalty}

      <Section title="Delivery notes" id="review-notes-heading">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="order-notes" className="sr-only">
            Delivery notes (optional)
          </label>
          <textarea
            id="order-notes"
            value={notes}
            onChange={(event) => onNotes(event.target.value)}
            maxLength={NOTES_MAX_LENGTH}
            rows={3}
            disabled={disabled}
            placeholder="Optional: anything the courier should know"
            aria-describedby="order-notes-count"
            className="w-full resize-y rounded-field border border-line-strong bg-surface px-4 py-3 text-[0.9375rem] text-ink outline-none placeholder:text-subtle hover:border-brand-300 focus-visible:border-brand-500 focus-visible:shadow-[0_0_0_4px_rgb(115_90_228/0.14)] disabled:opacity-60"
          />
          <p id="order-notes-count" className="text-right text-xs text-muted">
            {notes.length}/{NOTES_MAX_LENGTH}
          </p>
        </div>
      </Section>
    </div>
  );
}

export function ReviewStepSkeleton() {
  return (
    <div role="status" aria-label="Calculating your order" className="flex flex-col gap-4">
      <Skeleton className="h-6 w-28" />
      {Array.from({ length: 2 }, (_, index) => (
        <Skeleton key={index} className="h-26 rounded-panel" />
      ))}
      <Skeleton className="h-6 w-40" />
      <Skeleton className="h-20 rounded-panel" />
      <Skeleton className="h-6 w-40" />
      <Skeleton className="h-24 rounded-panel" />
    </div>
  );
}
