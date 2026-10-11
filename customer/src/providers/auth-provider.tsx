"use client";

import { useEffect, type ReactNode } from "react";

import { bootstrapSession, watchSessionAcrossTabs } from "@/services/api";

export function AuthProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    void bootstrapSession();
  }, []);

  useEffect(() => watchSessionAcrossTabs(), []);

  return children;
}
