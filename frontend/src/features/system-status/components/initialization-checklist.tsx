const INITIALIZATION_ITEMS = [
  { label: "npm workspaces (backend + frontend)", done: true },
  { label: "Express 5 + TypeScript backend", done: true },
  { label: "Prisma 7 configured for MySQL", done: true },
  { label: "Zod validation & environment checks", done: true },
  { label: "Swagger / OpenAPI documentation", done: true },
  { label: "Next.js App Router + Tailwind CSS", done: true },
  { label: "Vitest, Supertest & Playwright", done: true },
  { label: "Business database schema", done: false },
  { label: "ORÈ CARE final design", done: false },
] as const;

export function InitializationChecklist() {
  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-stone-900">Initialization status</h2>
      <ul className="mt-4 space-y-2.5">
        {INITIALIZATION_ITEMS.map((item) => (
          <li key={item.label} className="flex items-center gap-3 text-sm">
            <span
              aria-hidden
              className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                item.done ? "bg-emerald-100 text-emerald-700" : "bg-stone-100 text-stone-400"
              }`}
            >
              {item.done ? "✓" : "·"}
            </span>
            <span className={item.done ? "text-stone-700" : "text-stone-400"}>
              {item.label}
              {!item.done && <span className="ml-2 text-xs">(pending approval)</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
