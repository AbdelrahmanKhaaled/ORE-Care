"use client";

import { Moon, RefreshCw, ShoppingBag, Sun } from "lucide-react";
import Link from "next/link";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CatalogImage } from "@/features/catalog/components/catalog-image";
import { productHref } from "@/features/catalog/lib/catalog-routes";
import { Panel } from "@/features/skin-profile/components/skin-profile-summary";
import { routineError, useAddRoutineToCart, useRoutineLanguage } from "@/features/skin-routine/hooks/use-routine";
import { weekdayName } from "@/features/skin-routine/lib/routine";
import { formatPrice } from "@/lib/format";
import type { Routine, RoutineProduct, RoutineStep } from "@/types/routine";

/** The morning and evening steps. `onSwap` and `canBuy` are left out for an earlier routine. */
export function RoutineSteps({ routine, onSwap, canBuy = false }: { routine: Routine; onSwap?: (step: RoutineStep) => void; canBuy?: boolean }) {
  const { r, text } = useRoutineLanguage();
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      {routine.periods.map((period) => {
        const Icon = period.period === "MORNING" ? Sun : Moon;
        const title = text(period, "title");
        return (
          <Panel key={period.period} id={`routine-${period.period}`} title={title} action={<Icon aria-hidden="true" className="size-6 text-brand-500" />}>
            {text(period, "description") ? <p className="text-sm text-muted">{text(period, "description")}</p> : null}
            {period.steps.length === 0 ? <p className="text-sm text-muted">{r.noSteps}</p> : null}
            <ol className="flex flex-col divide-y divide-line">
              {period.steps.map((step, index) => (
                <li key={step.id} className="flex flex-col gap-3 py-5 first:pt-0 last:pb-0">
                  <Step step={step} number={index + 1} periodTitle={title} onSwap={onSwap} />
                  {canBuy && step.product?.availability === "IN_STOCK" ? <StepCart routineId={routine.id} step={step} product={step.product} /> : null}
                </li>
              ))}
            </ol>
          </Panel>
        );
      })}
    </div>
  );
}

/** `step.order` counts the steps that were left out too, so the number shown is the place in this list. */
function Step({ step, number, periodTitle, onSwap }: { step: RoutineStep; number: number; periodTitle: string; onSwap?: (step: RoutineStep) => void }) {
  const { r, text, locale } = useRoutineLanguage();
  const name = text(step, "name");
  const { usage, product } = step;
  const separator = locale === "ar" ? "، " : ", ";
  const instructions = usage && text(usage, "instructions");
  const notes = usage && text(usage, "notes");
  const warnings = usage ? [text(usage, "warnings"), ...usage.cautions.map((caution) => text(caution, "text"))].filter(Boolean) : [];

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span aria-hidden="true" className="flex size-7 items-center justify-center rounded-full bg-lavender text-sm font-bold text-brand-700">{number}</span>
        <h4 className="font-bold text-ink">{name}</h4>
        {step.isRequired ? null : <Badge tone="outline" size="sm">{r.optional}</Badge>}
        {onSwap ? (
          <Button variant="ghost" size="sm" className="ms-auto" aria-label={r.swapOf(name, periodTitle)} onClick={() => onSwap(step)}>
            <RefreshCw aria-hidden="true" />
            {r.swap}
          </Button>
        ) : null}
      </div>
      {product ? <ProductRow product={product} isOwned={step.isOwned} /> : <p className="rounded-card border border-dashed border-line-strong px-4 py-3 text-sm text-muted">{step.unavailable ? text(step.unavailable, "text") : r.notSold}</p>}
      {step.review.length > 0 ? <Alert tone="warning">{step.review.map((item) => text(item, "text")).join(" ")}</Alert> : null}
      {step.review.length === 0 && step.reasons.length > 0 ? <p className="text-sm text-muted">{step.reasons.map((reason) => text(reason, "text")).join(separator)}</p> : null}
      {usage ? (
        <div className="flex flex-col gap-2 text-sm">
          {usage.status === "WITHDRAWN" ? (
            <p className="text-muted italic">{r.noInstructions}</p>
          ) : (
            <>
              <p className="font-semibold text-ink-soft">
                {usage.maxUsesPerWeek !== null ? r.weekly(usage.maxUsesPerWeek) : usage.frequency ? r.frequency[usage.frequency] : null}
                {step.scheduledDays?.length ? <span className="font-normal text-muted"> · {r.onDays(step.scheduledDays.map((day) => weekdayName(day, locale)).join(separator))}</span> : null}
              </p>
              {step.canChooseDays && !step.scheduledDays?.length && usage.status === "CURRENT" ? <p className="text-muted">{r.chooseDays}</p> : null}
              {instructions ? (
                <details className="rounded-card border border-line px-4 py-3">
                  <summary className="cursor-pointer font-semibold text-ink">{r.how}</summary>
                  <p className="mt-2 whitespace-pre-line text-ink-soft">{instructions}</p>
                  {notes ? <p className="mt-2 whitespace-pre-line text-ink-soft">{notes}</p> : null}
                </details>
              ) : null}
            </>
          )}
          {warnings.length > 0 ? <Alert tone="warning" title={r.warning}>{warnings.map((warning) => <p key={warning}>{warning}</p>)}</Alert> : null}
        </div>
      ) : null}
    </>
  );
}

