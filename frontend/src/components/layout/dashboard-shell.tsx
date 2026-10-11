"use client";

import { WifiOffIcon } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { AppSidebar } from "@/components/layout/app-sidebar";
import { DashboardHeader } from "@/components/layout/dashboard-header";
import { RoutePermissionGate } from "@/components/layout/route-permission-gate";
import { usePermissionSync } from "@/features/permissions/hooks/use-my-permissions";
import { BrandEmblem } from "@/components/shared/brand-logo";
import { LoadingSpinner } from "@/components/shared/loading-spinner";
import { ErrorState } from "@/components/ui/errors";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { bootstrapSession } from "@/services/api";
import { useAuthStore } from "@/stores/auth.store";

export function DashboardShell({ children }: { children: ReactNode }) {
  const status = useAuthStore((state) => state.status);
  const router = useRouter();
  const pathname = usePathname();
  const [retrying, setRetrying] = useState(false);
  usePermissionSync();

  useEffect(() => {
    if (status === "anonymous") {
      router.replace(pathname && pathname !== "/" ? `/login?next=${encodeURIComponent(pathname)}` : "/login");
    }
  }, [pathname, router, status]);

  if (status === "unavailable") {
    return (
      <main className="flex min-h-svh items-center justify-center bg-background p-6">
        <ErrorState
          className="w-full max-w-md"
          icon={WifiOffIcon}
          title="Cannot reach the ORÈ CARE API"
          message="Your session is still saved. Check that the API server is running, then try again."
          isRetrying={retrying}
          onRetry={async () => {
            setRetrying(true);
            await bootstrapSession();
            setRetrying(false);
          }}
        />
      </main>
    );
  }

  if (status !== "authenticated") {
    return (
      <main className="flex min-h-svh flex-col items-center justify-center gap-4 bg-background">
        <BrandEmblem size={48} className="animate-pulse" />
        <LoadingSpinner label="Opening dashboard" />
      </main>
    );
  }

  return (
    <SidebarProvider>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <AppSidebar />
      <SidebarInset className="min-w-0">
        <DashboardHeader />
        <div id="main-content" tabIndex={-1} className="flex min-w-0 flex-1 flex-col gap-6 p-4 outline-none md:p-6 xl:p-8">
          <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6">
            <RoutePermissionGate>{children}</RoutePermissionGate>
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
