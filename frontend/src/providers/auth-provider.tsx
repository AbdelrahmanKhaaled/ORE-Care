"use client";

import { useEffect, type ReactNode } from "react";

import { bootstrapSession } from "@/services/api";

export function AuthProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    void bootstrapSession();
  }, []);

  return children;
}
