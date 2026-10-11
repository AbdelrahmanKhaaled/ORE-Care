import type { Metadata } from "next";

import { AuthCard } from "@/features/auth/components/auth-card";
import { AuthSwitchLink } from "@/features/auth/components/auth-switch-link";
import { ForgotPasswordForm } from "@/features/auth/components/forgot-password-form";

export const metadata: Metadata = {
  title: "Forgot password",
  robots: { index: false },
};

export default function ForgotPasswordPage() {
  return (
    <AuthCard
      eyebrow="Account help"
      title="Forgot your password?"
      description="Enter your mobile number and we'll send a reset code on WhatsApp."
      footer={
        <>
          Remembered it? <AuthSwitchLink href="/login">Back to sign in</AuthSwitchLink>
        </>
      }
    >
      <ForgotPasswordForm />
    </AuthCard>
  );
}
