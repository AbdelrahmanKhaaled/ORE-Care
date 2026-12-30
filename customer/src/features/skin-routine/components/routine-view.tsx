"use client";

import { ArrowRight, ChevronLeft, ShoppingBag, Trash2 } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Modal } from "@/components/ui/modal";
import { SkinHeader, SkinHero, SkinSkeleton } from "@/features/skin-profile/components/skin-profile-view";
import { Panel } from "@/features/skin-profile/components/skin-profile-summary";
import { SkinArea } from "@/features/skin-profile/language";
import { SKIN_PROFILE_PATH } from "@/features/skin-profile/lib/skin-profile";
import { RoutineSteps } from "@/features/skin-routine/components/routine-steps";
import { SchedulePanel } from "@/features/skin-routine/components/schedule-panel";
import { SwapDialog } from "@/features/skin-routine/components/swap-dialog";
import {
  routineError,
  useActivateRoutine,
  useAddRoutineToCart,
  useCurrentRoutine,
  useDeleteRoutine,
  useEarlierRoutine,
  useGenerateRoutine,
  useRoutineHistory,
  useRoutineLanguage,
} from "@/features/skin-routine/hooks/use-routine";
import { productsToBuy } from "@/features/skin-routine/lib/routine";
import { formatPrice } from "@/lib/format";
import { isApiError } from "@/types/api-error";
import type { CartOutcome, Explained, Routine } from "@/types/routine";

const HEADING_ID = "routine-title";
type Done = "created" | "createdPartial" | "swapped" | "scheduleSaved" | "activated" | "removed";

/** `/account/routine`: the routine in use, earlier ones, and the way to make a new one. */
export function RoutineView() {
  const { r, t } = useRoutineLanguage();
  const current = useCurrentRoutine();
  const [viewing, setViewing] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  const show = (message: Done | null) => {
    setViewing(null);
    setDone(message);
    window.scrollTo?.({ top: 0 });
    requestAnimationFrame(() => document.getElementById(HEADING_ID)?.focus());
  };

  let body: ReactNode;
  if (viewing) {
    body = <EarlierRoutine key={viewing} id={viewing} onBack={() => show(null)} onDone={show} />;
  } else if (current.isError && !current.data && isApiError(current.error) && (current.error.details as { reason?: string } | undefined)?.reason === "FEATURE_NOT_AVAILABLE") {
    body = <Alert title={r.errors.notReleased} />;
  } else if (current.isError && !current.data) {
    body = <ErrorState title={r.loadFailed} description={t.retry} onRetry={() => void current.refetch()} retrying={current.isFetching} />;
  } else if (!current.data) {
    body = <SkinSkeleton label={r.loading} />;
  } else {
    const { routine, readiness } = current.data;
    body = (
      <>
        {routine ? <ActiveRoutine key={routine.id} routine={routine} canGenerate={readiness.canGenerate} onDone={show} /> : <Start readiness={readiness} onDone={show} />}
        <History onOpen={(id) => { setDone(null); setViewing(id); window.scrollTo?.({ top: 0 }); }} />
      </>
    );
  }

  return (
    <SkinArea>
      <SkinHeader title={r.title} subtitle={r.subtitle} />
      {done ? <Alert tone="success">{r[done]}</Alert> : null}
      {body}
    </SkinArea>
  );
}

/** Before the session is known. */
export function RoutinePageSkeleton() {
  const { r } = useRoutineLanguage();
  return (
    <SkinArea>
      <SkinHeader title={r.title} subtitle={r.subtitle} />
      <SkinSkeleton label={r.loading} />
    </SkinArea>
  );
}

function Reasons({ items }: { items: Explained[] }) {
  const { text } = useRoutineLanguage();
  return items.length === 1 ? <p>{text(items[0]!, "text")}</p> : <ul className="list-disc ps-5">{items.map((item) => <li key={item.code}>{text(item, "text")}</li>)}</ul>;
}

