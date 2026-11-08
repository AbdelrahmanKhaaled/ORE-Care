import { z } from 'zod';

import { BannerPlacement } from '../../generated/prisma/enums.js';
import { BANNER_HIGHLIGHT_ICONS } from './banners.types.js';

export const MAX_BANNER_HIGHLIGHTS = 6;
export const MAX_REORDER_IDS = 100;

const uuid = (label: string) =>
  z
    .string({ message: `${label} is required` })
    .trim()
    .pipe(z.uuid({ message: `${label} must be a valid UUID` }));

/** Empty strings clear the field, so every text is optional and nullable. */
const optionalText = (label: string, max: number) =>
  z
    .string({ message: `${label} must be a string` })
    .trim()
    .max(max, `${label} cannot exceed ${max} characters`)
    .nullable()
    .optional()
    .transform((value) => (value === '' ? null : value));

/** A site path such as `/brands` or `/#offers`, or an absolute http(s) URL. */
const LINK_PATTERN = /^(\/(?!\/)\S*|https?:\/\/\S+)$/i;

const optionalLink = (label: string) =>
  optionalText(label, 500).refine(
    (value) => value === null || value === undefined || LINK_PATTERN.test(value),
    `${label} must start with / or be a full http(s) URL`,
  );

const imageUrl = z
  .string({ message: 'Image URL must be a string' })
  .trim()
  .max(500, 'Image URL cannot exceed 500 characters')
  .refine((value) => value === '' || /^https?:\/\/\S+$/i.test(value), 'Image URL must be a valid http(s) URL')
  .nullable()
  .optional()
  .transform((value) => (value === '' ? null : value));

const highlightSchema = z.object({
  title: z
    .string({ message: 'Highlight title is required' })
    .trim()
    .min(1, 'Highlight title cannot be empty')
    .max(60, 'Highlight title cannot exceed 60 characters'),
  text: optionalText('Highlight text', 120),
  icon: z.enum(BANNER_HIGHLIGHT_ICONS, { message: 'Unknown highlight icon' }).nullable().optional(),
});

const date = (label: string) => z.coerce.date({ message: `${label} must be a valid date` });

const bannerFields = {
  subheading: optionalText('Subheading', 120),
  heading: optionalText('Heading', 200),
  description: optionalText('Description', 600),
  imageUrl,
  highlights: z
    .array(highlightSchema, { message: 'Highlights must be a list' })
    .max(MAX_BANNER_HIGHLIGHTS, `No more than ${MAX_BANNER_HIGHLIGHTS} highlights are allowed`)
    .nullable()
    .optional(),
  ctaLabel: optionalText('Button label', 60),
  ctaUrl: optionalLink('Button link'),
  secondaryCtaLabel: optionalText('Second button label', 60),
  secondaryCtaUrl: optionalLink('Second button link'),
  placement: z.enum(BannerPlacement, { message: 'Unknown banner placement' }).optional(),
  sortOrder: z.number().int().min(0).max(100_000).optional(),
  startsAt: date('Start date').nullable().optional(),
  endsAt: date('End date').nullable().optional(),
  isActive: z.boolean({ message: 'Active must be true or false' }).optional(),
};

export type BannerHighlightInput = z.infer<typeof highlightSchema>;

/** The fields checked together, on create and on the merged result of an edit. */
export interface BannerRuleValues {
  subheading: string | null;
  heading: string | null;
  description: string | null;
  imageUrl: string | null;
  ctaLabel: string | null;
  ctaUrl: string | null;
  secondaryCtaLabel: string | null;
  secondaryCtaUrl: string | null;
  startsAt: Date | null;
  endsAt: Date | null;
}

export function bannerRuleIssues(values: BannerRuleValues): Array<{ path: string; message: string }> {
  const issues: Array<{ path: string; message: string }> = [];

  if (!values.heading && !values.subheading && !values.description && !values.imageUrl) {
    issues.push({ path: 'heading', message: 'Add at least a heading, subheading, description or image' });
  }

  const pairs = [
    ['ctaLabel', 'ctaUrl', values.ctaLabel, values.ctaUrl],
    ['secondaryCtaLabel', 'secondaryCtaUrl', values.secondaryCtaLabel, values.secondaryCtaUrl],
  ] as const;
  for (const [labelPath, urlPath, label, url] of pairs) {
    if (label && !url) issues.push({ path: urlPath, message: 'Add a link for this button' });
    if (url && !label) issues.push({ path: labelPath, message: 'Add a label for this button' });
  }

  if (values.startsAt && values.endsAt && values.endsAt <= values.startsAt) {
    issues.push({ path: 'endsAt', message: 'End date must be after the start date' });
  }

  return issues;
}

export const createBannerSchema = z.object(bannerFields).superRefine((value, ctx) => {
  const issues = bannerRuleIssues({
    subheading: value.subheading ?? null,
    heading: value.heading ?? null,
    description: value.description ?? null,
    imageUrl: value.imageUrl ?? null,
    ctaLabel: value.ctaLabel ?? null,
    ctaUrl: value.ctaUrl ?? null,
    secondaryCtaLabel: value.secondaryCtaLabel ?? null,
    secondaryCtaUrl: value.secondaryCtaUrl ?? null,
    startsAt: value.startsAt ?? null,
    endsAt: value.endsAt ?? null,
  });
  for (const issue of issues) ctx.addIssue({ code: 'custom', path: [issue.path], message: issue.message });
});

export type CreateBannerBodyInput = z.infer<typeof createBannerSchema>;

export const updateBannerSchema = z
  .object(bannerFields)
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: 'Provide at least one field to update',
  });

export type UpdateBannerBodyInput = z.infer<typeof updateBannerSchema>;

export const reorderBannersSchema = z.object({
  ids: z
    .array(uuid('Banner ID'), { message: 'ids must be a list of banner IDs' })
    .min(1, 'Send at least one banner ID')
    .max(MAX_REORDER_IDS, `No more than ${MAX_REORDER_IDS} banners can be ordered at once`)
    .refine((ids) => new Set(ids).size === ids.length, 'Banner IDs must not repeat'),
});

export type ReorderBannersBodyInput = z.infer<typeof reorderBannersSchema>;

export const bannerIdParamSchema = z.object({ id: uuid('Banner ID') });

export type BannerIdParamInput = z.infer<typeof bannerIdParamSchema>;

export const bannerListQuerySchema = z.object({
  placement: z.enum(BannerPlacement, { message: 'Unknown banner placement' }).default(BannerPlacement.HOME_CAROUSEL),
});

export type BannerListQueryInput = z.infer<typeof bannerListQuerySchema>;
