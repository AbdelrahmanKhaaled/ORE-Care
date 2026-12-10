export const LEGAL_SLUGS = ['privacy', 'terms', 'cookies', 'refund', 'cancellation', 'payment', 'shipping'] as const;
export type LegalSlug = (typeof LEGAL_SLUGS)[number];

export const LEGAL_LANGUAGES = ['ar', 'en'] as const;
export type LegalLanguage = (typeof LEGAL_LANGUAGES)[number];

export const LEGAL_STATUS = 'DRAFT_PENDING_LEGAL_REVIEW' as const;

export interface LegalBlock { type: 'paragraph' | 'list-item'; text: string }
export interface LegalSection { number: string; heading: string | null; blocks: LegalBlock[] }

/** A policy exactly as extracted from the source document (see scripts/extract-legal-policies.ts). */
export interface LegalPolicyContent {
  slug: LegalSlug;
  title: string;
  derivedFrom?: string;
  sections: LegalSection[];
  content: string;
  placeholders: string[];
}

export interface LegalBundle {
  source: {
    file: string;
    sha256: string;
    documentVersion: string;
    status: typeof LEGAL_STATUS;
    lastUpdated: string | null;
    lastUpdatedSource: string | null;
  };
  preamble: string[];
  policies: Record<LegalSlug, LegalPolicyContent>;
}

export interface LegalPolicyResponse {
  slug: LegalSlug;
  title: string;
  /** Language of `content`. */
  language: LegalLanguage;
  requestedLanguage: LegalLanguage;
  translationAvailable: boolean;
  fallback: boolean;
  note: string | null;
  version: string;
  /** Modification date of the source document file; NOT the legal "[التاريخ]" placeholder, which is still unresolved. */
  lastUpdated: string | null;
  status: typeof LEGAL_STATUS;
  legalReviewRequired: true;
  derivedFrom: string | null;
  content: string;
  sections: LegalSection[];
  unresolvedPlaceholders: string[];
  source: { document: string; sha256: string };
}

export interface LegalIndexResponse {
  version: string;
  status: typeof LEGAL_STATUS;
  legalReviewRequired: true;
  availableLanguages: LegalLanguage[];
  policies: Array<{ slug: LegalSlug; title: string; language: LegalLanguage }>;
}
