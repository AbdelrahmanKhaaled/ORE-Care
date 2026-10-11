"use client";

import { TicketPercent, X } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useApplyCoupon, useRemoveCoupon } from "@/features/cart/hooks/use-cart";
import {
  COUPON_CODE_MAX_LENGTH,
  couponApplyProblem,
  couponOfferLabel,
  couponRemoveProblem,
  invalidCouponProblem,
  normalizeCouponCode,
  type CouponProblem,
} from "@/features/cart/lib/coupon";
import { formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Cart } from "@/types/cart";

interface CouponFormProps {
  cart: Cart;
  /** True while another cart change runs; the form waits so it never prices an outdated cart. */
  busy?: boolean;
  className?: string;
}

/**
 * Apply or remove a coupon code. Validity and the discount always come from the server: the cart is
 * re-priced by its response, and an attached coupon that stopped applying is shown with what to do.
 */
export function CouponForm({ cart, busy = false, className }: CouponFormProps) {
  const inputId = useId();
  const errorId = useId();
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<CouponProblem | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const apply = useApplyCoupon();
  const remove = useRemoveCoupon();
  const coupon = cart.coupon;
  const pending = apply.isPending || remove.isPending;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending || busy) return;
    const normalized = normalizeCouponCode(code);
    if (normalized === "") {
      setProblem({ title: "Enter a coupon code.", nextStep: "Type the code exactly as you received it.", field: true });
      return;
    }
    setProblem(null);
    setAnnouncement("");
    apply.mutate(normalized, {
      onSuccess: (next) => {
        setCode("");
        const applied = next.coupon;
        if (applied?.status === "APPLIED") {
          setAnnouncement(
            applied.freeDelivery
              ? `Coupon ${applied.code} applied: free delivery.`
              : `Coupon ${applied.code} applied. You save ${formatPrice(applied.discountAmount)}.`,
          );
        }
      },
      onError: (error) => setProblem(couponApplyProblem(error)),
    });
  };

  const removeCoupon = () => {
    if (pending) return;
    setProblem(null);
    setAnnouncement("");
    remove.mutate(undefined, {
      onSuccess: () => setAnnouncement("Coupon removed."),
      onError: (error) => setProblem(couponRemoveProblem(error)),
    });
  };

  const fieldProblem = problem?.field ? problem : null;
  const alertProblem = problem && !problem.field ? problem : null;

  return (
    <div data-testid="coupon-form" className={cn("flex flex-col gap-3", className)}>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>

      {coupon ? (
        <AttachedCoupon cart={cart} onRemove={removeCoupon} removing={remove.isPending} disabled={busy || apply.isPending} />
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-2">
          <label htmlFor={inputId} className="text-sm font-semibold text-ink">
            Coupon code
          </label>
          <div className="flex gap-2">
            <Input
              id={inputId}
              data-testid="coupon-input"
              value={code}
              onChange={(event) => {
                setCode(event.target.value.toUpperCase());
                if (problem) setProblem(null);
              }}
              placeholder="Enter code"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={COUPON_CODE_MAX_LENGTH}
              readOnly={apply.isPending}
              aria-invalid={fieldProblem ? true : undefined}
              aria-describedby={fieldProblem ? errorId : undefined}
              leading={<TicketPercent aria-hidden="true" />}
              containerClassName="h-11 flex-1"
              className="uppercase placeholder:normal-case"
            />
            <Button
              type="submit"
              variant="secondary"
              size="md"
              data-testid="coupon-apply"
              loading={apply.isPending}
              disabled={busy && !apply.isPending}
              className="h-11 shrink-0"
            >
              Apply
            </Button>
          </div>
          {fieldProblem ? (
            <p id={errorId} data-testid="coupon-error" role="alert" className="text-xs font-medium text-danger">
              {fieldProblem.title} {fieldProblem.nextStep}
            </p>
          ) : null}
        </form>
      )}

      {alertProblem ? (
        <Alert tone="danger" title={alertProblem.title} data-testid="coupon-error">
          {alertProblem.nextStep}
        </Alert>
      ) : null}
    </div>
  );
}

interface AttachedCouponProps {
  cart: Cart;
  onRemove: () => void;
  removing: boolean;
  disabled: boolean;
}

function AttachedCoupon({ cart, onRemove, removing, disabled }: AttachedCouponProps) {
  const coupon = cart.coupon;
  if (!coupon) return null;
  const removeButton = (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={onRemove}
      loading={removing}
      disabled={disabled && !removing}
      data-testid="coupon-remove"
      aria-label={`Remove coupon ${coupon.code}`}
      className="shrink-0"
    >
      {removing ? null : <X aria-hidden="true" />}
      Remove
    </Button>
  );

  if (coupon.status === "INVALID") {
    const problem = invalidCouponProblem(coupon);
    return (
      <div data-testid="coupon-invalid" className="flex flex-col gap-2">
        <Alert tone="warning" title={`${coupon.code}: ${problem.title}`}>
          {problem.nextStep} Checkout is blocked until you remove it.
        </Alert>
        <div className="flex justify-end">{removeButton}</div>
      </div>
    );
  }

  return (
    <div
      data-testid="coupon-applied"
      className="flex items-center justify-between gap-3 rounded-card border border-success/25 bg-success-soft px-4 py-3"
    >
      <div className="flex min-w-0 items-center gap-3">
        <TicketPercent aria-hidden="true" className="size-5 shrink-0 text-success" />
        <div className="flex min-w-0 flex-col">
          <p className="truncate text-sm font-bold tracking-wide text-ink">{coupon.code}</p>
          <p className="text-xs text-ink-soft">
            {couponOfferLabel(coupon)}
            {coupon.freeDelivery ? " · applied to delivery at checkout" : ` · you save ${formatPrice(coupon.discountAmount)}`}
          </p>
        </div>
      </div>
      {removeButton}
    </div>
  );
}
