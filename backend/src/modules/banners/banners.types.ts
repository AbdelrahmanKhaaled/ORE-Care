import type { BannerPlacement } from '../../generated/prisma/enums.js';

/** Icon keys the storefront knows how to draw next to a highlight. */
export const BANNER_HIGHLIGHT_ICONS = [
  'sparkles',
  'scan-face',
  'leaf',
  'heart',
  'truck',
  'shield-check',
  'star',
  'gift',
  'droplets',
  'sun',
  'gem',
  'badge-percent',
  'flask',
  'clock',
] as const;

export type BannerHighlightIcon = (typeof BANNER_HIGHLIGHT_ICONS)[number];

export interface BannerHighlight {
  title: string;
  text: string | null;
  icon: BannerHighlightIcon | null;
}

/** LIVE: shown now. SCHEDULED: active but its start is in the future. EXPIRED: its end has passed. */
export type BannerStatus = 'LIVE' | 'SCHEDULED' | 'EXPIRED' | 'INACTIVE';

export interface PublicBannerResponse {
  id: string;
  subheading: string | null;
  heading: string | null;
  description: string | null;
  imageUrl: string | null;
  highlights: BannerHighlight[];
  ctaLabel: string | null;
  ctaUrl: string | null;
  secondaryCtaLabel: string | null;
  secondaryCtaUrl: string | null;
}

export interface AdminBannerResponse extends PublicBannerResponse {
  placement: BannerPlacement;
  sortOrder: number;
  startsAt: Date | null;
  endsAt: Date | null;
  isActive: boolean;
  status: BannerStatus;
  createdAt: Date;
  updatedAt: Date;
}
