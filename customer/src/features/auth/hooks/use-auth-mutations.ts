"use client";

import { useMutation } from "@tanstack/react-query";

import {
  savePendingVerification,
  type PendingVerification,
  type VerificationIntent,
} from "@/features/auth/lib/pending-verification";
import {
  login,
  requestPasswordReset,
  resendSignupCode,
  resetPassword,
  startSignup,
  verifySignup,
  type LoginInput,
} from "@/services/auth.service";
import { useAuthStore } from "@/stores/auth.store";
import type { RequestOtpResult } from "@/types/auth";

/**
 * - `signup` with `fullName` + `password`: starts sign-up.
 * - `signup` without them: resends the pending sign-up code.
 * - `reset`: sends (or resends) a password reset code.
 */
export type SendCodeInput =
  | { intent: "signup"; phoneE164: string; fullName: string; password: string; next?: string }
  | { intent: VerificationIntent; phoneE164: string; next?: string };

function sendFor(input: SendCodeInput): Promise<RequestOtpResult> {
  if (input.intent === "reset") return requestPasswordReset(input.phoneE164);
  if ("password" in input) {
    return startSignup({ fullName: input.fullName, phone: input.phoneE164, password: input.password });
  }
  return resendSignupCode(input.phoneE164);
}

/** Sends a WhatsApp code and records the pending verification for the code step. */
export function useSendCode() {
  return useMutation({
    mutationFn: async (input: SendCodeInput) => {
      const result = await sendFor(input);
      const now = Date.now();
      const pending: PendingVerification = {
        intent: input.intent,
        phoneE164: result.phoneE164,
        channel: result.channel,
        sentAt: now,
        expiresAt: now + result.expiresInSeconds * 1000,
        ...(input.next && { next: input.next }),
        ...(result.mockOtp && { mockOtp: result.mockOtp }),
      };
      savePendingVerification(pending);
      return pending;
    },
  });
}

export interface VerifyCodeInput {
  intent: VerificationIntent;
  phone: string;
  otpCode: string;
  /** The new password, for `reset`. */
  password?: string;
}

/** Verifies the code through a same-origin route and stores the in-memory session. */
export function useVerifyCode() {
  const setSession = useAuthStore((state) => state.setSession);
  return useMutation({
    mutationFn: ({ intent, phone, otpCode, password }: VerifyCodeInput) =>
      intent === "reset"
        ? resetPassword({ phone, otpCode, password: password ?? "" })
        : verifySignup({ phone, otpCode }),
    onSuccess: (session) => setSession(session.user, session.accessToken),
  });
}

/** Phone + password sign-in through the same-origin route. */
export function useLogin() {
  const setSession = useAuthStore((state) => state.setSession);
  return useMutation({
    mutationFn: (input: LoginInput) => login(input),
    onSuccess: (session) => setSession(session.user, session.accessToken),
  });
}
