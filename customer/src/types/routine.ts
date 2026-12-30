import type { Cart } from "@/types/cart";

/** Skin routines: `docs/api/skin-routine.md`. */

/** A code with the text to show for it. */
export interface Explained {
  code: string;
  textEn: string;
  textAr: string;
}
export type RoutinePeriod = "MORNING" | "NIGHT";
export type UsageFrequency = "DAILY" | "EVERY_OTHER_DAY" | "WEEKLY_LIMIT" | "AS_NEEDED";

export interface RoutineProduct {
  id: string;
  slug: string;
  name: string;
  nameAr: string | null;
  nameEn: string | null;
  brand: string | null;
  imageUrl: string | null;
  price: number;
  compareAtPrice: number | null;
  currency: string;
  availability: "IN_STOCK" | "OUT_OF_STOCK" | "NOT_SOLD";
}

export interface RoutineStep {
  id: string;
  order: number;
  code: string;
  nameEn: string | null;
  nameAr: string | null;
  isRequired: boolean;
  status: "SELECTED" | "UNAVAILABLE";
  /** Why no product was chosen. */
  unavailable: Explained | null;
  product: RoutineProduct | null;
  isOwned: boolean;
  reasons: Explained[];
  /** Why the product must not be used until it was checked again. */
  review: Explained[];
  usage: {
    status: "CURRENT" | "HISTORICAL" | "WITHDRAWN";
    frequency: UsageFrequency | null;
    maxUsesPerWeek: number | null;
    instructionsEn: string | null;
    instructionsAr: string | null;
    notesEn: string | null;
    notesAr: string | null;
    warningsEn: string | null;
    warningsAr: string | null;
    cautions: Array<{ code: string; textEn: string; textAr: string | null }>;
  } | null;
  /** 0 is Sunday. */
  scheduledDays: number[] | null;
  canChooseDays: boolean;
}

export interface Routine {
  id: string;
  /** Sent back as `expectedVersion`. */
  version: number;
  isActive: boolean;
  status: "COMPLETE" | "PARTIAL";
  state: { status: "CURRENT" | "OUTDATED" | "NEEDS_REVIEW" | "ARCHIVED"; reasons: Explained[] };
  createdAt: string;
  notices: Explained[];
  cost: { currency: string | null; estimated: number | null; current: number | null; budget: number | null; limitedByBudget: boolean };
  schedule: { morningTime: string | null; eveningTime: string | null; timezone: string | null; remindersEnabled: boolean };
  periods: Array<{
    period: RoutinePeriod;
    titleEn: string;
    titleAr: string;
    descriptionEn: string | null;
    descriptionAr: string | null;
    steps: RoutineStep[];
  }>;
}

export interface CurrentRoutine {
  routine: Routine | null;
  readiness: { canGenerate: boolean; reasons: Explained[] };
}
export interface GeneratedRoutine {
  outcome: "COMPLETE" | "PARTIAL" | "BLOCKED" | "NO_ELIGIBLE_PRODUCTS";
  reasons: Explained[];
  routine: Routine | null;
}
export interface RoutineListItem {
  id: string;
  isActive: boolean;
  status: "COMPLETE" | "PARTIAL";
  createdAt: string;
  stepCount: number;
}
export type SwapScope = "STEP" | "SAME_PRODUCT";
export interface RoutineAlternative {
  product: RoutineProduct;
  isOwned: boolean;
  isSimilar: boolean;
  reasons: Explained[];
  frequency: UsageFrequency | null;
  appliesTo: Array<{ applyTo: SwapScope; routineCost: number }>;
}
export interface ScheduleInput {
  expectedVersion: number;
  morningTime: string | null;
  eveningTime: string | null;
  timezone: string | null;
  remindersEnabled: boolean;
  steps: Array<{ stepId: string; days: number[] }>;
}
export type CartOutcome = "ADDED" | "ALREADY_OWNED" | "ALREADY_IN_CART" | "OUT_OF_STOCK" | "UNAVAILABLE";
/** Without `stepIds` every step of `scope`. `includeOwned` buys a product again and needs `stepIds`. */
export interface RoutineCartChoice {
  stepIds?: string[];
  scope?: "ALL" | "REQUIRED";
  includeOwned?: boolean;
}
export interface RoutineCartResult {
  items: Array<{ productId: string; outcome: CartOutcome }>;
  cart: Cart;
}
