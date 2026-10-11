import type { Metadata } from "next";

import { AuthCard } from "@/features/auth/components/auth-card";
import { AuthSwitchLink } from "@/features/auth/components/auth-switch-link";
import { SignupForm } from "@/features/auth/components/signup-form";

export const metadata: Metadata = {
  title: "Create account",
  robots: { index: false },
};

export default function SignupPage() {
  return (
    <AuthCard
      eyebrow="Join ORÈ CARE"
      title="Create your account"
      description="Personalised routines, AI skin analysis and faster checkout start here."
      footer={
        <>
          Already have an account? <AuthSwitchLink href="/login">Sign in</AuthSwitchLink>
        </>
      }
    >
      <SignupForm />
    </AuthCard>
  );
}
