"use client";

import { useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Modal } from "@/components/ui/modal";
import { SectionRail } from "@/features/recommendations/components/section-rail";
import { SectionList } from "@/features/recommendations/components/sections";
import { RECOMMENDATIONS_COPY } from "@/features/recommendations/copy";
import { useClearHistory, useHomeSections, useSection } from "@/features/recommendations/hooks/use-recommendations";
import { Panel } from "@/features/skin-profile/components/skin-profile-summary";
import { SkinHeader, SkinSkeleton } from "@/features/skin-profile/components/skin-profile-view";
import { useQuestionnaire, useSetPersonalization, useSkinPrivacy } from "@/features/skin-profile/hooks/use-skin-profile";
import { SkinArea, useSkinLanguage } from "@/features/skin-profile/language";
import { SKIN_PROFILE_PATH } from "@/features/skin-profile/lib/skin-profile";

function useCopy() {
  const language = useSkinLanguage();
  return { ...language, c: RECOMMENDATIONS_COPY[language.locale] };
}

/** `/account/recommendations`: every section for this customer, with the permission it needs and the ways to correct it. */
export function RecommendationsView() {
  const { c, t } = useCopy();
  const query = useHomeSections();
  const routine = useSection("ROUTINE_PRODUCTS");
  const [cleared, setCleared] = useState(false);
  const data = query.data;
  // What is popular is on the home page; here it only helps a customer who has nothing of their own yet.
  const own = data?.sections.filter((section) => section.section !== "POPULAR") ?? [];
  const inRoutine = routine.data?.sections ?? [];
  // Without personal results the API answers with something general, named for what it is.
  const ageRestricted = data?.activity === "AGE_RESTRICTED";
  const hasPersonal = inRoutine.length > 0 || own.some((section) => section.section !== "FOR_YOU" || section.personalized);

  return (
    <SkinArea>
      <SkinHeader title={c.title} subtitle={c.subtitle} />
      {cleared ? <Alert tone="success">{c.cleared}</Alert> : null}
      {query.isError && !data ? (
        <ErrorState title={c.loadFailed} description={t.retry} onRetry={() => void query.refetch()} retrying={query.isFetching} />
      ) : !data ? (
        <SkinSkeleton label={c.loading} />
      ) : data.personalization === "NOT_AVAILABLE" ? (
        <Alert title={c.notAvailable}>
          <p>{c.notAvailableText}</p>
          <ButtonLink href="/search" size="sm" className="mt-3">{c.browse}</ButtonLink>
        </Alert>
      ) : (
        <>
          <Permission personal={data.personalization === "ON"} ageRestricted={ageRestricted} />
          {data.personalization === "ON" && !hasPersonal ? (
            <Alert title={c.empty}>
              <p>{ageRestricted ? c.restrictedText : c.emptyText}</p>
              <div className="mt-3 flex flex-wrap gap-3">
                <ButtonLink href={SKIN_PROFILE_PATH} size="sm">{c.openProfile}</ButtonLink>
                <ButtonLink href="/search" size="sm" variant="secondary">{c.browse}</ButtonLink>
              </div>
            </Alert>
          ) : null}
          <div className="flex flex-col gap-12 empty:hidden">
            <SectionList data={{ ...data, sections: own.length > 0 ? own : data.sections }} />
            {inRoutine.map((section) => <SectionRail key={section.contextId} data={section} countable canHide={false} />)}
          </div>
          <Controls personal={data.personalization === "ON"} ageRestricted={ageRestricted} onCleared={() => setCleared(true)} />
        </>
      )}
    </SkinArea>
  );
}

/** Before the session is known. */
export function RecommendationsPageSkeleton() {
  const { c } = useCopy();
  return (
    <SkinArea>
      <SkinHeader title={c.title} subtitle={c.subtitle} />
      <SkinSkeleton label={c.loading} />
    </SkinArea>
  );
}

/** Asks for permission, also when it was given before the notice covered what the customer does in the store. */
function Permission({ personal, ageRestricted }: { personal: boolean; ageRestricted: boolean }) {
  const { c, text } = useCopy();
  const privacy = useSkinPrivacy();
  const questionnaire = useQuestionnaire();
  const choose = useSetPersonalization();
  if (!privacy.data) return null;
  const { personalization, currentNoticeVersion } = privacy.data;
  if (personalization.status === "GRANTED" && personalization.noticeVersion === currentNoticeVersion) return null;
  const notice = questionnaire.data?.notice;
  return (
    <Panel id="recommendations-permission" title={personal ? c.renewTitle : c.offTitle}>
      <p className="text-sm text-ink-soft">{personal ? c.renewText : c.offText}</p>
      {ageRestricted ? <p className="text-sm text-muted">{c.ageRestricted}</p> : null}
      {notice ? (
        <details className="rounded-card border border-line px-4 py-3 text-sm">
          <summary className="cursor-pointer font-semibold text-ink">{c.readNotice}</summary>
          <p className="mt-2 whitespace-pre-line text-ink-soft">{text(notice, "text")}</p>
        </details>
      ) : null}
      {/* Nobody can agree to a notice they had no way to read. */}
      <Button className="w-fit" loading={choose.isPending} disabled={!notice} onClick={() => choose.mutate({ granted: true, noticeVersion: currentNoticeVersion }, { onError: () => void privacy.refetch() })}>{c.turnOn}</Button>
      {choose.isError ? <Alert tone="danger">{c.failed}</Alert> : null}
    </Panel>
  );
}

function Controls({ personal, ageRestricted, onCleared }: { personal: boolean; ageRestricted: boolean; onCleared: () => void }) {
  const { c, t, locale } = useCopy();
  const clear = useClearHistory();
  const [confirming, setConfirming] = useState(false);
  const run = async () => {
    try {
      await clear.mutateAsync();
    } catch {
      return; // Shown in the dialog.
    }
    setConfirming(false);
    onCleared();
  };
  return (
    <Panel id="recommendations-controls" title={c.controls}>
      {personal ? <p className="text-sm text-ink-soft">{ageRestricted ? c.ageRestricted : c.on}</p> : null}
      <p className="text-sm text-muted">{c.clearText}</p>
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" onClick={() => setConfirming(true)}>{c.clear}</Button>
        <ButtonLink href={SKIN_PROFILE_PATH} variant="ghost">{c.privacy}</ButtonLink>
      </div>
      <Modal open={confirming} onClose={() => !clear.isPending && setConfirming(false)} role="alertdialog" labelledBy="clear-history-title" describedBy="clear-history-text">
        <div lang={locale} dir={locale === "ar" ? "rtl" : "ltr"} className="flex flex-col gap-5">
          <h2 id="clear-history-title" className="text-xl font-bold text-ink">{c.confirmTitle}</h2>
          <p id="clear-history-text" className="text-sm text-muted">{c.confirmText}</p>
          {clear.isError ? <Alert tone="danger">{c.failed}</Alert> : null}
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="secondary" disabled={clear.isPending} onClick={() => setConfirming(false)}>{t.cancel}</Button>
            <Button variant="danger" loading={clear.isPending} onClick={() => void run()}>{c.confirm}</Button>
          </div>
        </div>
      </Modal>
    </Panel>
  );
}