/** One product for the cart. A product the customer has is only bought again when they ask for exactly that. */
function StepCart({ routineId, step, product }: { routineId: string; step: RoutineStep; product: RoutineProduct }) {
  const { r, locale } = useRoutineLanguage();
  const add = useAddRoutineToCart();
  const name = (locale === "ar" ? product.nameAr : product.nameEn) || product.name;
  const outcome = add.data?.items[0]?.outcome;
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <Button
        variant="outline"
        size="sm"
        loading={add.isPending}
        aria-label={step.isOwned ? r.buyAgainOf(name) : r.addOneOf(name)}
        onClick={() => add.mutate({ id: routineId, stepIds: [step.id], ...(step.isOwned && { includeOwned: true }) })}
      >
        <ShoppingBag aria-hidden="true" />
        {step.isOwned ? r.buyAgain : r.addOne}
      </Button>
      <span role="status" className={add.isError ? "text-danger" : "text-muted"}>{add.isError ? routineError(add.error, r) : outcome ? r.cart[outcome](1) : null}</span>
    </div>
  );
}

export function ProductRow({ product, isOwned }: { product: RoutineProduct; isOwned: boolean }) {
  const { r, locale } = useRoutineLanguage();
  const name = (locale === "ar" ? product.nameAr : product.nameEn) || product.name;
  const unavailable = product.availability === "OUT_OF_STOCK" ? r.outOfStock : product.availability === "NOT_SOLD" ? r.notSold : null;
  return (
    <div className="flex items-center gap-4">
      <span className="relative size-16 shrink-0 overflow-hidden rounded-sm border border-line">
        <CatalogImage src={product.imageUrl} alt="" sizes="64px" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {product.brand ? <p className="text-xs font-semibold tracking-wide text-muted uppercase">{product.brand}</p> : null}
        {product.availability === "NOT_SOLD" ? (
          <p className="text-sm font-semibold break-words text-ink">{name}</p>
        ) : (
          <Link href={productHref(product.slug)} className="w-fit rounded-sm text-sm font-semibold break-words text-ink hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500">
            {name}
          </Link>
        )}
        <p className="flex flex-wrap items-center gap-2 text-sm">
          {isOwned ? <Badge tone="success" size="sm">{r.owned}</Badge> : <bdi className="font-bold text-ink">{formatPrice(product.price)}</bdi>}
          {!isOwned && unavailable ? <Badge tone="warning" size="sm">{unavailable}</Badge> : null}
        </p>
      </div>
    </div>
  );
}
