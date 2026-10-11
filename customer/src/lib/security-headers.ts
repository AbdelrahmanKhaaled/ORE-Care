// Imported by next.config.ts, so it must stay free of path aliases and app dependencies.

/** Every catalog, brand and category image in the seed data is served from here. */
export const CATALOG_IMAGE_ORIGINS = ["https://images.unsplash.com"] as const;

export const HSTS_VALUE = "max-age=31536000; includeSubDomains";

export interface SecurityHeaderOptions {
  production: boolean;
  /** Origin of `NEXT_PUBLIC_API_URL`, the only cross-origin endpoint the browser calls. */
  apiOrigin: string;
  /** Extra image hosts from `CATALOG_IMAGE_ORIGINS` for catalogs hosted elsewhere. */
  extraImageOrigins?: readonly string[];
}

/**
 * - `script-src 'unsafe-inline'`: statically rendered App Router pages inline the React streaming
 *   helpers and the RSC payload (`self.__next_f.push`), whose content differs per page, so neither
 *   hashes nor nonces (which would force per-request rendering) can cover them.
 * - `style-src 'unsafe-inline'`: React `style` props and the toast library's injected `<style>`.
 * - `'unsafe-eval'` only in development, where React uses `eval` for its debugging call stacks.
 */
export function contentSecurityPolicy({ production, apiOrigin, extraImageOrigins = [] }: SecurityHeaderOptions): string {
  const imageOrigins = [...new Set([...CATALOG_IMAGE_ORIGINS, ...extraImageOrigins])];
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", ...(production ? [] : ["'unsafe-eval'"])],
    "style-src": ["'self'", "'unsafe-inline'"],
    // The API origin serves images uploaded from the dashboard (`/uploads/...`).
    "img-src": [...new Set(["'self'", "data:", apiOrigin, ...imageOrigins])],
    "font-src": ["'self'"],
    "connect-src": [...new Set(["'self'", apiOrigin, ...socketOrigin(apiOrigin)])],
    "frame-ancestors": ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

/** Realtime notifications upgrade to a WebSocket on the API origin (`ws:` / `wss:`). */
function socketOrigin(apiOrigin: string): string[] {
  if (apiOrigin.startsWith("https://")) return [`wss://${apiOrigin.slice("https://".length)}`];
  if (apiOrigin.startsWith("http://")) return [`ws://${apiOrigin.slice("http://".length)}`];
  return [];
}

export function securityHeaders(options: SecurityHeaderOptions): { key: string; value: string }[] {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(options) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ...(options.production ? [{ key: "Strict-Transport-Security", value: HSTS_VALUE }] : []),
  ];
}

export type ImageOriginsResult = { ok: true; value: string[] } | { ok: false; error: string };

/** Parses the optional comma-separated `CATALOG_IMAGE_ORIGINS`; each entry must be a bare https origin. */
export function parseImageOrigins(raw: string | undefined): ImageOriginsResult {
  const entries = (raw ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  const origins: string[] = [];
  for (const entry of entries) {
    let url: URL;
    try {
      url = new URL(entry);
    } catch {
      return { ok: false, error: "CATALOG_IMAGE_ORIGINS must be a comma-separated list of https:// origins." };
    }
    if (entry.includes("*") || url.protocol !== "https:" || url.origin !== entry.replace(/\/$/, "")) {
      return { ok: false, error: "CATALOG_IMAGE_ORIGINS entries must be bare https:// origins without paths or wildcards." };
    }
    origins.push(url.origin);
  }
  return { ok: true, value: origins };
}
