"use client";

import { BadgeCheck, ChevronLeft, ChevronRight, History, PackageOpen, ShieldCheck, Truck } from "lucide-react";
import { useRouter } from "next/navigation";
import { type KeyboardEvent, useRef, useState } from "react";

import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { CONTINUE_SHOPPING_HREF } from "@/features/cart/components/order-summary";
import { PageIntro } from "@/features/catalog/components/page-intro";
import { OrderCard, OrderCardSkeleton } from "@/features/orders/components/order-card";
import { useOrders } from "@/features/orders/hooks/use-orders";
import { ORDERS_PATH, SCOPE_LABELS } from "@/features/orders/lib/orders";
import { formatCount } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { OrderScope } from "@/types/order";

const SCOPES: OrderScope[] = ["current", "past"];

export function OrdersView({ initialScope }: { initialScope: OrderScope }) {
  const router = useRouter();
  const [scope, setScope] = useState<OrderScope>(initialScope);
  const [page, setPage] = useState(1);
  const tabRefs = useRef<Record<OrderScope, HTMLButtonElement | null>>({ current: null, past: null });
  const orders = useOrders(scope, page);

  const select = (next: OrderScope, focus = false) => {
    if (focus) tabRefs.current[next]?.focus();
    if (next === scope) return;
    setScope(next);
    setPage(1);
    router.replace(next === "past" ? `${ORDERS_PATH}?tab=past` : ORDERS_PATH, { scroll: false });
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = SCOPES.indexOf(scope);
    const keys: Record<string, number> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: SCOPES.length - 1 };
    const target = keys[event.key];
    if (target === undefined) return;
    event.preventDefault();
    select(SCOPES[(target + SCOPES.length) % SCOPES.length] as OrderScope, true);
  };

  const data = orders.data;
  const switching = orders.isPlaceholderData;
  const announcement = !data
    ? orders.isError
      ? "Your orders didn't load."
      : "Loading your orders…"
    : switching
      ? "Loading…"
      : `${formatCount(data.pagination.total, scope === "current" ? "current order" : "previous order")}.`;

  return (
    <>
      <PageIntro
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "My Orders" }]}
        overline="Order tracking & history"
        title={
          <>
            My <span className="text-brand-gradient italic">orders</span>
          </>
        }
        description="Follow active deliveries in real time, review past beauty purchases, and check your order history."
        aside={
          <div className="relative rounded-3xl border border-white/80 bg-white/90 p-5 sm:p-6 shadow-soft backdrop-blur-md transition-transform hover:-translate-y-0.5">
            <div className="flex items-center justify-between border-b border-line/60 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex size-9 items-center justify-center rounded-full bg-brand-100/80 text-brand-600">
                  <PackageOpen className="size-4.5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-ink">Order Protection</p>
                  <p className="text-xs text-muted">Guaranteed safe delivery</p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[0.6875rem] font-bold text-emerald-700">
                <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Live Status
              </span>
            </div>

            <ul className="flex flex-col gap-2.5 pt-3.5 text-xs text-muted">
              <li className="flex items-center gap-2.5">
                <Truck className="size-4 text-brand-600 shrink-0" />
                <span>Doorstep delivery with cash on delivery option</span>
              </li>
              <li className="flex items-center gap-2.5">
                <BadgeCheck className="size-4 text-brand-600 shrink-0" />
                <span>100% authentic, tamper-evident sealed packaging</span>
              </li>
              <li className="flex items-center gap-2.5">
                <ShieldCheck className="size-4 text-brand-600 shrink-0" />
                <span>Full status history & milestone updates</span>
              </li>
            </ul>
          </div>
        }
      />

      <div className="container-page flex max-w-4xl flex-col gap-6 py-8 sm:py-12 pb-32 md:pb-20">

      <div role="tablist" aria-label="Orders" className="flex gap-2 sm:gap-3">
        {SCOPES.map((item) => {
          const selected = item === scope;
          return (
            <button
              key={item}
              ref={(node) => {
                tabRefs.current[item] = node;
              }}
              type="button"
              role="tab"
              id={`orders-tab-${item}`}
              aria-selected={selected}
              aria-controls="orders-panel"
              tabIndex={selected ? 0 : -1}
              onClick={() => select(item)}
              onKeyDown={onTabKeyDown}
              className={cn(
                "h-12 flex-1 rounded-full px-5 text-[0.9375rem] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 sm:flex-none sm:px-7",
                selected ? "bg-brand-600 text-white shadow-glow" : "bg-lavender text-brand-700 hover:bg-lavender-strong",
              )}
            >
              {SCOPE_LABELS[item]}
            </button>
          );
        })}
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      <section
        id="orders-panel"
        role="tabpanel"
        aria-labelledby={`orders-tab-${scope}`}
        aria-busy={!data || switching || undefined}
        className="flex flex-col gap-4"
      >
        {data ? (
          data.items.length === 0 && !switching ? (
            <OrdersEmpty scope={scope} onShowOther={() => select(scope === "current" ? "past" : "current")} />
          ) : (
            <>
              <ul className={cn("flex flex-col gap-4 transition-opacity", switching && "opacity-60")}>
                {data.items.map((order, index) => (
                  <li key={order.id}>
                    <OrderCard order={order} eager={index < 2} />
                  </li>
                ))}
              </ul>
              {data.pagination.totalPages > 1 ? (
                <nav aria-label="Orders pages" className="flex items-center justify-between gap-3 pt-2">
                  <Button
                    variant="secondary"
                    onClick={() => setPage((value) => Math.max(1, value - 1))}
                    disabled={page <= 1 || switching}
                  >
                    <ChevronLeft aria-hidden="true" />
                    Previous
                  </Button>
                  <span className="text-sm font-medium text-muted">
                    Page {page} of {data.pagination.totalPages}
                  </span>
                  <Button
                    variant="secondary"
                    onClick={() => setPage((value) => value + 1)}
                    disabled={page >= data.pagination.totalPages || switching}
                  >
                    Next
                    <ChevronRight aria-hidden="true" />
                  </Button>
                </nav>
              ) : null}
            </>
          )
        ) : orders.isError ? (
          <ErrorState
            title="Your orders didn't load"
            description="We couldn't load your orders right now. Please try again."
            onRetry={() => void orders.refetch()}
            retrying={orders.isFetching}
          />
        ) : (
          <OrdersSkeleton />
        )}
      </section>
      </div>
    </>
  );
}

