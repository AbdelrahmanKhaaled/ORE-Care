"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { ApiClientError } from "@/services/api-client";
import { healthService } from "@/services/health.service";
import type { HealthReport } from "@/types/api";

export type BackendHealthState =
  | { status: "loading" }
  | { status: "online"; report: HealthReport; checkedAt: Date }
  | { status: "offline"; error: string; checkedAt: Date };

export function useBackendHealth() {
  const [state, setState] = useState<BackendHealthState>({ status: "loading" });
  const controllerRef = useRef<AbortController | null>(null);

  const check = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    setState({ status: "loading" });
    try {
      const report = await healthService.getHealth({ includeChecks: true, signal: controller.signal });
      if (!controller.signal.aborted) setState({ status: "online", report, checkedAt: new Date() });
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof ApiClientError ? `${error.code}: ${error.message}` : "Unknown error";
      setState({ status: "offline", error: message, checkedAt: new Date() });
    }
  }, []);

  useEffect(() => {
    // Initial connectivity check once the component mounts in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void check();
    return () => controllerRef.current?.abort();
  }, [check]);

  return { state, refresh: check };
}
