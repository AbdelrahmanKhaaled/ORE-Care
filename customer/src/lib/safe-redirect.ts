import { DEFAULT_AUTHENTICATED_PATH, GUEST_ONLY_PATHS, matchesPath } from "@/lib/constants";

const PARSE_BASE = "http://customer.invalid";
const MAX_DECODE_PASSES = 3;
const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F-\u009F]/;

/**
 * Browsers strip tabs/newlines and treat `\` as `/`, so `/\t/evil.com` or `/\evil.com`
 * would leave the site; every percent-decoded form is checked too, in case a later
 * hop decodes the value again.
 */
function isUnsafeForm(value: string): boolean {
  return CONTROL_CHARACTERS.test(value) || value.includes("\\") || !value.startsWith("/") || value.startsWith("//");
}

const ENCODED_UNSAFE = /%(?:[01][0-9a-f]|7f|5c)|^\/%(?:2f|5c)/i;

function hasUnsafeEncoding(value: string): boolean {
  let current = value;
  for (let pass = 0; pass < MAX_DECODE_PASSES; pass += 1) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(current);
    } catch {
      return ENCODED_UNSAFE.test(current);
    }
    if (decoded === current) return false;
    if (isUnsafeForm(decoded)) return true;
    current = decoded;
  }
  return ENCODED_UNSAFE.test(current);
}

/**
 * Only same-origin relative paths are accepted, so `?next=` cannot redirect off-site,
 * and sign-in pages are skipped so a completed login never lands back on a form.
 */
export function safeNextPath(next: string | null | undefined, fallback = DEFAULT_AUTHENTICATED_PATH): string {
  if (!next || isUnsafeForm(next) || hasUnsafeEncoding(next)) return fallback;

  let url: URL;
  try {
    url = new URL(next, PARSE_BASE);
  } catch {
    return fallback;
  }
  if (url.origin !== PARSE_BASE) return fallback;
  if (matchesPath(url.pathname, GUEST_ONLY_PATHS)) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Builds `/login?next=...`, preserving where the visitor was heading. */
export function loginPathFor(pathname: string, search = ""): string {
  if (!pathname || pathname === "/") return "/login";
  return `/login?next=${encodeURIComponent(`${pathname}${search}`)}`;
}
