"use client";

import { ArrowRight, ChevronLeft, Droplets, Sparkles, Target } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { ACCOUNT_PATH } from "@/features/account/lib/profile";
import { SkinProfileEditor } from "@/features/skin-profile/components/skin-profile-editor";
import { SKIN_SUMMARY_HEADING_ID, SkinProfileSummary } from "@/features/skin-profile/components/skin-profile-summary";
import { useSkinProfile, useSkinProfileOptions } from "@/features/skin-profile/hooks/use-skin-profile";

const INTRO_STEPS = [
  { icon: Droplets, title: "Your skin type", text: "How your skin feels day to day." },
  { icon: Target, title: "Your goals", text: "Age range, product preference and what you want to achieve." },
  { icon: Sparkles, title: "Your concerns", text: "What you'd most like to improve." },
];

type Mode = { editing: false } | { editing: true; step: number };

/** `/account/skin-profile`: the saved answers, or the three-step quiz to create and edit them. */
export function SkinProfileView() {
  const profile = useSkinProfile();
  const options = useSkinProfileOptions();
  const [mode, setMode] = useState<Mode>({ editing: false });
  const [announcement, setAnnouncement] = useState("");

  const startEditing = (step: number) => setMode({ editing: true, step });
  const stopEditing = (message: string) => {
    setMode({ editing: false });
    setAnnouncement(message);
    requestAnimationFrame(() => (document.getElementById(SKIN_SUMMARY_HEADING_ID) ?? document.getElementById("skin-intro-title"))?.focus());
  };

  let body;
  if (profile.isError && !profile.data) {
    body = (
      <ErrorState
        title="Your skin profile didn't load"
        description="We couldn't load your skin profile. Please try again."
        onRetry={() => void profile.refetch()}
        retrying={profile.isFetching}
      />
    );
  } else if (!profile.data) {
    body = <SkinProfileSkeleton />;
  } else if (mode.editing) {
    body = options.data ? (
      <SkinProfileEditor
        profile={profile.data}
        options={options.data}
        initialStep={mode.step}
        onDone={(saved) => stopEditing(saved ? "Your skin profile was saved." : "No changes to save.")}
        onCancel={() => stopEditing(profile.data.exists ? "Editing cancelled. Your skin profile is unchanged." : "Skin profile not saved.")}
      />
    ) : options.isError ? (
      <ErrorState
        title="The skin profile questions didn't load"
        description="We couldn't load the skin types, goals and concerns. Please try again."
        onRetry={() => void options.refetch()}
        retrying={options.isFetching}
      />
    ) : (
      <SkinProfileSkeleton label="Loading the skin profile questions" />
    );
  } else if (profile.data.exists) {
    body = <SkinProfileSummary profile={profile.data} onEdit={startEditing} />;
  } else {
    body = <SkinProfileIntro onStart={() => startEditing(0)} />;
  }

  return (
    <div className="container-page flex flex-col gap-6 pt-6 pb-32 sm:gap-8 sm:pt-10 md:pb-20">
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <header className="flex flex-col gap-3">
        <Link
          href={ACCOUNT_PATH}
          className="inline-flex w-fit items-center gap-1 rounded-full text-sm font-semibold text-muted hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
          My account
        </Link>
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">Skin profile</h1>
          <p className="text-sm text-muted">Your skin type, goals and concerns, so ORÈ CARE can be tailored to you.</p>
        </div>
      </header>
      {body}
    </div>
  );
}

function SkinProfileIntro({ onStart }: { onStart: () => void }) {
  return (
    <section
      aria-labelledby="skin-intro-title"
      className="relative isolate grid gap-8 overflow-hidden rounded-hero bg-brand-gradient-deep p-6 text-white shadow-glow sm:p-10 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:gap-12 lg:p-14"
    >
      <span aria-hidden="true" className="absolute -top-24 -left-20 -z-10 size-96 rounded-full bg-white/10 blur-3xl" />
      <span aria-hidden="true" className="absolute -right-24 -bottom-28 -z-10 size-96 rounded-full bg-violet-accent/45 blur-3xl" />
      <div className="flex flex-col gap-5">
        <p className="inline-flex w-fit items-center gap-2 rounded-full border border-white/30 bg-white/15 px-3 py-1 text-xs font-semibold tracking-wide backdrop-blur-md">
          <Sparkles aria-hidden="true" className="size-3.5" />
          No skin profile yet
        </p>
        <h2 id="skin-intro-title" tabIndex={-1} className="font-display text-4xl leading-tight font-semibold outline-none sm:text-5xl">
          Tell us about your skin.
        </h2>
        <p className="max-w-xl text-base text-white/80">Three quick steps. You can change your answers at any time.</p>
        <Button variant="light" size="lg" onClick={onStart} className="self-start">
          Build my skin profile
          <ArrowRight aria-hidden="true" />
        </Button>
      </div>
      <ol className="flex flex-col gap-3">
        {INTRO_STEPS.map(({ icon: Icon, title, text }, index) => (
          <li key={title} className="flex items-start gap-4 rounded-card border border-white/20 bg-white/10 p-4 backdrop-blur-md">
            <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-white/20">
              <Icon className="size-5" />
            </span>
            <span className="flex flex-col gap-0.5">
              <span className="text-xs font-bold tracking-[0.14em] text-white/75 uppercase">Step {index + 1}</span>
              <span className="font-bold">{title}</span>
              <span className="text-[0.8125rem] text-white/75">{text}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function SkinProfileSkeleton({ label = "Loading your skin profile" }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-6">
      <Skeleton className="h-52 rounded-hero" />
      <div className="grid gap-6 lg:grid-cols-3">
        <Skeleton className="h-44 rounded-panel" />
        <Skeleton className="h-44 rounded-panel" />
        <Skeleton className="h-44 rounded-panel" />
      </div>
    </div>
  );
}

export function SkinProfilePageSkeleton() {
  return (
    <div className="container-page flex flex-col gap-6 pt-6 pb-32 sm:gap-8 sm:pt-10">
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <SkinProfileSkeleton />
    </div>
  );
}
