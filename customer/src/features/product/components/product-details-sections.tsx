import { ChevronDown, FlaskConical } from "lucide-react";

import { arabicDescription, displayDescription } from "@/features/catalog/lib/localized-text";
import type { ProductDetail } from "@/types/catalog";

interface Section {
  id: string;
  title: string;
  body: string;
  /** Arabic text from INBUCO, rendered right-to-left. */
  rtl?: boolean;
}

/** Description, usage and ingredients as native disclosures; only fields the product actually has are shown. */
export function ProductDetailsSections({ product }: { product: ProductDetail }) {
  const description = displayDescription(product);
  const descriptionAr = arabicDescription(product);
  const sections: Section[] = [
    description ? { id: "description", title: "Description", body: description } : null,
    descriptionAr ? { id: "description-ar", title: "Description (Arabic)", body: descriptionAr, rtl: true } : null,
    product.howToUse ? { id: "how-to-use", title: "How to use", body: product.howToUse } : null,
    product.ingredients ? { id: "ingredients", title: "Ingredients", body: product.ingredients } : null,
  ].filter((section): section is Section => section !== null);

  if (sections.length === 0 && !product.keyIngredient) return null;

  return (
    <section aria-labelledby="product-details" className="grid gap-6 lg:grid-cols-12 lg:gap-12 xl:gap-16">
      <div className="flex flex-col gap-3 lg:col-span-4">
        <p className="text-xs font-bold tracking-[0.16em] text-brand-600 uppercase">The details</p>
        <h2 id="product-details" className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
          About this product
        </h2>
        {product.keyIngredient ? (
          <div className="mt-2 flex items-center gap-3.5 rounded-card border border-brand-200/70 bg-lavender p-4">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand-gradient text-white shadow-glow">
              <FlaskConical aria-hidden="true" className="size-5" />
            </span>
            <p className="flex flex-col">
              <span className="text-xs font-semibold tracking-wide text-muted uppercase">Key ingredient</span>
              <span className="font-bold text-ink">{product.keyIngredient}</span>
            </p>
          </div>
        ) : null}
      </div>

      {sections.length > 0 ? (
        <div className="flex flex-col gap-3 lg:col-span-8">
          {sections.map((section, index) => (
            <details
              key={section.id}
              open={index === 0}
              className="group rounded-card border border-line bg-surface shadow-soft open:border-brand-200/70"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-card px-5 py-4 text-base font-bold text-ink sm:px-6 [&::-webkit-details-marker]:hidden">
                <h3>{section.title}</h3>
                <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-brand-600 transition-transform duration-200 group-open:rotate-180" />
              </summary>
              <p
                lang={section.rtl ? "ar" : undefined}
                dir={section.rtl ? "rtl" : undefined}
                className="px-5 pb-5 text-start text-[0.9375rem] leading-relaxed whitespace-pre-line text-muted sm:px-6"
              >
                {section.body}
              </p>
            </details>
          ))}
        </div>
      ) : null}
    </section>
  );
}
