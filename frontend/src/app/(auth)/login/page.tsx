import type { Metadata } from "next";
import Image from "next/image";

import { LoginForm } from "@/features/auth/components/login-form";
import { BrandLogo } from "@/components/shared/brand-logo";

export const metadata: Metadata = {
  title: "Sign in — ORÈ CARE Admin",
};

export default function LoginPage() {
  return (
    <main className="grid min-h-svh lg:grid-cols-2">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-[#E4DFFB] via-[#F4F2FE] to-[#DCD6F7] p-12 text-[#1E1B4B] lg:flex">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-32 -top-32 size-[30rem] rounded-full bg-[#8B5CF6]/15 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-40 -right-24 size-[28rem] rounded-full bg-[#4F46E5]/15 blur-3xl"
        />

        <span className="relative self-start rounded-full border border-[#4F46E5]/20 bg-white/60 px-3 py-1 text-[10px] font-bold tracking-[0.3em] text-[#4338CA] backdrop-blur-sm">
          ADMIN WORKSPACE
        </span>

        <div className="relative flex flex-col items-center gap-8 text-center">
          <Image
            src="/images/ore-care-logo.png"
            alt="ORÈ CARE"
            width={300}
            height={300}
            priority
            className="size-72 object-contain drop-shadow-[0_12px_30px_rgba(79,70,229,0.25)]"
          />
          <div className="flex max-w-md flex-col gap-3">
            <p className="text-xs font-semibold uppercase tracking-[0.25em] text-[#6D28D9]">
              Clinical skincare · Personalised care
            </p>
            <p className="text-sm leading-relaxed text-[#3F3B63]">
              Manage the catalog, inventory, orders, and customers of the ORÈ CARE store from one workspace.
            </p>
          </div>
        </div>

        <div className="relative flex items-center justify-between border-t border-[#4F46E5]/15 pt-4 text-xs text-[#5F5C7A]">
          <span>ORÈ CARE Operations</span>
          <span>© {new Date().getFullYear()}</span>
        </div>
      </section>

      <section className="flex items-center justify-center bg-background px-6 py-16">
        <div className="flex w-full max-w-sm flex-col gap-7">
          <div className="flex flex-col items-center gap-2 text-center">
            <BrandLogo size="xl" priority className="lg:hidden" />
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground">Welcome back</h1>
            <p className="text-xs text-muted-foreground">Sign in with your administrator account</p>
          </div>

          <LoginForm />
        </div>
      </section>
    </main>
  );
}
