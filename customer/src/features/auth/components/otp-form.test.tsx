import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { savePendingVerification, type PendingVerification } from "@/features/auth/lib/pending-verification";
import { useAuthStore } from "@/stores/auth.store";
import { customerUser, jsonResponse, renderWithClient } from "@/test/utils";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/verify" }));

const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
vi.mock("sonner", () => ({ toast }));

const resendSignupCode = vi.fn();
const requestPasswordReset = vi.fn();
vi.mock("@/services/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/api")>();
  return {
    ...actual,
    api: {
      post: (path: string, body: unknown) =>
        Promise.resolve({
          data: {
            success: true,
            data:
              path === "/auth/register/resend-otp"
                ? resendSignupCode(body)
                : path === "/auth/password/forgot"
                  ? requestPasswordReset(body)
                  : undefined,
          },
        }),
    },
  };
});

const { OtpForm } = await import("@/features/auth/components/otp-form");

function setPending(overrides: Partial<PendingVerification> = {}) {
  const now = Date.now();
  savePendingVerification({
    intent: "signup",
    phoneE164: "+201012345678",
    channel: "WHATSAPP",
    sentAt: now,
    expiresAt: now + 300_000,
    ...overrides,
  });
}

function typeCode(code: string) {
  const cells = screen.getAllByLabelText(/Digit \d of 6/);
  fireEvent.paste(cells[0]!, { clipboardData: { getData: () => code } });
}

const sessionResponse = (isNewUser = true) =>
  jsonResponse({ success: true, data: { user: customerUser, accessToken: "access-1", isNewUser } }, isNewUser ? 201 : 200);

beforeEach(() => {
  window.sessionStorage.clear();
  router.replace.mockReset();
  Object.values(toast).forEach((fn) => fn.mockReset());
  resendSignupCode.mockReset();
  requestPasswordReset.mockReset();
  const fresh = { phoneE164: "+201012345678", channel: "WHATSAPP", expiresInSeconds: 300 };
  resendSignupCode.mockReturnValue(fresh);
  requestPasswordReset.mockReturnValue(fresh);
  useAuthStore.setState({ status: "anonymous", user: null, accessToken: null });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("OtpForm (sign-up)", () => {
  it("asks to start again when there is no pending verification", () => {
    renderWithClient(<OtpForm intent="signup" />);
    expect(screen.getByText("Let's send you a code")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Create account" })).toBeTruthy();
  });

  it("ignores a pending password reset", () => {
    setPending({ intent: "reset" });
    renderWithClient(<OtpForm intent="signup" />);
    expect(screen.getByText("Let's send you a code")).toBeTruthy();
  });

  it("shows the masked number and a countdown", () => {
    setPending();
    renderWithClient(<OtpForm intent="signup" />);
    expect(screen.getByTestId("otp-phone").textContent).toBe("+20 10• ••• 5678");
    expect(screen.getByText(/Code expires in/)).toBeTruthy();
    expect(screen.getByText(/Resend in/)).toBeTruthy();
  });

  it("masks Gulf numbers too", () => {
    setPending({ phoneE164: "+966501234567" });
    renderWithClient(<OtpForm intent="signup" />);
    expect(screen.getByTestId("otp-phone").textContent).toBe("+966 50• ••• 567");
  });

  it("verifies a pasted code, stores the session in memory and redirects", async () => {
    setPending({ next: "/account?tab=orders" });
    const fetchMock = vi.fn(async () => sessionResponse());
    vi.stubGlobal("fetch", fetchMock);

    renderWithClient(<OtpForm intent="signup" />);
    await act(async () => typeCode("123456"));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/account?tab=orders"));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/auth/verify");
    expect(JSON.parse(String(init.body))).toEqual({ phone: "+201012345678", otpCode: "123456" });
    expect(useAuthStore.getState()).toMatchObject({ status: "authenticated", accessToken: "access-1" });
    expect(window.sessionStorage.getItem("ore-care:pending-verification")).toBeNull();
    expect(toast.success).toHaveBeenCalledWith("Welcome to ORÈ CARE, Nour!", { description: "Your account is ready." });
  });

  it.each(["/\t/evil.example", "/\n/evil.example", "/\\evil.example", "//evil.example", "https://evil.example"])(
    "never redirects off-site after verifying (%j)",
    async (next) => {
      setPending({ next });
      vi.stubGlobal("fetch", vi.fn(async () => sessionResponse()));

      renderWithClient(<OtpForm intent="signup" />);
      await act(async () => typeCode("123456"));

      await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/account"));
    },
  );

  it("shows the error and clears the cells for a wrong code", async () => {
    setPending();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ success: false, message: "Invalid verification code." }, 400)),
    );

    renderWithClient(<OtpForm intent="signup" />);
    await act(async () => typeCode("000000"));

    expect((await screen.findByRole("alert")).textContent).toBe("Invalid verification code.");
    const cells = screen.getAllByLabelText(/Digit \d of 6/) as HTMLInputElement[];
    expect(cells.every((cell) => cell.value === "")).toBe(true);
    expect(useAuthStore.getState().status).toBe("anonymous");
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("supports typing digit by digit with auto-advance", async () => {
    setPending();
    renderWithClient(<OtpForm intent="signup" />);
    const cells = screen.getAllByLabelText(/Digit \d of 6/) as HTMLInputElement[];

    fireEvent.change(cells[0]!, { target: { value: "4" } });
    expect(cells[0]!.value).toBe("4");
    expect(document.activeElement).toBe(cells[1]);

    fireEvent.keyDown(cells[1]!, { key: "Backspace" });
    expect(cells[0]!.value).toBe("");
  });

  it("resends the sign-up code with the number only once the cooldown has passed", async () => {
    setPending({ sentAt: Date.now() - 60_000 });
    renderWithClient(<OtpForm intent="signup" />);

    await act(async () => fireEvent.click(screen.getByRole("button", { name: /resend code/i })));

    await waitFor(() => expect(resendSignupCode).toHaveBeenCalledWith({ phone: "+201012345678" }));
    expect(toast.success).toHaveBeenCalledWith("A new code is on its way", {
      description: "Check WhatsApp for your latest code.",
    });
  });

  it("flags an expired code", () => {
    setPending({ sentAt: Date.now() - 400_000, expiresAt: Date.now() - 1_000 });
    renderWithClient(<OtpForm intent="signup" />);
    expect(screen.getByText(/This code has expired/)).toBeTruthy();
  });
});

