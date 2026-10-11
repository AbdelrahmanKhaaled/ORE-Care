import { DEFAULT_CUSTOMER_NAME } from "@/lib/constants";

/** Up to two initials for the avatar; a placeholder name falls back to a neutral mark. */
export function initialsOf(fullName: string | null | undefined): string {
  const name = fullName?.trim();
  if (!name || name === DEFAULT_CUSTOMER_NAME) return "O";
  const parts = name.split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return `${first}${last}`.toUpperCase();
}

/** First name for greetings, or null while the account still has the default name. */
export function firstNameOf(fullName: string | null | undefined): string | null {
  const name = fullName?.trim();
  if (!name || name === DEFAULT_CUSTOMER_NAME) return null;
  return name.split(/\s+/)[0] ?? null;
}

const priceFormatter = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });

/** Prices are Saudi riyals, the store currency, shown as "1,250 SAR" like the admin dashboard. */
export function formatPrice(amount: number): string {
  return `${priceFormatter.format(amount)} SAR`;
}

/** Whole-percent saving, or null when there is no real discount. */
export function discountPercent(price: number, compareAtPrice: number | null | undefined): number | null {
  if (!compareAtPrice || compareAtPrice <= price || price < 0) return null;
  const percent = Math.round(((compareAtPrice - price) / compareAtPrice) * 100);
  return percent > 0 ? percent : null;
}

export function formatCount(count: number, singular: string, plural = `${singular}s`): string {
  return `${count.toLocaleString("en")} ${count === 1 ? singular : plural}`;
}

export function formatMemberSince(isoDate: string | null | undefined): string | null {
  if (!isoDate) return null;
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(date);
}
