/**
 * Client-side mirror of the backend `normalizePhone` (backend/src/modules/auth/auth.validation.ts)
 * so the form can reject a bad number before a request. The backend stays the source of truth.
 */
export const EGYPT_DIAL_CODE = "+20";

export type PhoneCountryCode = "EG" | "SA" | "AE" | "KW" | "QA" | "BH" | "OM";

export interface PhoneCountry {
  code: PhoneCountryCode;
  name: string;
  dialCode: string;
  /** National mobile number without the trunk 0. */
  mobile: RegExp;
  placeholder: string;
}

/** Sign-in and sign-up accept Egyptian and GCC mobiles, matching the backend. */
export const PHONE_COUNTRIES: readonly PhoneCountry[] = [
  { code: "EG", name: "Egypt", dialCode: "+20", mobile: /^1[0125]\d{8}$/, placeholder: "010 1234 5678" },
  { code: "SA", name: "Saudi Arabia", dialCode: "+966", mobile: /^5\d{8}$/, placeholder: "50 123 4567" },
  { code: "AE", name: "United Arab Emirates", dialCode: "+971", mobile: /^5\d{8}$/, placeholder: "50 123 4567" },
  { code: "KW", name: "Kuwait", dialCode: "+965", mobile: /^[569]\d{7}$/, placeholder: "5001 2345" },
  { code: "QA", name: "Qatar", dialCode: "+974", mobile: /^[3567]\d{7}$/, placeholder: "3312 3456" },
  { code: "BH", name: "Bahrain", dialCode: "+973", mobile: /^[36]\d{7}$/, placeholder: "3612 3456" },
  { code: "OM", name: "Oman", dialCode: "+968", mobile: /^[79]\d{7}$/, placeholder: "9123 4567" },
];

export const DEFAULT_PHONE_COUNTRY: PhoneCountryCode = "EG";

export function phoneCountry(code: PhoneCountryCode): PhoneCountry {
  return PHONE_COUNTRIES.find((country) => country.code === code) ?? PHONE_COUNTRIES[0]!;
}

function cleanPhone(raw: string): string {
  return raw.trim().replace(/[\s\-().]/g, "");
}

function splitE164(phoneE164: string): { country: PhoneCountry; national: string } | null {
  const country = PHONE_COUNTRIES.find((candidate) => phoneE164.startsWith(candidate.dialCode));
  return country ? { country, national: phoneE164.slice(country.dialCode.length) } : null;
}

/**
 * Normalizes a number typed next to the chosen country to E.164. A number typed with its own
 * `+`/`00` prefix wins over the picker, so pasting `+966…` while Egypt is selected still works.
 */
export function normalizeMobilePhone(raw: string, countryCode: PhoneCountryCode): string | null {
  const cleaned = cleanPhone(raw);
  if (!cleaned) return null;

  if (/^(\+|00)/.test(cleaned)) {
    const digits = cleaned.replace(/^(\+|00)/, "");
    if (!/^\d+$/.test(digits)) return null;
    for (const country of PHONE_COUNTRIES) {
      const code = country.dialCode.slice(1);
      if (!digits.startsWith(code)) continue;
      const national = digits.slice(code.length).replace(/^0/, "");
      if (country.mobile.test(national)) return `${country.dialCode}${national}`;
    }
    return null;
  }

  if (!/^\d+$/.test(cleaned)) return null;
  const country = phoneCountry(countryCode);
  const code = country.dialCode.slice(1);
  let national = cleaned.replace(/^0/, "");
  if (!country.mobile.test(national) && cleaned.startsWith(code)) {
    national = cleaned.slice(code.length).replace(/^0/, "");
  }
  return country.mobile.test(national) ? `${country.dialCode}${national}` : null;
}

export function normalizeEgyptianPhone(raw: string): string | null {
  const cleaned = cleanPhone(raw);

  if (/^01[0125]\d{8}$/.test(cleaned)) return `${EGYPT_DIAL_CODE}${cleaned.slice(1)}`;
  if (/^1[0125]\d{8}$/.test(cleaned)) return `${EGYPT_DIAL_CODE}${cleaned}`;
  if (/^201[0125]\d{8}$/.test(cleaned)) return `+${cleaned}`;
  if (/^\+201[0125]\d{8}$/.test(cleaned)) return cleaned;

  return null;
}

/** `+201012345678` -> `+20 101 234 5678`, `+966501234567` -> `+966 50 123 4567` for display. */
export function formatPhoneForDisplay(phoneE164: string): string {
  const egypt = /^\+20(\d{3})(\d{3})(\d{4})$/.exec(phoneE164);
  if (egypt) return `+20 ${egypt[1]} ${egypt[2]} ${egypt[3]}`;
  const parts = splitE164(phoneE164);
  if (!parts) return phoneE164;
  const { country, national } = parts;
  const grouped =
    national.length === 9
      ? national.replace(/^(\d{2})(\d{3})(\d{4})$/, "$1 $2 $3")
      : national.replace(/^(\d{4})(\d{4})$/, "$1 $2");
  return `${country.dialCode} ${grouped}`;
}

/** Hides the middle digits on the verification screen: `+20 10• ••• 5678`, `+966 50• ••• 567`. */
export function maskPhone(phoneE164: string): string {
  const egypt = /^\+20(\d{2})\d(\d{3})(\d{4})$/.exec(phoneE164);
  if (egypt) return `+20 ${egypt[1]}• ••• ${egypt[3]}`;
  const parts = splitE164(phoneE164);
  if (!parts || parts.national.length < 7) return phoneE164;
  const { country, national } = parts;
  return `${country.dialCode} ${national.slice(0, 2)}• ••• ${national.slice(-3)}`;
}
