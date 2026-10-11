"use client";

import type { ReactNode } from "react";

import { Toaster } from "@/components/ui/toaster";
import { RealtimeNotifications } from "@/features/notifications/components/realtime-notifications";
import { AuthProvider } from "@/providers/auth-provider";
import { QueryProvider } from "@/providers/query-provider";

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <QueryProvider>
      <AuthProvider>
        {children}
        <RealtimeNotifications />
        <Toaster />
      </AuthProvider>
    </QueryProvider>
  );
}
