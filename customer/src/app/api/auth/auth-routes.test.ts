// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { REFRESH_COOKIE } from "@/lib/constants";
import { customerUser, fakeJwt, jsonResponse } from "@/test/utils";

const cookieJar = new Map<string, string>();

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name) } : undefined),
  }),
}));

const { POST: verifyPost } = await import("@/app/api/auth/verify/route");
const { POST: loginPost } = await import("@/app/api/auth/login/route");
const { POST: resetPost } = await import("@/app/api/auth/reset-password/route");
const { GET: sessionGet } = await import("@/app/api/auth/session/route");
const { POST: logoutPost } = await import("@/app/api/auth/logout/route");

const API = "http://localhost:4000/api/v1";
const customerToken = fakeJwt({ userId: "user-1", phoneE164: "+201000000011", role: "CUSTOMER" });
const adminToken = fakeJwt({ userId: "admin-1", phoneE164: "+201000000001", role: "ADMIN" });

type Route = (url: string, init: RequestInit) => Response | Promise<Response>;

function mockBackend(route: Route) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => route(String(input), init));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function bodyOf(init: RequestInit): Record<string, unknown> {
  return JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>;
}

const SITE = "http://localhost:3001";

/** Same-origin browser POSTs always carry `Origin`. */
function verifyRequest(body: unknown, headers: Record<string, string> = {}) {
  return new Request(`${SITE}/api/auth/verify`, {
    method: "POST",
    headers: { Origin: SITE, "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

/** Same-origin browser GETs omit `Origin` but send `Sec-Fetch-Site`. */
function sessionRequest(headers: Record<string, string> = { "Sec-Fetch-Site": "same-origin" }) {
  return new Request(`${SITE}/api/auth/session`, { method: "GET", headers });
}

function logoutRequest(headers: Record<string, string> = { Origin: SITE }) {
  return new Request(`${SITE}/api/auth/logout`, { method: "POST", headers });
}

function setCookieHeader(response: Response): string {
  return response.headers.get("set-cookie") ?? "";
}

beforeEach(() => {
  cookieJar.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("POST /api/auth/verify (sign-up)", () => {
  it("creates the account, stores the refresh token in an httpOnly cookie and never returns it", async () => {
    const fetchMock = mockBackend((url, init) => {
      expect(url).toBe(`${API}/auth/register/verify`);
      expect(bodyOf(init)).toEqual({ phone: "+201000000011", otpCode: "123456" });
      return jsonResponse(
        {
          success: true,
          data: {
            user: { ...customerUser, fullName: "Mona Ali" },
            tokens: { accessToken: customerToken, refreshToken: "refresh-1" },
            isNewUser: true,
          },
        },
        201,
      );
    });

    const response = await verifyPost(verifyRequest({ phone: "+201000000011", otpCode: "123456", extra: "ignored" }));
    const body = (await response.json()) as { data: { accessToken: string; isNewUser: boolean; user: { fullName: string } } };

    expect(response.status).toBe(201);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(body.data.accessToken).toBe(customerToken);
    expect(body.data.isNewUser).toBe(true);
    expect(body.data.user.fullName).toBe("Mona Ali");
    expect(JSON.stringify(body)).not.toContain("refresh-1");
    const cookie = setCookieHeader(response);
    expect(cookie).toContain(`${REFRESH_COOKIE}=refresh-1`);
    expect(cookie.toLowerCase()).toContain("httponly");
    expect(cookie.toLowerCase()).toContain("samesite=lax");
  });

  it("rejects staff accounts and revokes the issued refresh token", async () => {
    const fetchMock = mockBackend((url) => {
      if (url.endsWith("/auth/register/verify")) {
        return jsonResponse({
          success: true,
          data: {
            user: { ...customerUser, role: "ADMIN" },
            tokens: { accessToken: adminToken, refreshToken: "admin-refresh" },
          },
        });
      }
      return jsonResponse({ success: true, data: { loggedOut: true } });
    });

    const response = await verifyPost(verifyRequest({ phone: "+201000000001", otpCode: "123456" }));

    expect(response.status).toBe(403);
    expect(setCookieHeader(response)).not.toContain("admin-refresh");
    const logoutCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/auth/logout"));
    expect(logoutCall && bodyOf(logoutCall[1] ?? {})).toEqual({ refreshToken: "admin-refresh" });
  });

  it("passes backend validation errors through", async () => {
    mockBackend(() => jsonResponse({ success: false, message: "Invalid verification code." }, 400));
    const response = await verifyPost(verifyRequest({ phone: "+201000000011", otpCode: "000000" }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ success: false, message: "Invalid verification code." });
    expect(setCookieHeader(response)).toBe("");
  });

  it("rejects a malformed body without calling the API", async () => {
    const fetchMock = mockBackend(() => jsonResponse({}));
    const response = await verifyPost(verifyRequest({ phone: 123 }));
    expect(response.status).toBe(422);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 502 when the API is unreachable", async () => {
    mockBackend(() => {
      throw new TypeError("fetch failed");
    });
    const response = await verifyPost(verifyRequest({ phone: "+201000000011", otpCode: "123456" }));
    expect(response.status).toBe(502);
  });
});

describe("POST /api/auth/login", () => {
  function loginRequest(body: unknown, headers: Record<string, string> = {}) {
    return new Request(`${SITE}/api/auth/login`, {
      method: "POST",
      headers: { Origin: SITE, "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  }

  it("signs in with phone and password and keeps the refresh token in the cookie", async () => {
    mockBackend((url, init) => {
      expect(url).toBe(`${API}/auth/login`);
      expect(bodyOf(init)).toEqual({ phone: "+201000000011", password: "Customer@123456" });
      return jsonResponse({
        success: true,
        data: { user: customerUser, tokens: { accessToken: customerToken, refreshToken: "refresh-login" } },
      });
    });

    const response = await loginPost(loginRequest({ phone: "+201000000011", password: "Customer@123456" }));
    const text = await response.text();

    expect(response.status).toBe(200);
    expect(JSON.parse(text).data.accessToken).toBe(customerToken);
    expect(text).not.toContain("refresh-login");
    expect(text).not.toContain("Customer@123456");
    expect(setCookieHeader(response)).toContain(`${REFRESH_COOKIE}=refresh-login`);
  });

  it("passes a wrong-password 401 through without a cookie", async () => {
    mockBackend(() => jsonResponse({ success: false, message: "Incorrect phone number or password." }, 401));
    const response = await loginPost(loginRequest({ phone: "+201000000011", password: "nope" }));

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ message: "Incorrect phone number or password." });
    expect(setCookieHeader(response)).toBe("");
  });

  it("refuses staff accounts and revokes their token", async () => {
    const fetchMock = mockBackend((url) =>
      url.endsWith("/auth/login")
        ? jsonResponse({
            success: true,
            data: { user: { ...customerUser, role: "ADMIN" }, tokens: { accessToken: adminToken, refreshToken: "admin-refresh" } },
          })
        : jsonResponse({ success: true, data: { loggedOut: true } }),
    );

    const response = await loginPost(loginRequest({ phone: "+201000000001", password: "Admin@123456" }));

    expect(response.status).toBe(403);
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/auth/logout"))).toBe(true);
  });

  it("rejects a missing password and cross-site posts without calling the API", async () => {
    const fetchMock = mockBackend(() => jsonResponse({}));
    expect((await loginPost(loginRequest({ phone: "+201000000011" }))).status).toBe(422);
    expect((await loginPost(loginRequest({ phone: "+201000000011", password: "x" }, { Origin: "https://evil.example" }))).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/auth/reset-password", () => {
  function resetRequest(body: unknown) {
    return new Request(`${SITE}/api/auth/reset-password`, {
      method: "POST",
      headers: { Origin: SITE, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  it("sets the new password and signs in", async () => {
    mockBackend((url, init) => {
      expect(url).toBe(`${API}/auth/password/reset`);
      expect(bodyOf(init)).toEqual({ phone: "+201000000011", otpCode: "123456", password: "NewGlow2027" });
      return jsonResponse({
        success: true,
        data: { user: customerUser, tokens: { accessToken: customerToken, refreshToken: "refresh-reset" } },
      });
    });

    const response = await resetPost(resetRequest({ phone: "+201000000011", otpCode: "123456", password: "NewGlow2027" }));

    expect(response.status).toBe(200);
    expect(setCookieHeader(response)).toContain(`${REFRESH_COOKIE}=refresh-reset`);
  });

  it("requires the code and the new password", async () => {
    const fetchMock = mockBackend(() => jsonResponse({}));
    expect((await resetPost(resetRequest({ phone: "+201000000011", otpCode: "123456" }))).status).toBe(422);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("GET /api/auth/session", () => {
  it("returns 204 for guests without calling the API", async () => {
    const fetchMock = mockBackend(() => jsonResponse({}));
    const response = await sessionGet(sessionRequest());
    expect(response.status).toBe(204);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rotates the refresh cookie and returns the customer with a new access token", async () => {
    cookieJar.set(REFRESH_COOKIE, "refresh-old");
    mockBackend((url, init) => {
      if (url.endsWith("/auth/refresh")) {
        expect(bodyOf(init)).toEqual({ refreshToken: "refresh-old" });
        return jsonResponse({ success: true, data: { accessToken: customerToken, refreshToken: "refresh-new" } });
      }
      return jsonResponse({ success: true, data: customerUser });
    });

    const response = await sessionGet(sessionRequest());
    const body = (await response.json()) as { data: { accessToken: string; user: { fullName: string } } };

    expect(response.status).toBe(200);
    expect(body.data.accessToken).toBe(customerToken);
    expect(body.data.user.fullName).toBe("Nour Hassan");
    expect(setCookieHeader(response)).toContain(`${REFRESH_COOKIE}=refresh-new`);
    expect(JSON.stringify(body)).not.toContain("refresh-new");
  });

  it("clears the cookie when the refresh token is rejected", async () => {
    cookieJar.set(REFRESH_COOKIE, "refresh-revoked");
    mockBackend(() => jsonResponse({ success: false, message: "Invalid refresh token." }, 401));

    const response = await sessionGet(sessionRequest());

    expect(response.status).toBe(401);
    expect(setCookieHeader(response)).toMatch(new RegExp(`${REFRESH_COOKIE}=;`));
  });

  it("refuses a staff session and revokes the rotated token", async () => {
    cookieJar.set(REFRESH_COOKIE, "refresh-staff");
    const fetchMock = mockBackend((url) => {
      if (url.endsWith("/auth/refresh")) {
        return jsonResponse({ success: true, data: { accessToken: adminToken, refreshToken: "refresh-staff-2" } });
      }
      return jsonResponse({ success: true, data: {} });
    });

    const response = await sessionGet(sessionRequest());

    expect(response.status).toBe(403);
    expect(setCookieHeader(response)).not.toContain("refresh-staff-2");
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/auth/logout"))).toBe(true);
  });

  it("keeps the cookie when the API is unreachable", async () => {
    cookieJar.set(REFRESH_COOKIE, "refresh-1");
    mockBackend(() => {
      throw new TypeError("fetch failed");
    });

    const response = await sessionGet(sessionRequest());

    expect(response.status).toBe(503);
    expect(setCookieHeader(response)).toBe("");
  });
});

describe("POST /api/auth/logout", () => {
  it("revokes the refresh token and clears the cookie", async () => {
    cookieJar.set(REFRESH_COOKIE, "refresh-1");
    const fetchMock = mockBackend(() => jsonResponse({ success: true, data: { loggedOut: true } }));

    const response = await logoutPost(logoutRequest());

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledWith(`${API}/auth/logout`, expect.objectContaining({ method: "POST" }));
    expect(setCookieHeader(response)).toMatch(new RegExp(`${REFRESH_COOKIE}=;`));
  });

  it("still clears the cookie when the API is down", async () => {
    cookieJar.set(REFRESH_COOKIE, "refresh-1");
    mockBackend(() => {
      throw new TypeError("fetch failed");
    });

    const response = await logoutPost(logoutRequest());

    expect(response.status).toBe(200);
    expect(setCookieHeader(response)).toMatch(new RegExp(`${REFRESH_COOKIE}=;`));
  });
});

describe("cross-site request protection", () => {
  const EVIL = "https://evil.example";
  const validVerifyBody = { phone: "+201000000011", otpCode: "123456" };

  async function expectBlocked(response: Response, fetchMock: ReturnType<typeof vi.fn>) {
    const text = await response.text();
    expect(response.status).toBe(403);
    expect(JSON.parse(text)).toEqual({
      success: false,
      message: "This request was blocked for security reasons.",
      code: "CROSS_SITE_REQUEST",
      errors: [],
    });
    expect(setCookieHeader(response)).toBe("");
    expect(fetchMock).not.toHaveBeenCalled();
    for (const secret of ["refresh-1", "123456", REFRESH_COOKIE, "accessToken", "stack"]) {
      expect(text).not.toContain(secret);
    }
  }

  beforeEach(() => {
    cookieJar.set(REFRESH_COOKIE, "refresh-1");
  });

  it("rejects a cross-site POST to /api/auth/verify before calling the API", async () => {
    const fetchMock = mockBackend(() => jsonResponse({}));
    await expectBlocked(await verifyPost(verifyRequest(validVerifyBody, { Origin: EVIL })), fetchMock);
  });

  it("rejects a cross-site POST to /api/auth/logout without touching the cookie", async () => {
    const fetchMock = mockBackend(() => jsonResponse({}));
    await expectBlocked(await logoutPost(logoutRequest({ Origin: EVIL })), fetchMock);
  });

  it("rejects a cross-site request to /api/auth/session without rotating the cookie", async () => {
    const fetchMock = mockBackend(() => jsonResponse({}));
    await expectBlocked(await sessionGet(sessionRequest({ "Sec-Fetch-Site": "cross-site" })), fetchMock);
    await expectBlocked(await sessionGet(sessionRequest({ Origin: EVIL })), fetchMock);
  });

  it("rejects an opaque `null` origin and sibling subdomains", async () => {
    const fetchMock = mockBackend(() => jsonResponse({}));
    await expectBlocked(await logoutPost(logoutRequest({ Origin: "null" })), fetchMock);
    await expectBlocked(await logoutPost(logoutRequest({ "Sec-Fetch-Site": "same-site" })), fetchMock);
  });

  it.each([
    ["text/plain", JSON.stringify(validVerifyBody)],
    ["application/x-www-form-urlencoded", "phone=%2B201000000011&otpCode=123456"],
    ["multipart/form-data; boundary=x", "--x--"],
  ])("rejects verify sent as %s with 415", async (contentType, body) => {
    const fetchMock = mockBackend(() => jsonResponse({}));

    const response = await verifyPost(verifyRequest(body, { "Content-Type": contentType }));
    const text = await response.text();

    expect(response.status).toBe(415);
    expect(JSON.parse(text)).toMatchObject({ success: false, code: "UNSUPPORTED_MEDIA_TYPE" });
    expect(text).not.toContain("123456");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("accepts same-origin JSON, including a charset parameter", async () => {
    mockBackend(() =>
      jsonResponse({
        success: true,
        data: { user: customerUser, tokens: { accessToken: customerToken, refreshToken: "refresh-2" } },
      }),
    );

    const response = await verifyPost(
      verifyRequest(validVerifyBody, { "Content-Type": "application/json; charset=utf-8" }),
    );

    expect(response.status).toBe(201);
  });

  it("falls back to Sec-Fetch-Site when Origin is missing", async () => {
    mockBackend(() => jsonResponse({ success: true, data: { loggedOut: true } }));
    expect((await logoutPost(logoutRequest({ "Sec-Fetch-Site": "same-origin" }))).status).toBe(200);
    expect((await logoutPost(logoutRequest({ "Sec-Fetch-Site": "cross-site" }))).status).toBe(403);
    expect((await logoutPost(logoutRequest({ "Sec-Fetch-Site": "none" }))).status).toBe(403);
  });

  it("refuses state-changing POSTs that carry neither header but lets a bare session GET through", async () => {
    const fetchMock = mockBackend(() => jsonResponse({ success: false, message: "Invalid refresh token." }, 401));
    await expectBlocked(await logoutPost(logoutRequest({})), fetchMock);
    await expectBlocked(
      await verifyPost(new Request(`${SITE}/api/auth/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validVerifyBody),
      })),
      fetchMock,
    );

    expect((await sessionGet(sessionRequest({}))).status).toBe(401);
  });

  it("recognises the public origin behind a reverse proxy", async () => {
    mockBackend(() => jsonResponse({ success: true, data: { loggedOut: true } }));
    const proxied = new Request("http://127.0.0.1:3001/api/auth/logout", {
      method: "POST",
      headers: { Origin: "https://shop.orecare.example", "X-Forwarded-Host": "shop.orecare.example", "X-Forwarded-Proto": "https" },
    });
    expect((await logoutPost(proxied)).status).toBe(200);
  });
});
