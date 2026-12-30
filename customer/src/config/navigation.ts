import {
  Droplets,
  Gem,
  Leaf,
  type LucideIcon,
  ShieldCheck,
  Sparkles,
  Sun,
} from "lucide-react";

import type { Features } from "@/types/recommendations";

export interface NavLink {
  label: string;
  href: string;
  description?: string;
  /** False until the destination ships in a later phase; rendered as "Soon" and not linked. */
  ready: boolean;
  /** Shown only once this feature has been released to customers. */
  feature?: keyof Features;
}

export interface MegaColumn {
  title: string;
  links: NavLink[];
}

export interface ConcernLink extends NavLink {
  icon: LucideIcon;
}

/** The category column is filled from the live catalog (`CategoryNavLinks`), so only its title lives here. */
export const CATEGORY_COLUMN_TITLE = "Shop by category";

/** Discovery and concern entry points taken from the app's Home, Categories and skin quiz screens. */
export const SHOP_COLUMNS: MegaColumn[] = [
  {
    title: "Discover",
    links: [
      { label: "All brands", href: "/brands", ready: true },
      { label: "Beauty deals", href: "/deals", ready: false },
      { label: "New arrivals", href: "/search?sort=newest", ready: true },
      { label: "Best sellers", href: "/search?sort=popularity", ready: true },
    ],
  },
];

export const CONCERN_LINKS: ConcernLink[] = [
  { label: "Acne & blemishes", href: "/concerns/acne", icon: ShieldCheck, ready: false },
  { label: "Dryness", href: "/concerns/dryness", icon: Droplets, ready: false },
  { label: "Dark spots", href: "/concerns/dark-spots", icon: Sun, ready: false },
  { label: "Sensitive skin", href: "/concerns/sensitive", icon: Leaf, ready: false },
  { label: "Aging signs", href: "/concerns/aging", icon: Gem, ready: false },
  { label: "Glow & radiance", href: "/concerns/glow", icon: Sparkles, ready: false },
];

/** Guests are sent to sign in first and come back to the analysis. */
export const SKIN_ANALYSIS_HREF = "/account/skin-analysis";
/** The skin quiz builds the skin profile the analysis reads. */
export const SKIN_QUIZ_HREF = "/account/skin-profile";
export const SKIN_ROUTINE_HREF = "/account/routine";

export const SKIN_LINKS: NavLink[] = [
  { label: "Skin Analysis", href: SKIN_ANALYSIS_HREF, description: "A summary of your answers", ready: true },
  { label: "Skin Profile", href: SKIN_QUIZ_HREF, description: "Tell us about your skin", ready: true },
  { label: "My Skin Routine", href: SKIN_ROUTINE_HREF, description: "Morning and evening steps", ready: true, feature: "skinRoutine" },
  { label: "How It Works", href: "/#how-it-works", description: "Three simple steps", ready: true },
];

export const DEALS_LINK: NavLink = { label: "Deals", href: "/#offers", ready: true };

export const PRIMARY_LINKS: NavLink[] = [
  { label: "Brands", href: "/brands", ready: true },
  DEALS_LINK,
  { label: "About", href: "/#about", ready: true },
];

/** The Shop column is filled from the live catalog (`CategoryNavLinks`) and followed by these links. */
export const FOOTER_SHOP_LINKS: NavLink[] = [
  { label: "Brands", href: "/brands", ready: true },
  { label: "Deals", href: "/#offers", ready: true },
];

export const FOOTER_COLUMNS: MegaColumn[] = [
  {
    title: "Your Skin",
    links: [
      { label: "Skin Analysis", href: SKIN_ANALYSIS_HREF, ready: true },
      { label: "Skin Profile", href: SKIN_QUIZ_HREF, ready: true },
      { label: "My Skin Routine", href: SKIN_ROUTINE_HREF, ready: true, feature: "skinRoutine" },
      { label: "How It Works", href: "/#how-it-works", ready: true },
      { label: "Loyalty Points", href: "/account/points", ready: true },
    ],
  },
  {
    title: "Support",
    links: [
      { label: "Help Center", href: "/#help", ready: true },
      { label: "Track Order", href: "/orders", ready: true },
      { label: "My Account", href: "/account", ready: true },
      { label: "Wishlist", href: "/wishlist", ready: true },
      { label: "Contact Us", href: "/#help", ready: true },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "About Us", href: "/#about", ready: true },
      { label: "Our Brands", href: "/brands", ready: true },
    ],
  },
];
