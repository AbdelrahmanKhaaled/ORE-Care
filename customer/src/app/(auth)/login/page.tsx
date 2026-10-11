import type { Metadata } from "next";

import { AuthCard } from "@/features/auth/components/auth-card";
import { AuthSwitchLink } from "@/features/auth/components/auth-switch-link";
import { LoginForm } from "@/features/auth/components/login-form";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false },
};

export default function LoginPage() {
  return (
    <AuthCard
      eyebrow="Welcome back"
      title="Sign in to ORÈ CARE"
      description="Use the mobile number and password you signed up with."
      footer={
        <>
          New to ORÈ CARE? <AuthSwitchLink href="/signup">Create an account</AuthSwitchLink>
        </>
      }
    >
      <LoginForm />
    </AuthCard>
  );
}
