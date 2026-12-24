/**
 * Normalizes a customer-facing note: line breaks are kept (at most one blank line), runs of spaces/tabs collapse, the ends
 * are trimmed. Returns null for blank input so "no note" never produces empty text anywhere.
 */
export function normalizeCustomerNote(note: string | null | undefined, max = 255): string | null {
  const text = note
    ?.replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text ? text.slice(0, max) : null;
}