/** One attempt keeps its key until it is answered, so trying again after a lost answer never makes two routines. */
function useGenerate(onDone: (message: Done) => void) {
  const generate = useGenerateRoutine();
  const key = useRef<string | null>(null);
  const start = () => {
    key.current ??= crypto.randomUUID();
    generate.mutate(key.current, {
      onSuccess: ({ outcome, routine }) => {
        key.current = null;
        if (routine) onDone(outcome === "PARTIAL" ? "createdPartial" : "created");
      },
      onError: (error) => {
        if (isApiError(error) && error.status >= 400 && error.status < 500) key.current = null;
      },
    });
  };
  return { start, generate };
}

/** Why no routine was made, or why asking failed. */
function GenerateResult({ generate, kept }: { generate: ReturnType<typeof useGenerateRoutine>; kept: boolean }) {
  const { r } = useRoutineLanguage();
  if (generate.isError) return <Alert tone="danger">{routineError(generate.error, r)}</Alert>;
  if (!generate.data || generate.data.routine) return null;
  return (
    <Alert tone="warning" title={r.notCreated}>
      <Reasons items={generate.data.reasons} />
      {kept ? <p>{r.kept}</p> : null}
    </Alert>
  );
}

function Start({ readiness, onDone }: { readiness: { canGenerate: boolean; reasons: Explained[] }; onDone: (message: Done) => void }) {
  const { r } = useRoutineLanguage();
  const { start, generate } = useGenerate(onDone);
  return (
    <>
      <GenerateResult generate={generate} kept={false} />
      <SkinHero id={HEADING_ID} title={r.introTitle} text={r.introText} points={r.introPoints}>
        {readiness.canGenerate ? (
          <Button variant="light" size="lg" loading={generate.isPending} onClick={start}>
            {r.create}
            <ArrowRight aria-hidden="true" className="rtl:-scale-x-100" />
          </Button>
        ) : null}
      </SkinHero>
      {readiness.canGenerate ? null : <NotReady reasons={readiness.reasons} />}
    </>
  );
}

function NotReady({ reasons }: { reasons: Explained[] }) {
  const { r } = useRoutineLanguage();
  return (
    <Alert title={r.notReady}>
      <Reasons items={reasons} />
      <ButtonLink href={SKIN_PROFILE_PATH} size="sm" className="mt-3">{r.openProfile}</ButtonLink>
    </Alert>
  );
}

function ActiveRoutine({ routine, canGenerate, onDone }: { routine: Routine; canGenerate: boolean; onDone: (message: Done) => void }) {
  const { r, date } = useRoutineLanguage();
  const { start, generate } = useGenerate(onDone);
  const [swapping, setSwapping] = useState<string | null>(null);
  const { status, reasons } = routine.state;
  const step = routine.periods.flatMap((period) => period.steps).find((item) => item.id === swapping);
  // Without what a new routine needs, the way forward is the questionnaire. The reasons are shown once, by the state above.
  const again = canGenerate ? <Button variant={status === "CURRENT" ? "secondary" : "primary"} loading={generate.isPending} onClick={start}>{r.again}</Button> : (
    <ButtonLink href={SKIN_PROFILE_PATH} size="sm">{r.openProfile}</ButtonLink>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 id={HEADING_ID} tabIndex={-1} className="text-xl font-bold tracking-tight text-ink outline-none sm:text-2xl">{r.madeOn(date(routine.createdAt))}</h2>
        {status === "CURRENT" ? again : null}
      </div>
      <GenerateResult generate={generate} kept />
      {status === "NEEDS_REVIEW" ? (
        <Alert tone="danger" title={r.review}>
          <p>{r.reviewText}</p>
          <Reasons items={reasons} />
          <div className="mt-3">{again}</div>
        </Alert>
      ) : status === "OUTDATED" ? (
        <Alert title={r.changed}>
          <Reasons items={reasons} />
          <div className="mt-3">{again}</div>
        </Alert>
      ) : null}

      {/* Swapping starts from today's answers, so it is offered only while they are the ones the routine was made from. */}
      <RoutineSteps routine={routine} onSwap={canGenerate && !reasons.some((reason) => reason.code === "PROFILE_CHANGED") ? (item) => setSwapping(item.id) : undefined} canBuy={status !== "NEEDS_REVIEW"} />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <CostPanel routine={routine} />
        <SchedulePanel key={routine.version} routine={routine} onSaved={() => onDone("scheduleSaved")} />
      </div>
      <Notices items={routine.notices} />
      <RemoveButton id={routine.id} onRemoved={() => onDone("removed")} />
      {step ? <SwapDialog routine={routine} step={step} onClose={() => setSwapping(null)} onSwapped={() => { setSwapping(null); onDone("swapped"); }} /> : null}
    </div>
  );
}

