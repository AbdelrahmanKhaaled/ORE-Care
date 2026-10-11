import type { Metadata } from "next";

import { AuthCard } from "@/features/auth/components/auth-card";
import { OtpForm } from "@/features/auth/components/otp-form";

export const metadata: Metadata = {
  title: "Reset password",
  robots: { index: false },
};

export default function ResetPasswordPage() {
  return (
    <AuthCard
      eyebrow="Account help"
      title="Choose a new password"
      description="Enter the code we sent you on WhatsApp, then pick a new password."
    >
      <OtpForm intent="reset" />
    </AuthCard>
  );
}
