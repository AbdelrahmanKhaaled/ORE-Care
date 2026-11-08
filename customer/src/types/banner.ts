export type BannerHighlightIcon =
  | "sparkles"
  | "scan-face"
  | "leaf"
  | "heart"
  | "truck"
  | "shield-check"
  | "star"
  | "gift"
  | "droplets"
  | "sun"
  | "gem"
  | "badge-percent"
  | "flask"
  | "clock";

export interface BannerHighlight {
  title: string;
  text: string | null;
  icon: BannerHighlightIcon | null;
}

/** `GET /banners`: a home slider slide. Every field may be empty; a slide shows what it has. */
export interface HomeBanner {
  id: string;
  subheading: string | null;
  /** A line break splits the heading; the last line is highlighted. */
  heading: string | null;
  description: string | null;
  imageUrl: string | null;
  highlights: BannerHighlight[];
  ctaLabel: string | null;
  ctaUrl: string | null;
  secondaryCtaLabel: string | null;
  secondaryCtaUrl: string | null;
}
