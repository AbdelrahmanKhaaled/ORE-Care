"use client";

import { ChevronLeft, ChevronRight, Gift } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { ACCOUNT_PATH } from "@/features/account/lib/profile";
import { CONTINUE_SHOPPING_HREF } from "@/features/cart/components/order-summary";
import { useLoyaltyHistory, useLoyaltySummary } from "@/features/loyalty/hooks/use-loyalty";
import { formatPoints, formatPointsDelta, transactionLabel } from "@/features/loyalty/lib/loyalty";
import { formatOrderDate, orderPath } from "@/features/orders/lib/orders";
import { formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { LoyaltySummary, LoyaltyTransaction } from "@/types/loyalty";

/** `/account/points`: the customer's points balance, what it is worth, and every change to it. */
export function LoyaltyView() {
  const [page, setPage] = useState(1);
  const summary = useLoyaltySummary();
  const history = useLoyaltyHistory(page);

  const data = history.data;
  const switching = history.isPlaceholderData;
  const totalPages = data?.pagination.totalPages ?? 1;

  let body;
  if (!data) {
    body = history.isError ? (
      <ErrorState
        title="Your points history didn't load"
        description="We couldn't load your points history right now. Please try again."
        onRetry={() => void history.refetch()}
        retrying={history.isFetching}
      />
    ) : (
      <HistorySkeleton />
    );
  } else if (data.items.length === 0) {
    body = (
      <EmptyState
        icon={Gift}
        title="No points yet"
        description="You earn points on the products in every order once it is delivered."
        action={
          <ButtonLink href={CONTINUE_SHOPPING_HREF} size="lg">
            Start shopping
          </ButtonLink>
        }
      />
    );
  } else {
    body = (
      <div className={cn("flex flex-col gap-4 transition-opacity", switching && "opacity-60")}>
        <ul className="flex flex-col gap-3">
          {data.items.map((transaction) => (
            <li key={transaction.id}>
              <HistoryRow transaction={transaction} />
            </li>
          ))}
        </ul>
        {totalPages > 1 ? (
          <nav aria-label="Points history pages" className="flex items-center justify-between gap-3 pt-1">
            <Button variant="secondary" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1 || switching}>
              <ChevronLeft aria-hidden="true" />
              Previous
            </Button>
            <span className="text-sm font-medium text-muted">
              Page {page} of {totalPages}
            </span>
            <Button variant="secondary" onClick={() => setPage((value) => value + 1)} disabled={page >= totalPages || switching}>
              Next
              <ChevronRight aria-hidden="true" />
            </Button>
          </nav>
        ) : null}
      </div>
    );
  }

  return (
    <div className="container-page flex flex-col gap-6 pt-6 pb-32 sm:gap-8 sm:pt-10 md:pb-20">
      <header className="flex flex-col gap-3">
        <Link
          href={ACCOUNT_PATH}
          className="inline-flex w-fit items-center gap-1 rounded-full text-sm font-semibold text-muted hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
          My account
        </Link>
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">Loyalty points</h1>
          <p className="text-sm text-muted">Your balance and every change to it, newest first.</p>
        </div>
      </header>

      <div className="grid items-start gap-8 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <aside aria-label="Points balance" className="flex flex-col gap-4 lg:sticky lg:top-28">
          {summary.data ? (
            <BalanceCard summary={summary.data} />
          ) : summary.isError ? (
            <ErrorState
              title="Your balance didn't load"
              description="Please try again."
              onRetry={() => void summary.refetch()}
              retrying={summary.isFetching}
              className="py-6"
            />
          ) : (
            <Skeleton className="h-52 rounded-panel" />
          )}
        </aside>

        <section aria-labelledby="points-history-heading" aria-busy={!data || switching || undefined} className="flex min-w-0 flex-col gap-4">
          <h2 id="points-history-heading" className="text-lg font-bold tracking-tight text-ink">
            Points history
          </h2>
          {body}
        </section>
      </div>
    </div>
  );
}

function BalanceCard({ summary }: { summary: LoyaltySummary }) {
  const { balance, balanceValue, rates } = summary;
  return (
    <div className="relative isolate flex flex-col gap-4 overflow-hidden rounded-panel bg-brand-gradient-deep p-6 text-white shadow-glow">
      <span aria-hidden="true" className="absolute -top-16 -right-14 -z-10 size-48 rounded-full bg-white/10 blur-2xl" />
      <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-full bg-white/20 ring-2 ring-white/40 backdrop-blur-md">
        <Gift className="size-6" />
      </span>
      <dl className="flex flex-col gap-1">
        <dt className="text-sm text-white/80">Available</dt>
        <dd className="font-display text-4xl leading-tight font-semibold tabular-nums" data-testid="loyalty-balance">
          {formatPoints(balance)}
        </dd>
        <dt className="sr-only">Value</dt>
        <dd className="text-sm text-white/85">Worth {formatPrice(balanceValue)} at checkout</dd>
      </dl>
      <ul className="flex flex-col gap-1 border-t border-white/20 pt-3 text-[0.8125rem] text-white/80">
        <li>
          Earn {formatPoints(rates.earnPoints)} for every {formatPrice(rates.earnSpendAmount)} spent on products.
        </li>
        <li>
          {formatPoints(rates.pointsPerCurrencyUnit)} = {formatPrice(1)} off your next order.
        </li>
        <li>Points never expire.</li>
      </ul>
    </div>
  );
}

function HistoryRow({ transaction }: { transaction: LoyaltyTransaction }) {
  const positive = transaction.pointsDelta > 0;
  return (
    <div className="flex items-center gap-4 rounded-card border border-line bg-surface p-4 shadow-soft">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="font-bold text-ink">
          <span className={cn("tabular-nums", positive ? "text-success" : "text-ink")}>{formatPointsDelta(transaction.pointsDelta)}</span>
          {" — "}
          {transactionLabel(transaction)}
        </p>
        <p className="text-[0.8125rem] text-muted">
          {formatOrderDate(transaction.createdAt)}
          {transaction.order ? (
            <>
              {" · "}
              <Link href={orderPath(transaction.order.id)} className="font-semibold text-brand-700 underline-offset-2 hover:underline">
                Order {transaction.order.orderNumber}
              </Link>
            </>
          ) : null}
        </p>
      </div>
      <p className="shrink-0 text-right text-xs text-muted tabular-nums">
        Balance
        <span className="block text-sm font-semibold text-ink">{formatPoints(transaction.balanceAfter)}</span>
      </p>
    </div>
  );
}

function HistorySkeleton() {
  return (
    <div role="status" aria-label="Loading your points history" className="flex flex-col gap-3">
      {Array.from({ length: 4 }, (_, index) => (
        <Skeleton key={index} className="h-20 rounded-card" />
      ))}
    </div>
  );
}

export function LoyaltyPageSkeleton() {
  return (
    <div className="container-page flex flex-col gap-6 pt-6 pb-32 sm:gap-8 sm:pt-10">
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <HistorySkeleton />
    </div>
  );
}
