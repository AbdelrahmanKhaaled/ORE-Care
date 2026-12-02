/**
 * INBUCO sends Arabic and English names/descriptions. The storefront is English (`APP_LOCALE`), so the
 * English text is the display text and the Arabic text is shown as secondary, right-to-left text.
 */

interface Named {
  name: string;
  nameAr?: string | null;
  nameEn?: string | null;
}

interface Described {
  description?: string | null;
  descriptionAr?: string | null;
  descriptionEn?: string | null;
}

const clean = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

/** The English name when INBUCO sent one, otherwise the backend display name. */
export function displayName(item: Named): string {
  return clean(item.nameEn) ?? item.name;
}

/** The Arabic name, or null when there is none or it repeats the display name. */
export function arabicName(item: Named): string | null {
  const arabic = clean(item.nameAr);
  return arabic && arabic !== displayName(item) ? arabic : null;
}

export function displayDescription(item: Described): string | null {
  return clean(item.descriptionEn) ?? clean(item.description);
}

export function arabicDescription(item: Described): string | null {
  const arabic = clean(item.descriptionAr);
  return arabic && arabic !== displayDescription(item) ? arabic : null;
}
