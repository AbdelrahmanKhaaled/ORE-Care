// Imported by next.config.ts, so it must stay free of path aliases and app dependencies.

export const API_URL_VARIABLE = "NEXT_PUBLIC_API_URL";

/** Only used outside production so `next dev` and tests work without a `.env.local`. */
export const DEVELOPMENT_API_URL = "http://localhost:4000/api/v1";

export type ApiUrlResult = { ok: true; value: string } | { ok: false; error: string };

/**
 * Validates the backend base URL. It is inlined into the browser bundle, so it must be an
 * absolute http(s) URL without credentials; the value itself is never echoed in errors.
 */
export function parseApiUrl(raw: string | undefined, { required }: { required: boolean }): ApiUrlResult {
  const value = raw?.trim() ?? "";
  if (!value) {
    if (!required) return { ok: true, value: DEVELOPMENT_API_URL };
    return {
      ok: false,
      error: `${API_URL_VARIABLE} is missing or empty. Set it to the ORÈ CARE backend API base URL (including the version prefix, e.g. /api/v1) before building the customer site.`,
    };
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, error: `${API_URL_VARIABLE} must be an absolute http:// or https:// URL.` };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, error: `${API_URL_VARIABLE} must use http:// or https://.` };
  }
  if (url.username || url.password) {
    return { ok: false, error: `${API_URL_VARIABLE} must not contain credentials; it is public in the browser bundle.` };
  }
  return { ok: true, value: value.replace(/\/+$/, "") };
}
