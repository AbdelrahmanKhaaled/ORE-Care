"use client";

import { StatusBadge } from "@/components/ui/status-badge";
import { useBackendHealth } from "@/hooks/use-backend-health";
import { publicEnv } from "@/lib/env";

export function BackendStatusCard() {
  const { state, refresh } = useBackendHealth();

  const database = state.status === "online" ? state.report.checks?.database : undefined;

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm" data-testid="backend-status">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-stone-900">Backend connectivity</h2>
          <p className="mt-1 break-all font-mono text-xs text-stone-500">{publicEnv.NEXT_PUBLIC_API_URL}/health</p>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={state.status === "loading"}
          className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-medium text-stone-700 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Re-check
        </button>
      </div>

      <dl className="mt-6 grid gap-4 sm:grid-cols-2">
        <div>
          <dt className="text-xs uppercase tracking-wide text-stone-500">API</dt>
          <dd className="mt-1" data-testid="api-status">
            {state.status === "loading" && <StatusBadge tone="pending">Checking…</StatusBadge>}
            {state.status === "online" && <StatusBadge tone="success">Online</StatusBadge>}
            {state.status === "offline" && <StatusBadge tone="danger">Unreachable</StatusBadge>}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-stone-500">Database (MySQL)</dt>
          <dd className="mt-1" data-testid="database-status">
            {state.status === "loading" && <StatusBadge tone="pending">Checking…</StatusBadge>}
            {state.status === "offline" && <StatusBadge tone="neutral">Unknown</StatusBadge>}
            {state.status === "online" &&
              (database?.status === "up" ? (
                <StatusBadge tone="success">Connected ({database.latencyMs} ms)</StatusBadge>
              ) : (
                <StatusBadge tone="danger">Disconnected</StatusBadge>
              ))}
          </dd>
        </div>
      </dl>

      {state.status === "online" && (
        <p className="mt-6 text-xs text-stone-500">
          {state.report.service} v{state.report.version} &middot; {state.report.environment} &middot; checked at{" "}
          {state.checkedAt.toLocaleTimeString()}
        </p>
      )}
      {state.status === "offline" && (
        <p className="mt-6 rounded-lg bg-rose-50 p-3 text-xs text-rose-700">
          {state.error}. Start the API with <code className="font-mono">npm run dev:backend</code>.
        </p>
      )}
      {database?.status === "down" && database.error && (
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">{database.error}</p>
      )}
    </section>
  );
}
