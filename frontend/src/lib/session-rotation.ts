import { createHash } from "node:crypto";

import { backendPost } from "@/lib/server-api";
import type { AuthTokens } from "@/types/auth";

/**
 * A refresh token works once: the API answers a second use by ending every session of the account. A page that is left
 * while its session is being renewed makes the browser send the same cookie twice, because the next page starts before
 * the new cookie has arrived. Both requests come from the same browser, so they get the result of one renewal.
 *
 * The API and its replay rule are unchanged. The result is kept in memory only, for the same token and browser, for as
 * long as a page change takes; after that a used token is rejected as before.
 */
export const SHARE_RENEWAL_MS = 10_000;

interface Renewal {
  tokens: Promise<AuthTokens>;
  /** The token this one was replaced with, once known. */
  replacement?: string;
  /** The renewal that produced the token renewed here. */
  previous?: Renewal;
  ended: boolean;
}

/** On `globalThis` because Next.js may load this module once per route. */
const store = globalThis as typeof globalThis & { __oreCareAdminRenewals?: Map<string, Renewal> };
const renewals = (store.__oreCareAdminRenewals ??= new Map<string, Renewal>());

const renewalThatProduced = (refreshToken: string) => [...renewals.values()].find((r) => r.replacement === refreshToken);

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const keyOf = (refreshToken: string, browser: string) => `${hash(refreshToken)}:${hash(browser)}`;

export class SessionEndedError extends Error {}

/** Renews the session, or returns the renewal of the same cookie that is running or has just finished. */
export async function renewSession(refreshToken: string, browser: string): Promise<AuthTokens> {
  const key = keyOf(refreshToken, browser);
  let renewal = renewals.get(key);
  if (!renewal) {
    const started: Renewal = {
      tokens: backendPost<AuthTokens>("/auth/refresh", { refreshToken }),
      previous: renewalThatProduced(refreshToken),
      ended: false,
    };
    renewal = started;
    renewals.set(key, started);
    started.tokens.then(
      (tokens) => {
        started.replacement = tokens.refreshToken;
        setTimeout(() => renewals.delete(key), SHARE_RENEWAL_MS).unref();
      },
      // A failure is never kept, so the next request asks the API again.
      () => renewals.delete(key),
    );
  }

  const tokens = await renewal.tokens;
  if (renewal.ended) throw new SessionEndedError();
  // Renewed again in the meantime: hand out the newest token, never one that is already used.
  return renewals.has(keyOf(tokens.refreshToken, browser)) ? renewSession(tokens.refreshToken, browser) : tokens;
}

/** True when the user signed out while the renewal was on its way. */
export function sessionEnded(refreshToken: string, browser: string): boolean {
  return renewals.get(keyOf(refreshToken, browser))?.ended === true;
}

/** Signs out: revokes the token, and whatever a renewal of it has produced or is about to produce. */
export async function endSessionOf(refreshToken: string, browser: string): Promise<void> {
  // Renewals that led to this token must not hand it out again.
  let earlier = renewalThatProduced(refreshToken);
  while (earlier) {
    earlier.ended = true;
    earlier = earlier.previous;
  }

  let current: string | undefined = refreshToken;
  while (current) {
    const renewal: Renewal | undefined = renewals.get(keyOf(current, browser));
    if (renewal) renewal.ended = true;
    const next: AuthTokens | undefined = await renewal?.tokens.catch(() => undefined);
    // A token that was already replaced is no longer valid, so only the newest one has to be revoked.
    if (!next) await backendPost<unknown>("/auth/logout", { refreshToken: current }).catch(() => undefined);
    current = next?.refreshToken;
  }
}