describe("OtpForm (password reset)", () => {
  it("needs the code and a strong new password, then signs in", async () => {
    setPending({ intent: "reset", next: "/checkout" });
    const fetchMock = vi.fn(async () => sessionResponse(false));
    vi.stubGlobal("fetch", fetchMock);

    renderWithClient(<OtpForm intent="reset" />);
    await act(async () => typeCode("123456"));
    expect(fetchMock).not.toHaveBeenCalled();

    const button = screen.getByRole("button", { name: "Reset password" });
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "weak" } });
    await act(async () => fireEvent.click(button));
    expect((await screen.findByRole("alert")).textContent).toContain("at least 8 characters");
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "NewGlow2027" } });
    await act(async () => fireEvent.click(button));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/checkout"));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/auth/reset-password");
    expect(JSON.parse(String(init.body))).toEqual({ phone: "+201012345678", otpCode: "123456", password: "NewGlow2027" });
    expect(useAuthStore.getState().status).toBe("authenticated");
    expect(toast.success).toHaveBeenCalledWith("Your password is updated", {
      description: "You're signed in. Use the new password next time.",
    });
  });

  it("resends through the forgot-password endpoint and changes number via /forgot-password", async () => {
    setPending({ intent: "reset", sentAt: Date.now() - 60_000 });
    renderWithClient(<OtpForm intent="reset" />);

    expect(screen.getByRole("link", { name: "Change number" }).getAttribute("href")).toBe("/forgot-password");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /resend code/i })));
    await waitFor(() => expect(requestPasswordReset).toHaveBeenCalledWith({ phone: "+201012345678" }));
  });

  it("offers to start the reset again when nothing is pending", () => {
    renderWithClient(<OtpForm intent="reset" />);
    expect(screen.getByRole("link", { name: "Reset password" }).getAttribute("href")).toBe("/forgot-password");
  });
});
