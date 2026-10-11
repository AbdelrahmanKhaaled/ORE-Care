import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/stores/auth.store";
import { customerUser, renderWithClient } from "@/test/utils";
import { ApiError } from "@/types/api-error";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/login" }));

const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
vi.mock("sonner", () => ({ toast }));

const service = {
  startSignup: vi.fn(),
  resendSignupCode: vi.fn(),
  requestPasswordReset: vi.fn(),
  login: vi.fn(),
  verifySignup: vi.fn(),
  resetPassword: vi.fn(),
};
vi.mock("@/services/auth.service", () => ({
  startSignup: (...args: unknown[]) => service.startSignup(...args),
  resendSignupCode: (...args: unknown[]) => service.resendSignupCode(...args),
  requestPasswordReset: (...args: unknown[]) => service.requestPasswordReset(...args),
  login: (...args: unknown[]) => service.login(...args),
  verifySignup: (...args: unknown[]) => service.verifySignup(...args),
  resetPassword: (...args: unknown[]) => service.resetPassword(...args),
}));

const { LoginForm } = await import("@/features/auth/components/login-form");
const { SignupForm } = await import("@/features/auth/components/signup-form");
const { ForgotPasswordForm } = await import("@/features/auth/components/forgot-password-form");

const codeSent = { phoneE164: "+201012345678", channel: "WHATSAPP", expiresInSeconds: 300, mockOtp: "123456" };

function pending() {
  return JSON.parse(window.sessionStorage.getItem("ore-care:pending-verification") ?? "null") as Record<string, unknown> | null;
}

function submit(name: RegExp) {
  fireEvent.submit(screen.getByRole("button", { name }).closest("form")!);
}

function type(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/login");
  router.push.mockReset();
  router.replace.mockReset();
  Object.values(toast).forEach((fn) => fn.mockReset());
  Object.values(service).forEach((fn) => fn.mockReset());
  service.startSignup.mockResolvedValue(codeSent);
  service.requestPasswordReset.mockResolvedValue(codeSent);
  useAuthStore.setState({ status: "anonymous", user: null, accessToken: null });
});

afterEach(cleanup);

describe("LoginForm", () => {
  it("validates the number and password before calling the API", async () => {
    renderWithClient(<LoginForm />);
    type("Mobile number", "12345");
    submit(/sign in/i);

    const text = (await screen.findAllByRole("alert")).map((alert) => alert.textContent).join(" ");
    expect(text).toContain("valid Egypt mobile number");
    expect(text).toContain("Enter your password");
    expect(service.login).not.toHaveBeenCalled();
  });

  it("signs in with the normalized number and password, then follows a safe next", async () => {
    window.history.replaceState(null, "", "/login?next=%2Faccount%3Ftab%3Dorders");
    service.login.mockResolvedValue({ user: customerUser, accessToken: "access-1" });
    renderWithClient(<LoginForm />);
    type("Mobile number", "010 1234 5678");
    type("Password", "Glow2026");
    await act(async () => submit(/sign in/i));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/account?tab=orders"));
    expect(service.login).toHaveBeenCalledWith({ phone: "+201012345678", password: "Glow2026" });
    expect(useAuthStore.getState()).toMatchObject({ status: "authenticated", accessToken: "access-1" });
    expect(toast.success).toHaveBeenCalledWith("Welcome back, Nour!", undefined);
  });

  it("uses the picked Gulf country for a national number", async () => {
    service.login.mockResolvedValue({ user: customerUser, accessToken: "access-1" });
    renderWithClient(<LoginForm />);
    fireEvent.change(screen.getByLabelText("Country code"), { target: { value: "SA" } });
    expect(screen.getByLabelText("Mobile number").getAttribute("placeholder")).toBe("50 123 4567");
    type("Mobile number", "050 123 4567");
    type("Password", "Glow2026");
    await act(async () => submit(/sign in/i));

    await waitFor(() => expect(service.login).toHaveBeenCalledWith({ phone: "+966501234567", password: "Glow2026" }));
  });

  it("drops an unsafe next parameter", async () => {
    window.history.replaceState(null, "", "/login?next=https%3A%2F%2Fevil.example");
    service.login.mockResolvedValue({ user: customerUser, accessToken: "access-1" });
    renderWithClient(<LoginForm />);
    type("Mobile number", "01012345678");
    type("Password", "Glow2026");
    await act(async () => submit(/sign in/i));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/account"));
  });

  it("shows the API error and clears the password when sign-in fails", async () => {
    service.login.mockRejectedValue(new ApiError("Incorrect phone number or password.", 401));
    renderWithClient(<LoginForm />);
    type("Mobile number", "01012345678");
    type("Password", "Wrong2026");
    await act(async () => submit(/sign in/i));

    expect((await screen.findByRole("alert")).textContent).toContain("Incorrect phone number or password.");
    expect((screen.getByLabelText("Password") as HTMLInputElement).value).toBe("");
    expect(router.replace).not.toHaveBeenCalled();
    expect(useAuthStore.getState().status).toBe("anonymous");
  });

  it("links to the password reset and lets the password be revealed", () => {
    renderWithClient(<LoginForm />);
    expect(screen.getByRole("link", { name: "Forgot password?" }).getAttribute("href")).toBe("/forgot-password");

    const input = screen.getByLabelText("Password") as HTMLInputElement;
    expect(input.type).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(input.type).toBe("text");
  });
});

