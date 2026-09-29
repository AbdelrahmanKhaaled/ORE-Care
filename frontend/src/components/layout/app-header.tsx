import { publicEnv } from "@/lib/env";

export function AppHeader() {
  return (
    <header className="border-b border-stone-200 bg-white/80 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-6">
        <span className="text-lg font-semibold tracking-[0.2em] text-brand-700">{publicEnv.NEXT_PUBLIC_APP_NAME}</span>
        <span className="rounded-md bg-stone-100 px-2 py-1 text-xs font-medium text-stone-500">Development build</span>
      </div>
    </header>
  );
}
