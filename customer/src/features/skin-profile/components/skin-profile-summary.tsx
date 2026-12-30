"use client";

import { ArrowRight, Pencil } from "lucide-react";
import type { ReactNode } from "react";

import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { SKIN_ANALYSIS_PATH } from "@/features/skin-analysis/lib/skin-analysis";
import { OwnedProductsEditor } from "@/features/skin-profile/components/owned-products";
import { useSkinLanguage } from "@/features/skin-profile/language";
import { IfReleased } from "@/features/recommendations/components/feature-link";
import { ROUTINE_PATH } from "@/features/skin-routine/lib/routine";
import type { Question, Questionnaire, SkinProfile } from "@/types/skin-profile";

export const SKIN_SUMMARY_HEADING_ID = "skin-summary-title";

export function Panel({ id, title, action, children }: { id: string; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-5 shadow-soft sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <h3 id={id} className="text-lg font-bold tracking-tight text-ink">
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** The saved answers in the words of the questionnaire. Unanswered questions are shown as such. */
export function SkinProfileSummary({ profile, questionnaire, onEdit }: { profile: SkinProfile; questionnaire: Questionnaire; onEdit: (screen: string | null) => void }) {
  const { t, text, date } = useSkinLanguage();
  const { answers } = profile;

  const valuesOf = (question: Question): string[] => {
    const label = (value: string) => {
      const option = question.options.find((item) => item.value === value);
      return option ? text(option, "label") : t.retiredAnswer;
    };
    if (!answers || question.key === "ownedProducts") return [];
    if (question.key === "ageRange") return profile.age.range ? [label(profile.age.range)] : [];
    if (question.key === "allergies") {
      const { selection, ingredients } = answers.allergies ?? { selection: [], ingredients: [] };
      return [...ingredients.map((ingredient) => text(ingredient, "name")), ...selection.filter((value) => value !== "KNOWN").map(label)];
    }
    if (question.key === "budget") return answers.budget ? [`${answers.budget.amount} ${answers.budget.currency ?? ""}`.trim()] : [];
    const value = answers[question.key];
    if (question.type === "TIME" || question.type === "TIMEZONE") return value ? [String(value).replaceAll("_", " ")] : [];
    return Array.isArray(value) ? value.map(label) : typeof value === "string" ? [label(value)] : [];
  };

  const routine = answers?.currentRoutine ?? null;
  const applies = (question: Question) => !question.visibleWhen || (question.visibleWhen.question === "currentRoutine" ? routine !== null && question.visibleWhen.in.includes(routine) : answers?.routineComplexity != null && question.visibleWhen.in.includes(answers.routineComplexity));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 id={SKIN_SUMMARY_HEADING_ID} tabIndex={-1} className="text-xl font-bold tracking-tight text-ink outline-none sm:text-2xl">
            {t.profile.title}
          </h2>
          {profile.submittedAt ? <p className="text-sm text-muted">{t.updated(date(profile.submittedAt))}</p> : null}
        </div>
        <div className="flex flex-wrap gap-3">
          <ButtonLink href={SKIN_ANALYSIS_PATH} variant="secondary">
            {t.profile.analysisLink}
            <ArrowRight aria-hidden="true" className="rtl:-scale-x-100" />
          </ButtonLink>
          <IfReleased feature="skinRoutine">
            <ButtonLink href={ROUTINE_PATH}>
              {t.profile.routineLink}
              <ArrowRight aria-hidden="true" className="rtl:-scale-x-100" />
            </ButtonLink>
          </IfReleased>
        </div>
      </div>

      {profile.completion.status === "INCOMPLETE" ? (
        <Alert title={t.profile.incompleteTitle}>
          <p>{t.profile.incompleteText}</p>
          <Button size="sm" className="mt-3" onClick={() => onEdit(questionnaire.screens.find((s) => s.questions.some((q) => (profile.completion.missing as string[]).includes(q.key)))?.key ?? null)}>
            {t.profile.complete}
          </Button>
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        {questionnaire.screens.map((screen) => {
          const questions = screen.questions.filter((question) => question.key !== "ownedProducts" && applies(question));
          if (questions.length === 0) return null;
          const title = text(screen, "title");
          return (
            <Panel
              key={screen.key}
              id={`skin-summary-${screen.key}`}
              title={title}
              action={
                <Button variant="ghost" size="sm" aria-label={`${t.edit}: ${title}`} onClick={() => onEdit(screen.key)}>
                  <Pencil aria-hidden="true" />
                  {t.edit}
                </Button>
              }
            >
              <dl className="flex flex-col gap-4 text-sm">
                {questions.map((question) => {
                  const values = valuesOf(question);
                  return (
                    <div key={question.key} className="flex flex-col gap-1.5">
                      <dt className="text-muted">{text(question, "title")}</dt>
                      {values.length > 0 ? (
                        <dd className="flex flex-wrap gap-2">
                          {values.map((value, position) => (
                            <span key={`${value}-${position}`} className="rounded-full bg-lavender px-3 py-1 font-semibold break-words text-brand-700">
                              {value}
                            </span>
                          ))}
                          {question.key === "ageRange" && profile.age.source === "DATE_OF_BIRTH" ? <span className="self-center text-xs text-muted">{t.profile.ageFromAccount}</span> : null}
                        </dd>
                      ) : (
                        <dd className="text-muted italic">{t.notAnswered}</dd>
                      )}
                    </div>
                  );
                })}
              </dl>
            </Panel>
          );
        })}
      </div>

      <Panel id="skin-owned-title" title={t.owned.title}>
        <p className="text-sm text-muted">{t.owned.text}</p>
        <OwnedProductsEditor />
      </Panel>

      <CareNotices notices={profile.notices} />
    </div>
  );
}

export function CareNotices({ notices }: { notices: SkinProfile["notices"] }) {
  const { t, text } = useSkinLanguage();
  if (notices.length === 0) return null;
  return (
    <Panel id="skin-care-title" title={t.analysis.care}>
      <ul className="flex list-disc flex-col gap-2 ps-5 text-sm text-ink-soft">
        {notices.map((notice) => (
          <li key={notice.code}>{text(notice, "text")}</li>
        ))}
      </ul>
    </Panel>
  );
}