function OrdersEmpty({ scope, onShowOther }: { scope: OrderScope; onShowOther: () => void }) {
  if (scope === "current") {
    return (
      <EmptyState
        icon={PackageOpen}
        title="No orders on the way"
        description="When you place an order, you can follow every step of it here."
        action={
          <>
            <ButtonLink href={CONTINUE_SHOPPING_HREF} size="lg">
              Start shopping
            </ButtonLink>
            <Button variant="ghost" size="lg" onClick={onShowOther}>
              See previous orders
            </Button>
          </>
        }
      />
    );
  }
  return (
    <EmptyState
      icon={History}
      title="No previous orders yet"
      description="Delivered and cancelled orders will appear here."
      action={
        <ButtonLink href={CONTINUE_SHOPPING_HREF} size="lg">
          Explore products
        </ButtonLink>
      }
    />
  );
}

export function OrdersSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden="true">
      {Array.from({ length: 3 }, (_, index) => (
        <OrderCardSkeleton key={index} />
      ))}
    </div>
  );
}

export function OrdersPageSkeleton() {
  return (
    <>
      <PageIntro
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "My Orders" }]}
        overline="Order tracking & history"
        title={null}
        description={<Skeleton className="h-4 w-72 max-w-full" />}
      />
      <div role="status" aria-label="Loading your orders" className="container-page flex max-w-4xl flex-col gap-6 py-8 sm:py-12 pb-32">
        <div className="flex gap-3">
          <Skeleton className="h-12 w-40 rounded-full" />
          <Skeleton className="h-12 w-40 rounded-full" />
        </div>
        <OrdersSkeleton />
      </div>
    </>
  );
}