function CostPanel({ routine }: { routine: Routine }) {
  const { r } = useRoutineLanguage();
  const add = useAddRoutineToCart();
  const { cost } = routine;
  const count = productsToBuy(routine).length;
  const required = productsToBuy(routine, true).length;
  const outcomes = add.data?.items.reduce<Partial<Record<CartOutcome, number>>>((all, item) => ({ ...all, [item.outcome]: (all[item.outcome] ?? 0) + 1 }), {});
  return (
    <Panel id="routine-cost" title={r.cost}>
      <div className="flex flex-col gap-1 text-sm">
        <p className="text-lg font-bold text-ink">{r.costNow(formatPrice(cost.current ?? 0))}</p>
        {cost.estimated !== null && cost.estimated !== cost.current ? <p className="text-muted">{r.costChanged(formatPrice(cost.estimated))}</p> : null}
        {cost.budget !== null ? <p className="text-muted">{r.budget(formatPrice(cost.budget))}</p> : null}
      </div>
      {count > 0 && routine.state.status !== "NEEDS_REVIEW" ? (
        <div className="flex flex-wrap gap-3">
          <Button className="w-fit" loading={add.isPending} onClick={() => add.mutate({ id: routine.id })}>
            <ShoppingBag aria-hidden="true" />
            {r.addAll(count)}
          </Button>
          {required > 0 && required < count ? <Button variant="secondary" disabled={add.isPending} onClick={() => add.mutate({ id: routine.id, scope: "REQUIRED" })}>{r.addRequired(required)}</Button> : null}
        </div>
      ) : null}
      {add.isError ? <Alert tone="danger">{routineError(add.error, r)}</Alert> : null}
      {outcomes ? (
        <Alert tone={outcomes.ADDED || outcomes.ALREADY_IN_CART ? "success" : "warning"}>
          <ul>{(Object.keys(outcomes) as CartOutcome[]).map((outcome) => <li key={outcome}>{r.cart[outcome](outcomes[outcome]!)}</li>)}</ul>
          <ButtonLink href="/cart" variant="link" className="mt-1">{r.viewCart}</ButtonLink>
        </Alert>
      ) : null}
    </Panel>
  );
}

function Notices({ items }: { items: Explained[] }) {
  const { t, text } = useRoutineLanguage();
  return items.length === 0 ? null : (
    <Panel id="routine-notices" title={t.analysis.care}>
      <ul className="flex list-disc flex-col gap-2 ps-5 text-sm text-ink-soft">{items.map((notice) => <li key={notice.code}>{text(notice, "text")}</li>)}</ul>
    </Panel>
  );
}

