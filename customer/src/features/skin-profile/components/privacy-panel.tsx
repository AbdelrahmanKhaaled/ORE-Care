"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { Panel } from "@/features/skin-profile/components/skin-profile-summary";
import { useDeleteSkinData, useSetPersonalization, useSkinPrivacy } from "@/features/skin-profile/hooks/use-skin-profile";
import { useSkinLanguage } from "@/features/skin-profile/language";
import type { Questionnaire } from "@/types/skin-profile";

/** Withdrawing or giving permission for suggestions, and deleting everything about the customer's skin. */
export function SkinPrivacyPanel({ notice, onDeleted }: { notice: Questionnaire["notice"] | undefined; onDeleted: () => void }) {
  const { t, text, locale } = useSkinLanguage();
  const privacy = useSkinPrivacy();
  const choose = useSetPersonalization();
  const remove = useDeleteSkinData();
  const [confirming, setConfirming] = useState(false);
  const given = privacy.data?.personalization;
  // Agreed before the notice changed: that permission covers less than the notice now says.
  const status = given?.status === "GRANTED" && given.noticeVersion !== privacy.data?.currentNoticeVersion ? "OUTDATED" : given?.status;

  // Not a `mutate` callback: this panel leaves the screen while the deleted profile is loaded again.
  const deleteEverything = async () => {
    try {
      await remove.mutateAsync();
    } catch {
      return; // Shown in the dialog.
    }
    setConfirming(false);
    onDeleted();
  };

  return (
    <Panel id="skin-privacy-title" title={t.privacy.title}>
      {notice ? (
        <details className="rounded-card border border-line px-4 py-3 text-sm">
          <summary className="cursor-pointer font-semibold text-ink">{t.privacy.readNotice}</summary>
          <p className="mt-2 whitespace-pre-line text-ink-soft">{text(notice, "text")}</p>
        </details>
      ) : null}

      {privacy.isError && !privacy.data ? (
        <Alert tone="danger" title={t.privacy.loadFailed}>
          <button type="button" className="font-semibold underline" onClick={() => void privacy.refetch()}>
            {t.retry}
          </button>
        </Alert>
      ) : !privacy.data || !status ? (
        <Skeleton className="h-16 rounded-card" />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <p className="font-semibold text-ink">{t.privacy.suggestions}</p>
            <p role="status" className="text-sm text-muted">
              {t.privacy.status[status === "GRANTED" && privacy.data.activity === "AGE_RESTRICTED" ? "ANSWERS_ONLY" : status]}
            </p>
          </div>
          <div className="flex gap-2">
            {(status === "NOT_SET" || status === "OUTDATED" ? [true, false] : [status !== "GRANTED"]).map((granted) => (
              <Button
                key={String(granted)}
                variant="secondary"
                disabled={choose.isPending}
                onClick={() => choose.mutate({ granted, noticeVersion: privacy.data.currentNoticeVersion }, { onError: () => void privacy.refetch() })}
              >
                {!granted ? t.privacy.turnOff : status === "OUTDATED" ? t.privacy.agree : t.privacy.turnOn}
              </Button>
            ))}
          </div>
        </div>
      )}
      {choose.isError ? <Alert tone="danger">{t.privacy.failed}</Alert> : null}

      <div className="flex flex-col items-start gap-3 border-t border-line pt-4">
        <p className="font-semibold text-ink">{t.privacy.deleteTitle}</p>
        <p className="text-sm text-muted">{t.privacy.deleteText}</p>
        <Button variant="danger" onClick={() => setConfirming(true)}>
          <Trash2 aria-hidden="true" />
          {t.privacy.deleteButton}
        </Button>
      </div>

      <Modal open={confirming} onClose={() => !remove.isPending && setConfirming(false)} role="alertdialog" labelledBy="skin-delete-title" describedBy="skin-delete-text">
        <div lang={locale} dir={locale === "ar" ? "rtl" : "ltr"} className="flex flex-col gap-5">
          <h2 id="skin-delete-title" className="text-xl font-bold text-ink">
            {t.privacy.confirmTitle}
          </h2>
          <p id="skin-delete-text" className="text-sm text-muted">
            {t.privacy.confirmText}
          </p>
          {remove.isError ? <Alert tone="danger">{t.privacy.deleteFailed}</Alert> : null}
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="secondary" disabled={remove.isPending} onClick={() => setConfirming(false)}>
              {t.cancel}
            </Button>
            <Button
              variant="danger"
              loading={remove.isPending}
              onClick={() => void deleteEverything()}
            >
              {t.privacy.confirm}
            </Button>
          </div>
        </div>
      </Modal>
    </Panel>
  );
}
