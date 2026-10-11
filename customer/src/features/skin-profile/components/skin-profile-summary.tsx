"use client";

import { Pencil, ScanFace, Sparkles } from "lucide-react";
import type { ReactNode } from "react";

import { Button, ButtonLink } from "@/components/ui/button";
import { AI_ANALYSIS_HREF } from "@/config/navigation";
import { CONCERN_ICONS, PREFERENCE_ICONS, SKIN_TYPE_ICONS } from "@/features/skin-profile/components/skin-icons";
import { ageRangeLabel, preferenceLabel } from "@/features/skin-profile/lib/skin-profile";
import { formatOrderDate } from "@/features/orders/lib/orders";
import type { SkinProfile } from "@/types/skin-profile";

export const SKIN_SUMMARY_HEADING_ID = "skin-summary-title";

interface SkinProfileSummaryProps {
  profile: SkinProfile;
  /** Opens the editor on the step that holds this answer. */
  onEdit: (step: number) => void;
}

function Section({ title, id, step, onEdit, children }: { title: string; id: string; step: number; onEdit: (step: number) => void; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-5 shadow-soft sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h3 id={id} className="text-lg font-bold tracking-tight text-ink">
          {title}
        </h3>
        <Button variant="ghost" size="sm" onClick={() => onEdit(step)} aria-label={`Edit ${title.toLowerCase()}`}>
          <Pencil aria-hidden="true" />
          Edit
        </Button>
      </div>
      {children}
    </section>
  );
}

const nothing = (text: string) => <p className="text-sm text-muted">{text}</p>;

/** The saved answers, laid out like the app's "Your skin profile" card and quiz choices. */
export function SkinProfileSummary({ profile, onEdit }: SkinProfileSummaryProps) {
  const { skinType, questionnaire, goals, concerns, updatedAt } = profile;
  const SkinIcon = (skinType && SKIN_TYPE_ICONS[skinType.code]) || Sparkles;
  const PreferenceIcon = questionnaire ? PREFERENCE_ICONS[questionnaire.productPreference] : Sparkles;
  const updated = updatedAt ? formatOrderDate(updatedAt) : null;

  return (
    <div className="flex flex-col gap-6">
      <section
        aria-labelledby={SKIN_SUMMARY_HEADING_ID}
        className="relative isolate overflow-hidden rounded-hero bg-brand-gradient-deep p-6 text-white shadow-glow sm:p-10"
      >
        <span aria-hidden="true" className="absolute -top-20 -right-16 -z-10 size-72 rounded-full bg-white/10 blur-2xl" />
        <span aria-hidden="true" className="absolute -bottom-24 left-1/3 -z-10 size-64 rounded-full bg-violet-accent/40 blur-3xl" />
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 items-start gap-4 sm:gap-5">
            <span aria-hidden="true" className="flex size-14 shrink-0 items-center justify-center rounded-full bg-white/20 ring-2 ring-white/40 backdrop-blur-md sm:size-16">
              <SkinIcon className="size-7" />
            </span>
            <div className="flex min-w-0 flex-col gap-1.5">
              <p className="inline-flex items-center gap-2 text-xs font-bold tracking-[0.14em] text-white/80 uppercase">
                <Sparkles aria-hidden="true" className="size-3.5" />
                Your skin profile
              </p>
              <h2
                id={SKIN_SUMMARY_HEADING_ID}
                tabIndex={-1}
                className="font-display text-4xl leading-none font-semibold break-words outline-none sm:text-5xl"
              >
                {skinType?.name ?? "Skin type not set"}
              </h2>
              {skinType?.description ? <p className="max-w-2xl text-sm text-white/80 sm:text-[0.9375rem]">{skinType.description}</p> : null}
              {updated ? <p className="text-xs text-white/70">Last updated {updated}</p> : null}
            </div>
          </div>
          <div className="flex flex-wrap gap-3 self-start md:shrink-0 md:self-center">
            <ButtonLink href={AI_ANALYSIS_HREF} variant="light">
              <ScanFace aria-hidden="true" />
              AI skin analysis
            </ButtonLink>
            <Button
              variant="ghost"
              onClick={() => onEdit(0)}
              className="border border-white/40 text-white hover:bg-white/15 hover:text-white"
            >
              <Pencil aria-hidden="true" />
              Edit skin profile
            </Button>
          </div>
        </div>
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <Section title="About you" id="skin-about-title" step={1} onEdit={onEdit}>
          {questionnaire ? (
            <dl className="flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <dt className="text-xs font-semibold tracking-wide text-muted uppercase">Age range</dt>
                <dd className="text-[0.9375rem] font-semibold text-ink">{ageRangeLabel(questionnaire.ageRange)}</dd>
              </div>
              <div className="flex flex-col gap-1">
                <dt className="text-xs font-semibold tracking-wide text-muted uppercase">Product preference</dt>
                <dd className="flex items-center gap-2 text-[0.9375rem] font-semibold text-ink">
                  <PreferenceIcon aria-hidden="true" className="size-4.5 text-brand-600" />
                  {preferenceLabel(questionnaire.productPreference)}
                </dd>
              </div>
            </dl>
          ) : (
            nothing("Not answered yet.")
          )}
        </Section>

        <Section title="Beauty goals" id="skin-goals-title" step={1} onEdit={onEdit}>
          {goals.length > 0 ? (
            <ul aria-label="Your beauty goals" className="flex flex-wrap gap-2">
              {goals.map((goal) => (
                <li key={goal.id} className="rounded-full bg-lavender px-3.5 py-1.5 text-sm font-semibold text-brand-700">
                  {goal.name}
                </li>
              ))}
            </ul>
          ) : (
            nothing("No goals chosen yet.")
          )}
        </Section>

        <Section title="Skin concerns" id="skin-concerns-title" step={2} onEdit={onEdit}>
          {concerns.length > 0 ? (
            <ul aria-label="Your skin concerns" className="flex flex-col gap-3">
              {concerns.map((concern) => {
                const Icon = CONCERN_ICONS[concern.code] ?? Sparkles;
                return (
                  <li key={concern.id} className="flex items-center gap-3">
                    <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-lavender text-brand-600">
                      <Icon className="size-4.5" />
                    </span>
                    <span className="text-sm font-semibold break-words text-ink">{concern.name}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            nothing("No concerns chosen yet.")
          )}
        </Section>
      </div>
    </div>
  );
}
