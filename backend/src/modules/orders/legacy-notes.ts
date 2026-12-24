/**
 * Before `order_status_history.internal_note` existed, system-driven transitions stored their operational text in `note`.
 * Exactly these texts (written by the previous code) are never customer-facing: they are hidden by pattern at read time and
 * no stored row is modified. Every other legacy note (typed by an administrator in the status dialog, which was labelled as
 * shown in the order timeline) stays visible. Unknown texts are deliberately NOT guessed at: see the legacy-notes report of
 * `npm run erp:approval-audit` for a human review of what is visible.
 */
const LEGACY_SYSTEM_NOTE = /^(Confirmed by INBUCO|Customer confirmed receipt|Delivered \(Logestechs:.*\)|Cancelled by INBUCO.*)$/;

export function isLegacySystemNote(note: string | null | undefined): boolean {
  return typeof note === 'string' && LEGACY_SYSTEM_NOTE.test(note.trim());
}
