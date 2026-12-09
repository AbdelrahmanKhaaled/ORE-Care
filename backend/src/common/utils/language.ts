/** Languages the app (and its notifications) are available in. */
export const SUPPORTED_LANGUAGES = ['en', 'ar'] as const;

export type AppLanguage = (typeof SUPPORTED_LANGUAGES)[number];

/** Used whenever a user's language is missing, null or not supported. */
export const DEFAULT_LANGUAGE: AppLanguage = 'en';

export function isSupportedLanguage(value: unknown): value is AppLanguage {
  return typeof value === 'string' && (SUPPORTED_LANGUAGES as readonly string[]).includes(value);
}

/** The stored value when it is a supported language, otherwise English. Never throws. */
export function resolveLanguage(value: unknown): AppLanguage {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : value;
  return isSupportedLanguage(normalized) ? normalized : DEFAULT_LANGUAGE;
}
