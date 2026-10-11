export function formatCount(value: number): string {
  return value.toLocaleString();
}

/** Compact axis ticks: 12500 → "12.5K". */
export function formatCompact(value: number): string {
  return new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

/** Share of `part` in `whole` for display only; 0 when there is nothing to compare against. */
export function formatShare(part: number, whole: number): string {
  if (whole <= 0) return "0%";
  return `${Math.round((part / whole) * 100)}%`;
}

/** Bar width (2–100%) relative to the largest value in a list. */
export function barWidth(value: number, max: number): string {
  if (max <= 0) return "0%";
  return `${Math.max(2, Math.round((value / max) * 100))}%`;
}
