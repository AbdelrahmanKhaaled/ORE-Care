/** English first. Flip these when the Arabic locale is introduced. */
export const APP_LOCALE = "en" as const;
export const APP_DIRECTION = "ltr" as const;

export const BRAND_NAME = "ORÈ CARE";

/**
 * Distinct from the admin's `ore_refresh`: cookies are not port-scoped, so on localhost
 * the admin (3000) and the customer site (3001) would otherwise overwrite each other.
 */
export const REFRESH_COOKIE = "ore_customer_refresh";

export const REFRESH_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

/** Mirrors the backend default account name for phone sign-ups (auth.service `verifyOtp`). */
export const DEFAULT_CUSTOMER_NAME = "Valued Customer";

/** Path prefixes that require a signed-in customer. */
export const PROTECTED_PATHS = ["/account", "/cart", "/checkout", "/orders", "/wishlist"] as const;

/** Sign-in pages a signed-in customer is sent away from. */
export const GUEST_ONLY_PATHS = ["/login", "/signup", "/verify", "/forgot-password", "/reset-password"] as const;

export const DEFAULT_AUTHENTICATED_PATH = "/account";

export function matchesPath(pathname: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}
