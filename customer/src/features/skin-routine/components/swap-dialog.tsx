"use client";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { ProductRow } from "@/features/skin-routine/components/routine-steps";
import { routineError, useAlternatives, useReplaceStep, useRoutineLanguage } from "@/features/skin-routine/hooks/use-routine";
import { formatPrice } from "@/lib/format";
import type { Routine, RoutineStep } from "@/types/routine";

/** Other products for one step. The server checks the whole routine again before anything changes. */
export function SwapDialog({ routine, step, onClose, onSwapped }: { routine: Routine; step: RoutineStep; onClose: () => void; onSwapped: () => void }) {
  const { r, t, text, locale } = useRoutineLanguage();
  const alternatives = useAlternatives(routine.id, step.id);
  const replace = useReplaceStep(routine, step.id);
  const close = () => !replace.isPending && onClose();

  return (
    <Modal open onClose={close} labelledBy="routine-swap-title" describedBy="routine-swap-text">
      <div lang={locale} dir={locale === "ar" ? "rtl" : "ltr"} className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h2 id="routine-swap-title" className="text-xl font-bold text-ink">{r.swapTitle(text(step, "name"))}</h2>
          <p id="routine-swap-text" className="text-sm text-muted">{r.swapText}</p>
        </div>
        {replace.isError ? <Alert tone="danger">{routineError(replace.error, r)}</Alert> : null}
        {alternatives.isError ? (
          <Alert tone="danger" title={r.swapFailed}>
            <p>{routineError(alternatives.error, r)}</p>
            <button type="button" className="font-semibold underline" onClick={() => void alternatives.refetch()}>{t.retry}</button>
          </Alert>
        ) : !alternatives.data ? (
          <Skeleton className="h-40 rounded-card" />
        ) : alternatives.data.length === 0 ? (
          <Alert>{r.swapNone}</Alert>
        ) : (
          <ul className="flex flex-col gap-4">
            {alternatives.data.map(({ product, isOwned, isSimilar, reasons, frequency, appliesTo }) => {
              const name = (locale === "ar" ? product.nameAr : product.nameEn) || product.name;
              return (
                <li key={product.id} className="flex flex-col gap-3 rounded-card border border-line p-4">
                  <ProductRow product={product} isOwned={isOwned} />
                  <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
                    {isSimilar ? <Badge tone="soft" size="sm">{r.similar}</Badge> : null}
                    {[...reasons.map((reason) => text(reason, "text")), ...(frequency ? [r.frequency[frequency]] : [])].join(locale === "ar" ? "، " : ", ")}
                  </p>
                  {appliesTo.map(({ applyTo, routineCost }) => (
                    <div key={applyTo} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-muted">{r.costWith(formatPrice(routineCost))}</span>
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label={r.useOf(r.use[applyTo], name)}
                        loading={replace.isPending && replace.variables.productId === product.id && replace.variables.applyTo === applyTo}
                        disabled={replace.isPending}
                        onClick={() => replace.mutate({ productId: product.id, applyTo }, { onSuccess: onSwapped })}
                      >
                        {r.use[applyTo]}
                      </Button>
                    </div>
                  ))}
                </li>
              );
            })}
          </ul>
        )}
        <Button variant="secondary" className="self-end" disabled={replace.isPending} onClick={close}>{r.close}</Button>
      </div>
    </Modal>
  );
}
