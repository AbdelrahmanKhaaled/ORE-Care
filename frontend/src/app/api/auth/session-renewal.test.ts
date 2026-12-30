// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { REFRESH_COOKIE } from "@/lib/constants";
import { SHARE_RENEWAL_MS } from "@/lib/session-rotation";

const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const claims = Buffer.from(JSON.stringify({ userId: "admin-1", email: "admin@example.com", role: "ADMIN" })).toString("base64url");
const accessToken = `header.${claims}.signature`;

const cookieJar = new Map<string, string>();

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name) } : undefined),
  }),
}));

const { GET: sessionGet } = await import("@/app/api/auth/session/route");
const { POST: logoutPost } = await import("@/app/api/auth/logout/route");

const SITE = "http://localhost:3001";

/** The API's rule: a token works once, and using it a second time ends every session of the account. */
function fakeApi(first: string) {
  const live = new Set([first]);
  let issued = 0;
  let hold: Promise<void> | undefined;
  const calls = { refresh: 0 };
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    const { refreshToken } = JSON.parse(String(init.body ?? "{}")) as { refreshToken?: string };
    if (url.endsWith("/auth/logout")) {
      live.delete(refreshToken ?? "");
      return jsonResponse({ success: true, data: { loggedOut: true } });
    }
    if (!url.endsWith("/auth/refresh")) return jsonResponse({ success: true, data: { fullName: "Admin" } });
    calls.refresh += 1;
    if (!live.delete(refreshToken ?? "")) {
      live.clear();
      return jsonResponse({ success: false, message: "Compromised refresh token detected." }, 401);
    }
    issued += 1;
    const next = `${first}-${issued}`;
    live.add(next);
    await hold;
    return jsonResponse({ success: true, data: { accessToken, refreshToken: next } });
  });
  return {
    live,
    calls,
    /** Holds the answer back after the token was exchanged. */
    pause() {
      let release = () => undefined as void;
      hold = new Promise((resolve) => (release = resolve));
      return () => {
        hold = undefined;
        release();
      };
    },
  };
}

const renew = (cookie: string, browser = "Browser A") => {
  cookieJar.set(REFRESH_COOKIE, cookie);
  return sessionGet(new Request(`${SITE}/api/auth/session`, { headers: { "Sec-Fetch-Site": "same-origin", "User-Agent": browser } }));
};
const signOut = (cookie: string, browser = "Browser A") => {
  cookieJar.set(REFRESH_COOKIE, cookie);
  return logoutPost(new Request(`${SITE}/api/auth/logout`, { method: "POST", headers: { Origin: SITE, "User-Agent": browser } }));
};
const cookieFrom = (response: Response) => new RegExp(`${REFRESH_COOKIE}=([^;]*)`).exec(response.headers.get("set-cookie") ?? "")?.[1];

let nextToken = 0;
let token: string;

beforeEach(() => {
  vi.useFakeTimers();
  token = `token-${(nextToken += 1)}`;
});

