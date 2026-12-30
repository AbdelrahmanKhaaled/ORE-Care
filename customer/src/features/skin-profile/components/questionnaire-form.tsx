"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import { type FormEvent, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { QuestionField } from "@/features/skin-profile/components/question-field";
import { useSetPersonalization, useSubmitAnswers } from "@/features/skin-profile/hooks/use-skin-profile";
import { useSkinLanguage } from "@/features/skin-profile/language";
import {
  type DraftChanges,
  type Problems,
  type SaveProblem,
  answerChanges,
  currentDraft,
  isAnswered,
  problemsOf,
  readProgress,
  savedDraft,
  saveProblem,
  visibleScreens,
  writeProgress,
} from "@/features/skin-profile/lib/questionnaire";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import type { Questionnaire, SkinPrivacy, SkinProfile } from "@/types/skin-profile";

const REVIEW = "review";
const TITLE_ID = "skin-step-title";

interface QuestionnaireFormProps {
  questionnaire: Questionnaire;
  profile: SkinProfile;
  privacy: SkinPrivacy | undefined;
  /** Where unsaved answers are kept in this browser tab. */
  storageKey: string;
  /** Screen to open; otherwise the one the customer left. */
  initialScreen: string | null;
  onDone: (result: "saved" | "choice-not-saved") => void;
  onCancel: () => void;
}

/**
 * The questionnaire, one screen at a time, followed by the notice about how answers are used. The parent keeps this
 * mounted while the profile or the questions are loaded again, so a rejected save never loses what was typed.
 */
