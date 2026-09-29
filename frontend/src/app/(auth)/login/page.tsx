import type { Metadata } from "next";

import { LoginForm } from "@/features/auth/components/login-form";

export const metadata: Metadata = {
  title: "Sign in",
};

export default function LoginPage() {
  return (
    <main className="grid min-h-svh lg:grid-cols-2">
      <section className="hidden flex-col justify-between bg-primary p-10 text-primary-foreground lg:flex">
        <p className="text-sm font-semibold tracking-[0.28em]">ORÈ CARE</p>
        <div className="flex max-w-md flex-col gap-3">
          <p className="text-xs font-medium tracking-[0.2em] text-gold-500">ADMIN</p>
          <h1 className="text-4xl font-semibold tracking-tight">Clinical care. Quiet luxury.</h1>
          <p className="text-sm leading-6 text-primary-foreground/80">
            The operations desk for products, orders, inventory, and skin insights.
          </p>
        </div>
        <p className="text-xs text-primary-foreground/70">English interface. Arabic layout is prepared, not enabled.</p>
      </section>
      <section className="flex items-center justify-center bg-background px-6 py-16">
        <div className="flex w-full max-w-sm flex-col gap-8">
          <div className="flex flex-col gap-2 lg:hidden">
            <p className="text-sm font-semibold tracking-[0.28em] text-primary">ORÈ CARE</p>
          </div>
          <div className="flex flex-col gap-2">
            <h2 className="text-2xl font-semibold tracking-tight">Sign in</h2>
            <p className="text-sm text-muted-foreground">Use your administrator email and password.</p>
          </div>
          <LoginForm />
        </div>
      </section>
    </main>
  );
}
