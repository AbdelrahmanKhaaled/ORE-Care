import type { Metadata } from "next";

import { AuthCard } from "@/features/auth/components/auth-card";
import { OtpForm } from "@/features/auth/components/otp-form";

export const metadata: Metadata = {
  title: "Verify your number",
  robots: { index: false },
};

export default function VerifyPage() {
  return (
    <AuthCard
      eyebrow="One last step"
      title="Verify your number"
      description="Enter the code we just sent you on WhatsApp to finish creating your account."
    >
      <OtpForm intent="signup" />
    </AuthCard>
  );
}
