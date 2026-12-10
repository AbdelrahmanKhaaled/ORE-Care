import { AppError } from '../../common/errors/AppError.js';
import { SOURCE_LANGUAGE } from './legal.content.js';
import {
  LEGAL_LANGUAGES,
  LEGAL_SLUGS,
  LEGAL_STATUS,
  type LegalBundle,
  type LegalIndexResponse,
  type LegalLanguage,
  type LegalPolicyResponse,
  type LegalSlug,
} from './legal.types.js';

const FALLBACK_NOTE =
  'No reviewed translation of this policy exists in the source document; the original Arabic text is returned. Nothing was translated or generated.';

export class LegalService {
  constructor(private readonly bundles: Partial<Record<LegalLanguage, LegalBundle>>) {}

  availableLanguages(): LegalLanguage[] {
    return LEGAL_LANGUAGES.filter((language) => this.bundles[language]);
  }

  list(language: LegalLanguage): LegalIndexResponse {
    const { served, bundle } = this.resolve(language);
    return {
      version: bundle.source.documentVersion,
      status: LEGAL_STATUS,
      legalReviewRequired: true,
      availableLanguages: this.availableLanguages(),
      policies: LEGAL_SLUGS.map((slug) => ({ slug, title: bundle.policies[slug].title, language: served })),
    };
  }

  get(slug: string, requested: LegalLanguage): LegalPolicyResponse {
    if (!(LEGAL_SLUGS as readonly string[]).includes(slug)) throw AppError.notFound('Legal policy not found');
    const { served, bundle } = this.resolve(requested);
    const policy = bundle.policies[slug as LegalSlug];
    const fallback = served !== requested;
    return {
      slug: policy.slug,
      title: policy.title,
      language: served,
      requestedLanguage: requested,
      translationAvailable: !fallback,
      fallback,
      note: fallback ? FALLBACK_NOTE : null,
      version: bundle.source.documentVersion,
      lastUpdated: bundle.source.lastUpdated,
      status: LEGAL_STATUS,
      legalReviewRequired: true,
      derivedFrom: policy.derivedFrom ?? null,
      content: policy.content,
      sections: policy.sections,
      unresolvedPlaceholders: policy.placeholders,
      source: { document: bundle.source.file, sha256: bundle.source.sha256 },
    };
  }

  private resolve(requested: LegalLanguage): { served: LegalLanguage; bundle: LegalBundle } {
    const exact = this.bundles[requested];
    if (exact) return { served: requested, bundle: exact };
    const source = this.bundles[SOURCE_LANGUAGE];
    if (!source) throw AppError.serviceUnavailable('Legal policy content is not available');
    return { served: SOURCE_LANGUAGE, bundle: source };
  }
}
