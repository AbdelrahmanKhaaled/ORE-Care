import { ArrowLeft } from "lucide-react";
import Link from "next/link";

import { Logo } from "@/components/brand/logo";
import { AuthShowcase } from "@/features/auth/components/auth-showcase";
import { GuestGate } from "@/features/auth/components/route-guards";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-svh grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <AuthShowcase />
      <div className="bg-splash flex min-w-0 flex-col lg:bg-none">
        <header className="flex items-center justify-between px-5 pt-5 sm:px-8 lg:px-12 lg:pt-8">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm font-semibold text-ink-soft transition-colors hover:bg-lavender hover:text-brand-700"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            <span>Back to store</span>
          </Link>
          <span className="lg:hidden">
            <Logo size="sm" href="/" preload />
          </span>
        </header>
        <main id="main-content" className="flex flex-1 items-center justify-center px-5 py-10 sm:px-8">
          <div className="w-full max-w-md animate-fade-up">
            <GuestGate>{children}</GuestGate>
          </div>
        </main>
      </div>
    </div>
  );
}
