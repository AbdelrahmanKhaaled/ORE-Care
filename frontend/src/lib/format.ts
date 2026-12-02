/** Money is shown as "1,250 SAR" everywhere in the admin, with at most two decimals. */
export function formatMoney(amount: number | null | undefined, currency = "SAR"): string {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) return "—";
  return `${Number(amount).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currency}`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function formatTime(value: string | null | undefined): string {
  if (!value) return "";
  return new Date(value).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

/** "OUT_FOR_DELIVERY" → "Out for delivery" for status badges and chart labels. */
export function humanizeEnum(value: string | null | undefined): string {
  if (!value) return "—";
  const words = value.toLowerCase().split("_");
  return words.map((word, index) => (index === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word)).join(" ");
}

/** "Nov 29, 2026 · 14:05" for ERP timestamps and other moments where the time matters. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  return `${formatDate(value)} · ${formatTime(value)}`;
}