function History({ onOpen }: { onOpen: (id: string) => void }) {
  const { r, t, dateTime } = useRoutineLanguage();
  const history = useRoutineHistory();
  if (history.isError && !history.data) {
    return (
      <Alert tone="danger" title={r.loadFailed}>
        <button type="button" className="font-semibold underline" onClick={() => void history.refetch()}>{t.retry}</button>
      </Alert>
    );
  }
  if (!history.data?.some((item) => !item.isActive)) return null;
  return (
    <Panel id="routine-history" title={r.history}>
      <p className="text-sm text-muted">{r.historyText}</p>
      <ul className="flex flex-col divide-y divide-line">
        {history.data.map((item) => {
          const made = dateTime(item.createdAt);
          return (
            <li key={item.id} className="flex items-center justify-between gap-3 py-3 text-sm">
              <span className="text-ink-soft">{r.historyItem(made, item.stepCount)}</span>
              {item.isActive ? (
                <Badge tone="success" size="sm">{r.active}</Badge>
              ) : (
                <Button variant="ghost" size="sm" aria-label={r.open(made)} onClick={() => onOpen(item.id)}>
                  <ArrowRight aria-hidden="true" className="rtl:-scale-x-100" />
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function EarlierRoutine({ id, onBack, onDone }: { id: string; onBack: () => void; onDone: (message: Done) => void }) {
  const { r, date } = useRoutineLanguage();
  const query = useEarlierRoutine(id);
  const activate = useActivateRoutine();
  const back = (
    <Button variant="ghost" className="w-fit" onClick={onBack}>
      <ChevronLeft aria-hidden="true" className="rtl:-scale-x-100" />
      {r.back}
    </Button>
  );
  if (query.isError && !query.data) return <>{back}<Alert tone="danger">{routineError(query.error, r)}</Alert></>;
  if (!query.data) return <>{back}<SkinSkeleton label={r.loading} /></>;
  const routine = query.data;
  return (
    <div className="flex flex-col gap-6">
      {back}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 id={HEADING_ID} tabIndex={-1} className="text-xl font-bold tracking-tight text-ink outline-none sm:text-2xl">{r.madeOn(date(routine.createdAt))}</h2>
        <Button variant="secondary" loading={activate.isPending} onClick={() => activate.mutate(routine, { onSuccess: () => onDone("activated") })}>{r.activate}</Button>
      </div>
      {activate.isError ? <Alert tone="danger">{routineError(activate.error, r)}</Alert> : null}
      <Alert>{r.archived}</Alert>
      <RoutineSteps routine={routine} />
      <Notices items={routine.notices} />
      <RemoveButton id={routine.id} onRemoved={() => onDone("removed")} />
    </div>
  );
}

function RemoveButton({ id, onRemoved }: { id: string; onRemoved: () => void }) {
  const { r, t, locale } = useRoutineLanguage();
  const remove = useDeleteRoutine();
  const [confirming, setConfirming] = useState(false);
  // Not a `mutate` callback: the routine leaves the screen while the page is loaded again.
  const run = async () => {
    try {
      await remove.mutateAsync(id);
    } catch {
      return; // Shown in the dialog.
    }
    onRemoved();
  };
  return (
    <>
      <Button variant="ghost" className="w-fit text-danger" onClick={() => setConfirming(true)}>
        <Trash2 aria-hidden="true" />
        {r.remove}
      </Button>
      <Modal open={confirming} onClose={() => !remove.isPending && setConfirming(false)} role="alertdialog" labelledBy="routine-delete-title" describedBy="routine-delete-text">
        <div lang={locale} dir={locale === "ar" ? "rtl" : "ltr"} className="flex flex-col gap-5">
          <h2 id="routine-delete-title" className="text-xl font-bold text-ink">{r.confirmTitle}</h2>
          <p id="routine-delete-text" className="text-sm text-muted">{r.confirmText}</p>
          {remove.isError ? <Alert tone="danger">{routineError(remove.error, r)}</Alert> : null}
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="secondary" disabled={remove.isPending} onClick={() => setConfirming(false)}>{t.cancel}</Button>
            <Button variant="danger" loading={remove.isPending} onClick={() => void run()}>{r.confirm}</Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