afterEach(() => {
  vi.runAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("renewing the session while the page changes", () => {
  it("gives the next page the renewal that is still running", async () => {
    const api = fakeApi(token);
    const release = api.pause();
    const leftPage = renew(token);
    const nextPage = renew(token);
    release();

    const responses = await Promise.all([leftPage, nextPage]);

    expect(responses.map((r) => r.status)).toEqual([200, 200]);
    expect(responses.map(cookieFrom)).toEqual([`${token}-1`, `${token}-1`]);
    expect(api.calls.refresh).toBe(1);
    expect([...api.live]).toEqual([`${token}-1`]);
  });

  it("gives the next page a renewal whose answer was lost with the page", async () => {
    const api = fakeApi(token);
    await renew(token); // The browser never stored this cookie.

    const nextPage = await renew(token);

    expect(nextPage.status).toBe(200);
    expect(cookieFrom(nextPage)).toBe(`${token}-1`);
    expect(api.calls.refresh).toBe(1);
  });

  it("hands out the newest token when the session was renewed twice", async () => {
    const api = fakeApi(token);
    await renew(token);
    await renew(`${token}-1`);

    expect(cookieFrom(await renew(token))).toBe(`${token}-2`);
    expect([...api.live]).toEqual([`${token}-2`]);
  });

  it("still ends every session when a used token returns later", async () => {
    const api = fakeApi(token);
    await renew(token);
    vi.advanceTimersByTime(SHARE_RENEWAL_MS);

    const replay = await renew(token);

    expect(replay.status).toBe(401);
    expect(cookieFrom(replay)).toBe("");
    expect(api.live.size).toBe(0);
  });

  it("still ends every session when another browser uses the token", async () => {
    const api = fakeApi(token);
    await renew(token);

    expect((await renew(token, "Browser B")).status).toBe(401);
    expect(api.live.size).toBe(0);
  });

  it("gives many tabs that open together one renewal", async () => {
    const api = fakeApi(token);
    const answers = await Promise.all(Array.from({ length: 12 }, () => renew(token)));
    expect(answers.map((answer) => answer.status)).toEqual(Array(12).fill(200));
    expect(new Set(answers.map(cookieFrom)).size).toBe(1);
    expect(api.calls.refresh).toBe(1);
    expect(api.live.size).toBe(1);
  });

  it("does not remember a failed renewal", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    const failed = await renew(token);
    expect(failed.status).toBe(503);
    expect(cookieFrom(failed)).toBeUndefined();

    fakeApi(token);
    expect((await renew(token)).status).toBe(200);
  });

  it("rejects an expired or revoked token every time", async () => {
    const api = fakeApi("another-token");
    expect((await renew(token)).status).toBe(401);
    expect((await renew(token)).status).toBe(401);
    expect(api.calls.refresh).toBe(2);
  });
});

/** Renewals are shared in the memory of one server process. This is what happens when requests reach different ones. */
describe("several server processes", () => {
  /** The session route as another process has it: its own modules and its own memory. */
  async function otherProcess() {
    const shared = globalThis as { __oreCareAdminRenewals?: unknown };
    const own = shared.__oreCareAdminRenewals;
    delete shared.__oreCareAdminRenewals;
    vi.resetModules();
    const { GET } = await import("@/app/api/auth/session/route");
    shared.__oreCareAdminRenewals = own;
    return (cookie: string) => {
      cookieJar.set(REFRESH_COOKIE, cookie);
      return GET(new Request(`${SITE}/api/auth/session`, { headers: { "Sec-Fetch-Site": "same-origin", "User-Agent": "Browser A" } }));
    };
  }

  it("work one after another with the newest cookie", async () => {
    const api = fakeApi(token);
    const renewElsewhere = await otherProcess();
    const first = await renew(token);
    const second = await renewElsewhere(cookieFrom(first)!);
    const third = await renew(cookieFrom(second)!);
    expect([first.status, second.status, third.status]).toEqual([200, 200, 200]);
    expect(api.live).toEqual(new Set([cookieFrom(third)]));
  });

  it("ask for a new sign-in when both get the same cookie at once, and never leave a used token valid", async () => {
    const api = fakeApi(token);
    const renewElsewhere = await otherProcess();
    const release = api.pause();
    const first = renew(token);
    await vi.waitFor(() => expect(api.calls.refresh).toBe(1));
    const second = await renewElsewhere(token);
    release();
    await first;
    expect(second.status).toBe(401);
    expect(api.calls.refresh).toBe(2);
    expect(api.live.size).toBe(0);
  });
});

describe("signing out around a renewal", () => {
  it("wins over a renewal that is still running", async () => {
    const api = fakeApi(token);
    const release = api.pause();
    const renewal = renew(token);
    await vi.waitFor(() => expect(api.calls.refresh).toBe(1));
    const loggedOut = signOut(token);
    release();

    expect((await loggedOut).status).toBe(200);
    const late = await renewal;
    expect(late.status).toBe(401);
    expect(cookieFrom(late)).toBe("");
    expect(api.live.size).toBe(0);
  });

  it("cannot be undone with the cookie from before the renewal", async () => {
    const api = fakeApi(token);
    await renew(token);
    await signOut(`${token}-1`);

    expect((await renew(token)).status).toBe(401);
    expect(api.live.size).toBe(0);
  });
});
