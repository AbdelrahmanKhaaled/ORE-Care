"use client";

import { Gift } from "lucide-react";

import { Alert } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import { formatPoints } from "@/features/loyalty/lib/loyalty";
import { formatPrice } from "@/lib/format";
import type { CheckoutLoyaltyQuote } from "@/types/loyalty";

interface LoyaltyPointsSectionProps {
  quote: CheckoutLoyaltyQuote;
  enabled: boolean;
  onToggle: (enabled: boolean) => void;
  /** The order is being priced again with the new choice. */
  recalculating: boolean;
  disabled: boolean;
  notice?: string | null;
}

/** Display only: the backend prices the points and refuses anything it does not allow. */
function pointsValue(points: number, pointValue: number): number {
  return (points * Math.round(pointValue * 100)) / 100;
}

/** The customer's points on the review step: balance, the opt-in, and what applying them takes off. */
export function LoyaltyPointsSection({ quote, enabled, onToggle, recalculating, disabled, notice }: LoyaltyPointsSectionProps) {
  const { availablePoints, maxRedeemablePoints, pointsApplied, discountAmount, pointValue, pointsToEarn } = quote;
  const applied = enabled && pointsApplied > 0;

  return (
    <section aria-labelledby="review-loyalty-heading" className="flex flex-col gap-3">
      <h2 id="review-loyalty-heading" className="text-lg font-bold tracking-tight text-ink">
        Loyalty Points
      </h2>
      <div className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-4 shadow-soft">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-lavender text-brand-600">
            <Gift aria-hidden="true" className="size-5" />
          </span>
          <dl className="flex flex-col text-sm">
            <div className="flex gap-1.5">
              <dt className="text-muted">Available:</dt>
              <dd className="font-bold text-ink tabular-nums" data-testid="loyalty-available">
                {formatPoints(availablePoints)}
              </dd>
            </div>
            <div className="flex gap-1.5">
              <dt className="text-muted">Value:</dt>
              <dd className="font-semibold text-ink-soft tabular-nums">{formatPrice(pointsValue(availablePoints, pointValue))}</dd>
            </div>
          </dl>
        </div>

        {availablePoints > 0 ? (
          <Checkbox
            id="use-loyalty-points"
            label={<span className="font-semibold text-ink">Use my loyalty points</span>}
            checked={enabled}
            disabled={disabled || recalculating || maxRedeemablePoints === 0}
            onChange={(event) => onToggle(event.target.checked)}
          />
        ) : null}

        {applied ? (
          <dl className="flex flex-col gap-2 border-t border-dashed border-line-strong pt-3 text-sm" aria-live="polite">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted">Points to use</dt>
              <dd className="font-semibold text-ink tabular-nums">{formatPoints(pointsApplied)}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted">Points discount</dt>
              <dd className="font-semibold text-success tabular-nums">−{formatPrice(discountAmount)}</dd>
            </div>
          </dl>
        ) : null}

        {pointsToEarn > 0 ? (
          <p className="text-[0.8125rem] text-muted">
            You&apos;ll earn {formatPoints(pointsToEarn)} when this order is delivered.
          </p>
        ) : null}

        {notice ? (
          <Alert tone="warning" className="animate-fade-in">
            {notice}
          </Alert>
        ) : null}
      </div>
    </section>
  );
}