describe("SignupForm", () => {
  it("requires a name, a valid number, a strong password and accepted terms", async () => {
    renderWithClient(<SignupForm />);
    type("Password", "short");
    submit(/create account/i);

    const text = (await screen.findAllByRole("alert")).map((alert) => alert.textContent).join(" ");
    expect(text).toContain("full name");
    expect(text).toContain("mobile number");
    expect(text).toContain("at least 8 characters");
    expect(text).toContain("accept the terms");
    expect(service.startSignup).not.toHaveBeenCalled();
  });

  it("sends the name, number and password, then opens the code step without storing the password", async () => {
    window.history.replaceState(null, "", "/signup?next=%2Fcart");
    renderWithClient(<SignupForm />);
    type("Full name", "  Mona Ali ");
    type("Mobile number", "01012345678");
    type("Password", "Glow2026");
    fireEvent.click(screen.getByRole("checkbox"));
    await act(async () => submit(/create account/i));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/verify?next=%2Fcart"));
    expect(service.startSignup).toHaveBeenCalledWith({ fullName: "Mona Ali", phone: "+201012345678", password: "Glow2026" });
    expect(pending()).toMatchObject({ intent: "signup", phoneE164: "+201012345678", next: "/cart", mockOtp: "123456" });
    expect(JSON.stringify(pending())).not.toContain("Glow2026");
  });

  it("points to sign in when the number is already registered", async () => {
    service.startSignup.mockRejectedValue(
      new ApiError("This phone number is already registered. Please sign in instead.", 409, "CONFLICT"),
    );
    renderWithClient(<SignupForm />);
    type("Full name", "Mona Ali");
    type("Mobile number", "+966 50 123 4567");
    type("Password", "Glow2026");
    fireEvent.click(screen.getByRole("checkbox"));
    await act(async () => submit(/create account/i));

    expect((await screen.findByRole("alert")).textContent).toContain("already registered");
    expect(service.startSignup).toHaveBeenCalledWith(expect.objectContaining({ phone: "+966501234567" }));
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/login");
    expect(screen.getByRole("link", { name: "reset your password" }).getAttribute("href")).toBe("/forgot-password");
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe("ForgotPasswordForm", () => {
  it("sends a reset code and opens the reset step", async () => {
    renderWithClient(<ForgotPasswordForm />);
    fireEvent.change(screen.getByLabelText("Country code"), { target: { value: "KW" } });
    type("Mobile number", "5001 2345");
    await act(async () => submit(/send reset code/i));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/reset-password"));
    expect(service.requestPasswordReset).toHaveBeenCalledWith("+96550012345");
    expect(pending()).toMatchObject({ intent: "reset" });
  });

  it("validates the number first", async () => {
    renderWithClient(<ForgotPasswordForm />);
    type("Mobile number", "0123");
    submit(/send reset code/i);

    expect((await screen.findByRole("alert")).textContent).toContain("valid Egypt mobile number");
    expect(service.requestPasswordReset).not.toHaveBeenCalled();
  });
});
