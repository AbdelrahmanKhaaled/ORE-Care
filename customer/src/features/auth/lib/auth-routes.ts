import { safeNextPath } from "@/lib/safe-redirect";

/** The validated `?next=` of the current page, or undefined when absent or unsafe. */
export function readNextParam(): string | undefined {
  if (typeof window === "undefined") return undefined;
  const raw = new URLSearchParams(window.location.search).get("next");
  const safe = safeNextPath(raw, "");
  return safe || undefined;
}

export function verifyPathFor(next?: string): string {
  return withNext("/verify", next);
}

export function resetPathFor(next?: string): string {
  return withNext("/reset-password", next);
}

export function withNext(path: string, next?: string): string {
  return next ? `${path}?next=${encodeURIComponent(next)}` : path;
}
