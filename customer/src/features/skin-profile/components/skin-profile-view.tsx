"use client";

import { ArrowRight, Check, ChevronLeft } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { ACCOUNT_PATH } from "@/features/account/lib/profile";
import { SkinPrivacyPanel } from "@/features/skin-profile/components/privacy-panel";
import { QuestionnaireForm } from "@/features/skin-profile/components/questionnaire-form";
import { SKIN_SUMMARY_HEADING_ID, SkinProfileSummary } from "@/features/skin-profile/components/skin-profile-summary";
import { useQuestionnaire, useSkinPrivacy, useSkinProfile } from "@/features/skin-profile/hooks/use-skin-profile";
import { SkinArea, SkinLanguageToggle, useSkinLanguage } from "@/features/skin-profile/language";
import { progressKey, readProgress } from "@/features/skin-profile/lib/questionnaire";
import { useAuthStore } from "@/stores/auth.store";

const INTRO_HEADING_ID = "skin-intro-title";

type Mode = { editing: false } | { editing: true; screen: string | null };
type Message = { tone: "success" | "warning"; text: "saved" | "choiceNotSaved" | "deleted" };

/** `/account/skin-profile`: the saved answers, the questionnaire that creates and edits them, and the privacy choices. */
export function SkinProfileView() {
  const { t } = useSkinLanguage();
  const profile = useSkinProfile();
  const questionnaire = useQuestionnaire();
  const privacy = useSkinPrivacy();
  const userId = useAuthStore((state) => state.user?.id);
  const [mode, setMode] = useState<Mode>({ editing: false });
  const [message, setMessage] = useState<Message | null>(null);

  const stopEditing = (result: Message | null) => {
    setMode({ editing: false });
    setMessage(result);
    requestAnimationFrame(() => (document.getElementById(SKIN_SUMMARY_HEADING_ID) ?? document.getElementById(INTRO_HEADING_ID))?.focus());
  };
  const edit = (screen: string | null) => {
    setMessage(null);
    setMode({ editing: true, screen });
    window.scrollTo?.({ top: 0 });
  };

  let body;
  if ((profile.isError && !profile.data) || (questionnaire.isError && !questionnaire.data)) {
    body = (
      <ErrorState
        title={profile.isError ? t.profile.loadFailed : t.profile.questionsFailed}
        description={t.retry}
        onRetry={() => {
          if (profile.isError) void profile.refetch();
          if (questionnaire.isError) void questionnaire.refetch();
        }}
        retrying={profile.isFetching || questionnaire.isFetching}
      />
    );
  } else if (!profile.data || !questionnaire.data || !userId) {
    body = <SkinSkeleton label={t.profile.loading} />;
  } else if (mode.editing) {
    body = (
      <QuestionnaireForm
        questionnaire={questionnaire.data}
        profile={profile.data}
        privacy={privacy.data}
        storageKey={progressKey(userId, questionnaire.data.version)}
        initialScreen={mode.screen}
        onDone={(result) => stopEditing(result === "saved" ? { tone: "success", text: "saved" } : { tone: "warning", text: "choiceNotSaved" })}
        onCancel={() => stopEditing(null)}
      />
    );
  } else {
    const started = readProgress(progressKey(userId, questionnaire.data.version)) !== null;
    body = (
      <>
        {profile.data.exists ? (
          <SkinProfileSummary profile={profile.data} questionnaire={questionnaire.data} onEdit={edit} />
        ) : (
          <Intro screens={questionnaire.data.screens.length} started={started} onStart={() => edit(null)} />
        )}
        <SkinPrivacyPanel notice={questionnaire.data.notice} onDeleted={() => stopEditing({ tone: "success", text: "deleted" })} />
      </>
    );
  }

  const messageText = message && (message.text === "deleted" ? t.privacy.deleted : t.profile[message.text]);
  return (
    <SkinArea>
      <SkinHeader title={t.profile.title} subtitle={t.profile.subtitle} />
      {message ? <Alert tone={message.tone}>{messageText}</Alert> : null}
      {body}
    </SkinArea>
  );
}

export function SkinHeader({ title, subtitle }: { title: string; subtitle: string }) {
  const { t } = useSkinLanguage();
  return (
    <header className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <Link
          href={ACCOUNT_PATH}
          className="inline-flex w-fit items-center gap-1 rounded-full text-sm font-semibold text-muted hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        >
          <ChevronLeft aria-hidden="true" className="size-4 rtl:-scale-x-100" />
          {t.account}
        </Link>
        <SkinLanguageToggle />
      </div>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">{title}</h1>
        <p className="text-sm text-muted">{subtitle}</p>
      </div>
    </header>
  );
}

/** The large first panel of the skin pages before there is anything to show. */
export function SkinHero({ id, title, text, points, children }: { id: string; title: string; text: string; points?: string[]; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="relative isolate grid gap-8 overflow-hidden rounded-hero bg-brand-gradient-deep p-6 text-white shadow-glow sm:p-10 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:gap-12">
      <div className="flex flex-col items-start gap-5">
        <h2 id={id} tabIndex={-1} className="font-display text-4xl leading-tight font-semibold outline-none sm:text-5xl">
          {title}
        </h2>
        <p className="max-w-xl text-base text-white/85">{text}</p>
        {children}
      </div>
      {points ? (
        <ul className="flex flex-col gap-3">
          {points.map((point) => (
            <li key={point} className="flex items-start gap-3 rounded-card border border-white/20 bg-white/10 p-4 text-sm font-semibold">
              <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              {point}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function Intro({ screens, started, onStart }: { screens: number; started: boolean; onStart: () => void }) {
  const { t } = useSkinLanguage();
  return (
    <SkinHero id={INTRO_HEADING_ID} title={t.profile.introTitle} text={t.profile.introText(screens)} points={t.profile.introPoints}>
      <Button variant="light" size="lg" onClick={onStart}>
        {started ? t.profile.resume : t.profile.start}
        <ArrowRight aria-hidden="true" className="rtl:-scale-x-100" />
      </Button>
    </SkinHero>
  );
}

export function SkinSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-6">
      <Skeleton className="h-52 rounded-hero" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Skeleton className="h-44 rounded-panel" />
        <Skeleton className="h-44 rounded-panel" />
      </div>
    </div>
  );
}

/** Before the session is known. */
export function SkinPageSkeleton({ page }: { page: "profile" | "analysis" }) {
  const { t } = useSkinLanguage();
  return (
    <SkinArea>
      <SkinHeader title={t[page].title} subtitle={t[page].subtitle} />
      <SkinSkeleton label={t[page].loading} />
    </SkinArea>
  );
}
