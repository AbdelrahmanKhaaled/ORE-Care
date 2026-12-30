import { sendEvents } from "@/services/recommendations.service";
import type { RecommendationEvent } from "@/types/recommendations";

const DELAY_MS = 800;
const MAX_EVENTS = 20;
const waiting: RecommendationEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  while (waiting.length > 0) {
    // Counting is never worth an error message, and a lost count is not sent again.
    void sendEvents(waiting.splice(0, MAX_EVENTS)).catch(() => undefined);
  }
}

/** Sections shown and opened, a few at a time. Each context belongs to one visitor, so nothing is counted for someone else. */
export function countUse(event: Extract<RecommendationEvent, { contextId: string }>) {
  waiting.push(event);
  timer ??= setTimeout(flush, DELAY_MS);
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
}

/** Set when a search result is opened, so its product page knows how the customer got there. */
let openedFromSearch: string | null = null;
export const markOpenedFromSearch = (slug: string) => {
  openedFromSearch = slug;
};
export function takeSource(slug: string): "SEARCH" | "OTHER" {
  const source = openedFromSearch === slug ? "SEARCH" : "OTHER";
  openedFromSearch = null;
  return source;
}

export const recordView = (productId: string, source: "SEARCH" | "OTHER") => void sendEvents([{ type: "PRODUCT_VIEW", productId, source }]).catch(() => undefined);
