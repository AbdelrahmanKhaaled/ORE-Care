import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { LEGAL_LANGUAGES, type LegalBundle, type LegalLanguage } from './legal.types.js';

const CONTENT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'content');

/** The language the source document is written in; every other language needs a reviewed translation file. */
export const SOURCE_LANGUAGE: LegalLanguage = 'ar';

/** Loads `content/policies.<language>.json` for every language whose file exists (only Arabic today). */
export function loadLegalBundles(dir: string = CONTENT_DIR): Partial<Record<LegalLanguage, LegalBundle>> {
  const bundles: Partial<Record<LegalLanguage, LegalBundle>> = {};
  for (const language of LEGAL_LANGUAGES) {
    const file = path.join(dir, `policies.${language}.json`);
    if (existsSync(file)) bundles[language] = JSON.parse(readFileSync(file, 'utf8')) as LegalBundle;
  }
  return bundles;
}