export function QuestionnaireForm({ questionnaire, profile, privacy, storageKey, initialScreen, onDone, onCancel }: QuestionnaireFormProps) {
  const { t, text } = useSkinLanguage();
  const client = useQueryClient();
  const submit = useSubmitAnswers();
  const personalization = useSetPersonalization();
  const [stored] = useState(() => readProgress(storageKey));
  const [changes, setChanges] = useState<DraftChanges>(stored?.changes ?? {});
  const [screenKey, setScreenKey] = useState(initialScreen ?? stored?.screen ?? "");
  const [problems, setProblems] = useState<Problems>({});
  const [failure, setFailure] = useState<SaveProblem["message"] | null>(null);
  const [choice, setChoice] = useState<boolean | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const saved = useMemo(() => savedDraft(profile, questionnaire), [profile, questionnaire]);
  const draft = currentDraft(saved, changes, profile, questionnaire);
  const screens = visibleScreens(questionnaire, profile, draft);
  const steps = [...screens.map((screen) => screen.key), REVIEW];
  const index = Math.max(0, steps.indexOf(screenKey));
  const screen = screens[index];
  const editing = profile.completion.status === "COMPLETE";
  const askChoice = privacy !== undefined && (privacy.personalization.status === "NOT_SET" || privacy.personalization.noticeVersion !== privacy.currentNoticeVersion);
  const saving = submit.isPending || personalization.isPending;

  const goTo = (key: string, nextChanges = changes) => {
    setScreenKey(key);
    writeProgress(storageKey, { screen: key, changes: nextChanges });
    requestAnimationFrame(() => headingRef.current?.focus());
  };

  const change = (update: DraftChanges) => {
    const next = { ...changes, ...update };
    setChanges(next);
    writeProgress(storageKey, { screen: steps[index]!, changes: next });
    const answered = Object.keys(update) as (keyof Problems)[];
    if (answered.some((key) => problems[key])) setProblems(Object.fromEntries(Object.entries(problems).filter(([key]) => !answered.includes(key as keyof Problems))));
  };

  /** Shows the first screen with a problem and moves to the question. */
  const show = (found: Problems) => {
    setProblems(found);
    const target = screens.find((item) => item.questions.some((question) => found[question.key]));
    if (!target) return;
    if (target.key !== screen?.key) setScreenKey(target.key);
    const key = target.questions.find((question) => found[question.key])!.key;
    requestAnimationFrame(() => document.getElementById(`skin-${key}`)?.focus());
  };

  const next = () => {
    const found = problemsOf(screen?.questions ?? [], draft);
    if (Object.keys(found).length > 0) return show(found);
    goTo(steps[index + 1]!);
  };

  const save = async () => {
    const found = problemsOf(screens.flatMap((item) => item.questions), draft);
    if (Object.keys(found).length > 0) {
      setFailure("review");
      return show(found);
    }
    setFailure(null);
    const answers = answerChanges(saved, draft, screens);
    try {
      if (Object.keys(answers).length > 0 || !profile.exists) {
        await submit.mutateAsync({
          questionnaireVersion: questionnaire.version,
          expectedProfileVersion: profile.version,
          noticeVersion: questionnaire.notice.version,
          answers,
        });
      }
    } catch (error) {
      const problem = saveProblem(error);
      setFailure(problem.message);
      show(problem.questions);
      if (problem.reload === "profile") await client.invalidateQueries({ queryKey: queryKeys.customer.skinProfile() });
      if (problem.reload === "questionnaire") {
        await Promise.all([client.invalidateQueries({ queryKey: queryKeys.skinQuestionnaire() }), client.invalidateQueries({ queryKey: queryKeys.customer.skinPrivacy() })]);
      }
      return;
    }
    writeProgress(storageKey, null);
    if (choice === null) return onDone("saved");
    personalization.mutate(
      { granted: choice, noticeVersion: questionnaire.notice.version },
      { onSuccess: () => onDone("saved"), onError: () => onDone("choice-not-saved") },
    );
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (screen) next();
    else void save();
  };

  const skippable = screen !== undefined && screen.questions.every((question) => !question.required && !isAnswered(draft, question.key));
  const description = screen ? text(screen, "description") : "";

  return (
    <form noValidate onSubmit={onSubmit} aria-labelledby={TITLE_ID} className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <div role="progressbar" aria-label={t.form.progress} aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={index + 1} className="h-1.5 overflow-hidden rounded-full bg-lavender-strong">
          <div className="h-full rounded-full bg-brand-600 transition-[width]" style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
        </div>
        <p className="text-xs font-bold text-brand-600">{t.form.step(index + 1, steps.length)}</p>
        <h2 id={TITLE_ID} ref={headingRef} tabIndex={-1} className="text-2xl font-bold tracking-tight text-ink outline-none sm:text-3xl">
          {screen ? text(screen, "title") : t.form.reviewTitle}
        </h2>
        {description ? <p className="text-[0.9375rem] text-muted">{description}</p> : null}
      </div>

      {failure ? <Alert tone={failure === "stale" || failure === "notice" ? "warning" : "danger"}>{t.form.saveErrors[failure]}</Alert> : null}

      {screen ? (
        <div key={screen.key} className="flex flex-col gap-8">
          {screen.questions.map((question) => (
            <QuestionField key={question.key} question={question} draft={draft} problem={problems[question.key]} onChange={change} />
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <Notice text={text(questionnaire.notice, "text")} />
          {askChoice ? (
            <fieldset className="flex flex-col gap-3">
              <legend className="mb-1 text-base font-bold text-ink">{t.form.personalizationQuestion}</legend>
              <p className="text-sm text-muted">{t.form.personalizationHint}</p>
              {[true, false].map((granted) => (
                <label key={String(granted)} className={cn("flex min-h-13 cursor-pointer items-center gap-3 rounded-card border px-4 py-3 text-sm font-semibold", choice === granted ? "border-brand-600 bg-lavender" : "border-line-strong bg-surface")}>
                  <input type="radio" name="skin-personalization" checked={choice === granted} onChange={() => setChoice(granted)} className="size-4 accent-brand-600" />
                  {granted ? t.form.personalizationYes : t.form.personalizationNo}
                </label>
              ))}
            </fieldset>
          ) : null}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-5">
        {index > 0 ? (
          <Button variant="secondary" disabled={saving} onClick={() => goTo(steps[index - 1]!)}>
            <ArrowLeft aria-hidden="true" className="rtl:-scale-x-100" />
            {t.form.back}
          </Button>
        ) : null}
        {screen ? (
          <Button type="submit" variant={editing ? "secondary" : "primary"} disabled={saving}>
            {skippable ? t.form.skip : t.form.next}
            <ArrowRight aria-hidden="true" className="rtl:-scale-x-100" />
          </Button>
        ) : (
          <Button type="submit" loading={saving}>
            {t.form.save}
          </Button>
        )}
        {editing && screen ? (
          <Button loading={saving} onClick={() => void save()}>
            {t.form.saveChanges}
          </Button>
        ) : null}
        <Button
          variant="ghost"
          disabled={saving}
          className="ms-auto"
          onClick={() => {
            writeProgress(storageKey, null);
            onCancel();
          }}
        >
          {Object.keys(changes).length > 0 ? t.form.discard : t.cancel}
        </Button>
      </div>
      {editing && screen ? <Notice text={text(questionnaire.notice, "text")} /> : null}
    </form>
  );
}

function Notice({ text }: { text: string }) {
  const { t } = useSkinLanguage();
  return (
    <div className="flex flex-col gap-1 rounded-card border border-line bg-lavender/50 p-4 text-sm text-ink-soft">
      <p className="font-bold text-ink">{t.form.reviewText}</p>
      <p className="whitespace-pre-line">{text}</p>
    </div>
  );
}
