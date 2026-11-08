import type { BannerInput } from "@/services/api/banners.api";
import type { BannerItem, BannerStatus } from "@/types/admin";
import type { BannerFormValues } from "../types/banner.types";

export function emptyBannerForm(): BannerFormValues {
  return {
    subheading: "",
    heading: "",
    description: "",
    imageUrl: "",
    highlights: [],
    ctaLabel: "",
    ctaUrl: "",
    secondaryCtaLabel: "",
    secondaryCtaUrl: "",
    startsAt: "",
    endsAt: "",
    isActive: true,
  };
}

const pad = (value: number) => String(value).padStart(2, "0");

/** ISO timestamp to the browser's local `datetime-local` value. */
function toLocalDateTime(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function bannerToFormValues(banner: BannerItem): BannerFormValues {
  return {
    subheading: banner.subheading ?? "",
    heading: banner.heading ?? "",
    description: banner.description ?? "",
    imageUrl: banner.imageUrl ?? "",
    highlights: banner.highlights.map((item) => ({ title: item.title, text: item.text ?? "", icon: item.icon ?? "" })),
    ctaLabel: banner.ctaLabel ?? "",
    ctaUrl: banner.ctaUrl ?? "",
    secondaryCtaLabel: banner.secondaryCtaLabel ?? "",
    secondaryCtaUrl: banner.secondaryCtaUrl ?? "",
    startsAt: toLocalDateTime(banner.startsAt),
    endsAt: toLocalDateTime(banner.endsAt),
    isActive: banner.isActive,
  };
}

const orNull = (value: string) => value.trim() || null;

/** Empty fields are sent as `null` so an edit can clear them. */
export function toBannerPayload(values: BannerFormValues): BannerInput {
  return {
    subheading: orNull(values.subheading),
    heading: values.heading.replace(/\r\n/g, "\n").trim() || null,
    description: orNull(values.description),
    imageUrl: orNull(values.imageUrl),
    highlights: values.highlights.map((item) => ({
      title: item.title.trim(),
      text: orNull(item.text),
      icon: item.icon || null,
    })),
    ctaLabel: orNull(values.ctaLabel),
    ctaUrl: orNull(values.ctaUrl),
    secondaryCtaLabel: orNull(values.secondaryCtaLabel),
    secondaryCtaUrl: orNull(values.secondaryCtaUrl),
    startsAt: values.startsAt ? new Date(values.startsAt).toISOString() : null,
    endsAt: values.endsAt ? new Date(values.endsAt).toISOString() : null,
    isActive: values.isActive,
  };
}

/** A short name for lists, toasts and dialogs. */
export function bannerTitle(banner: Pick<BannerItem, "heading" | "subheading">): string {
  const heading = banner.heading?.replace(/\s*\n\s*/g, " ").trim();
  return heading || banner.subheading?.trim() || "Untitled banner";
}

export const BANNER_STATUS_META: Record<BannerStatus, { label: string; variant: "active" | "confirmed" | "archived" | "draft" }> = {
  LIVE: { label: "Live", variant: "active" },
  SCHEDULED: { label: "Scheduled", variant: "confirmed" },
  EXPIRED: { label: "Expired", variant: "archived" },
  INACTIVE: { label: "Hidden", variant: "draft" },
};
