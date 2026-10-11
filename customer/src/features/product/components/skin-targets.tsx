import type { ProductDetail, ProductTargetLabel } from "@/types/catalog";

const GROUPS = [
  { key: "skinTypes", title: "Skin type" },
  { key: "skinConcerns", title: "Targets" },
  { key: "beautyGoals", title: "Goals" },
] as const satisfies ReadonlyArray<{ key: keyof ProductDetail; title: string }>;

/** The lavender tag chips under the price on the app's Details screen, grouped for the web. */
export function SkinTargets({ product }: { product: ProductDetail }) {
  const groups = GROUPS.map((group) => ({ ...group, items: product[group.key] as ProductTargetLabel[] })).filter(
    (group) => group.items.length > 0,
  );
  if (groups.length === 0) return null;

  return (
    <section aria-labelledby="skin-targets" className="flex flex-col gap-3.5 rounded-card border border-line bg-surface p-4 shadow-soft sm:p-5">
      <h2 id="skin-targets" className="text-sm font-bold text-ink">
        Made for
      </h2>
      <dl className="flex flex-col gap-3">
        {groups.map((group) => (
          <div key={group.key} className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:gap-4">
            <dt className="w-20 shrink-0 text-xs font-semibold tracking-wide text-muted uppercase">{group.title}</dt>
            <dd>
              <ul className="flex flex-wrap gap-2">
                {group.items.map((item) => (
                  <li key={item.id} className="rounded-full bg-lavender-strong px-3.5 py-1.5 text-[0.8125rem] font-semibold text-brand-700">
                    {item.name}
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
