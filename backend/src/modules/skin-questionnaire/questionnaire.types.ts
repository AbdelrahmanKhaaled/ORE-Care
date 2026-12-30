import type { QuestionKey, ScreenKey } from './questionnaire.catalogue.js';

export type QuestionType = 'SINGLE_SELECT' | 'MULTI_SELECT' | 'ALLERGIES' | 'NUMBER' | 'TIME' | 'TIMEZONE' | 'OWNED_PRODUCTS';
export type QuestionTaxonomy = 'SKIN_TYPES' | 'SKIN_CONCERNS' | 'BEAUTY_GOALS';

export interface QuestionSpec {
  /** The screen it always belongs to. */
  screen: string;
  type: QuestionType;
  required: boolean;
  /** Safety-relevant: always active, always shown, with every option. */
  protected: boolean;
  /** Options that come from a managed list, in addition to the fixed codes. */
  taxonomy?: QuestionTaxonomy;
  options: readonly string[];
  /** Codes that cannot be combined with any other choice. */
  exclusive?: readonly string[];
  /** Questions whose answer may decide whether this one is shown. */
  conditionOn?: readonly string[];
  maxSelections?: number;
  min?: number;
  max?: number;
}

export interface VisibleWhen {
  question: QuestionKey;
  in: string[];
}

export interface OptionConfig {
  code: string;
  isActive: boolean;
  labelEn: string;
  labelAr: string;
}

interface Texts {
  titleEn: string;
  titleAr: string;
  descriptionEn: string | null;
  descriptionAr: string | null;
}

export interface QuestionConfig extends Texts {
  key: QuestionKey;
  isActive: boolean;
  visibleWhen: VisibleWhen | null;
  /** The fixed options only; taxonomy options are managed in their own lists. */
  options: OptionConfig[];
}

export interface ScreenConfig extends Texts {
  key: ScreenKey;
  questions: QuestionConfig[];
}

/** What an admin edits and publishes. Array order is display order. */
export interface QuestionnaireConfig {
  screens: ScreenConfig[];
}

// -----------------------------------------------------------------------------
// Resolved definition (what clients render)
// -----------------------------------------------------------------------------

export interface DefinitionOption {
  /** A stable option code, or the id of a managed option. This is the value to submit. */
  value: string;
  code: string;
  labelEn: string;
  labelAr: string;
  descriptionEn: string | null;
  descriptionAr: string | null;
  /** Choosing it clears every other choice. */
  exclusive: boolean;
  /** Not offered to customers under 18. */
  adultsOnly: boolean;
}

export interface DefinitionQuestion extends Texts {
  key: QuestionKey;
  type: QuestionType;
  required: boolean;
  visibleWhen: VisibleWhen | null;
  options: DefinitionOption[];
  maxSelections: number | null;
  min: number | null;
  max: number | null;
  /** Set for the budget. */
  currency: string | null;
}

export interface QuestionnaireDefinition {
  version: number;
  publishedAt: Date | null;
  notice: { version: string; textEn: string; textAr: string };
  screens: Array<Texts & { key: ScreenKey; questions: DefinitionQuestion[] }>;
}
