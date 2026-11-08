import { z } from "zod";
import { optionalImageUrlSchema } from "@/lib/image-url";
import type { BannerHighlightIcon } from "@/types/admin";
import { BANNER_ICON_OPTIONS } from "../lib/banner-icons";

export const MAX_BANNER_HIGHLIGHTS = 6;

/** A site path such as `/brands` or `/#offers`, or a full http(s) URL (backend `LINK_PATTERN`). */
const LINK_PATTERN = /^(\/(?!\/)\S*|https?:\/\/\S+)$/i;
const ICON_VALUES = BANNER_ICON_OPTIONS.map((option) => option.value) as [BannerHighlightIcon, ...BannerHighlightIcon[]];

const text = (label: string, max: number) => z.string().trim().max(max, `${label} cannot exceed ${max} characters`);

const link = (label: string) =>
  text(label, 500).refine((value) => value === "" || LINK_PATTERN.test(value), "Start with / for a page on the site, or use a full https:// link");

const isDateTime = (value: string) => value === "" || !Number.isNaN(new Date(value).getTime());

/** Mirrors the backend rules so most mistakes are caught before saving. */
export const bannerFormSchema = z
  .object({
    subheading: text("Subheading", 120),
    heading: text("Heading", 200),
    description: text("Description", 600),
    imageUrl: optionalImageUrlSchema,
    highlights: z
      .array(
        z.object({
          title: text("Title", 60).min(1, "Give this highlight a title"),
          text: text("Text", 120),
          icon: z.union([z.enum(ICON_VALUES), z.literal("")]),
        }),
      )
      .max(MAX_BANNER_HIGHLIGHTS, `No more than ${MAX_BANNER_HIGHLIGHTS} highlights`),
    ctaLabel: text("Button label", 60),
    ctaUrl: link("Button link"),
    secondaryCtaLabel: text("Button label", 60),
    secondaryCtaUrl: link("Button link"),
    startsAt: z.string().refine(isDateTime, "Enter a valid start date"),
    endsAt: z.string().refine(isDateTime, "Enter a valid end date"),
    isActive: z.boolean(),
  })
  .superRefine((values, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });

    if (!values.heading && !values.subheading && !values.description && !values.imageUrl) {
      issue("heading", "Add at least a heading, subheading, description or image");
    }
    const pairs = [
      ["ctaLabel", "ctaUrl"],
      ["secondaryCtaLabel", "secondaryCtaUrl"],
    ] as const;
    for (const [labelField, urlField] of pairs) {
      if (values[labelField] && !values[urlField]) issue(urlField, "Add a link for this button");
      if (values[urlField] && !values[labelField]) issue(labelField, "Add a label for this button");
    }
    if (values.startsAt && values.endsAt && isDateTime(values.startsAt) && isDateTime(values.endsAt)) {
      if (new Date(values.endsAt).getTime() <= new Date(values.startsAt).getTime()) {
        issue("endsAt", "End date must be after the start date");
      }
    }
  });
