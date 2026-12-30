"use client";

import { EyeOff } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ProductCard } from "@/features/catalog/components/product-card";
import { railClass } from "@/features/home/components/product-rail";
import { RECOMMENDATIONS_COPY } from "@/features/recommendations/copy";
import { useNotInterested } from "@/features/recommendations/hooks/use-recommendations";
import { countUse } from "@/features/recommendations/lib/events";
import { useSkinLanguage } from "@/features/skin-profile/language";
import { cn } from "@/lib/utils";
import { isApiError } from "@/types/api-error";
import type { RecommendationSection, SectionKey } from "@/types/recommendations";

const reasonOf = (error: unknown) => (isApiError(error) ? (error.details as { reason?: string } | undefined)?.reason : undefined);

/** The customer's own lists: nothing in them is a suggestion they could refuse. */
const OWN_LISTS: ReadonlySet<SectionKey> = new Set(["RECENTLY_VIEWED", "BUY_AGAIN", "ROUTINE_PRODUCTS"]);

/**
 * One section as the API sent it. It is counted as shown once a part of it is on the screen, and a product as opened when its
 * link is followed. `countable` is false while nothing may be recorded.
 */
export function SectionRail({ data, countable, canHide }: { data: RecommendationSection; countable: boolean; canHide: boolean }) {
  const { text, locale } = useSkinLanguage();
  const c = RECOMMENDATIONS_COPY[locale];
  const id = useId();
  const ref = useRef<HTMLUListElement>(null);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const feedback = useNotInterested();
  const { contextId } = data;

  useEffect(() => {
    const list = ref.current;
    if (!list || !countable || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      countUse({ type: "IMPRESSION", contextId });
    }, { threshold: 0.25 });
    observer.observe(list);
    return () => observer.disconnect();
  }, [contextId, countable]);

  const change = (productId: string, hide: boolean) =>
    feedback.mutate({ productId, hidden: hide }, {
      onSuccess: () => setHidden((current) => {
        const next = new Set(current);
        if (hide) next.add(productId);
        else next.delete(productId);
        return next;
      }),
    });

  return (
    <section aria-labelledby={id} lang={locale} dir={locale === "ar" ? "rtl" : "ltr"} className="flex flex-col gap-5 text-start">
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">{text(data, "title")}</h2>
        {data.note ? <p className="text-sm text-muted">{text(data.note, "text")}</p> : null}
      </div>
      <ul ref={ref} aria-labelledby={id} className={railClass}>
        {data.items.map(({ product, reasons, isOwned }) => {
          const name = (locale === "ar" ? product.nameAr : product.nameEn) || product.name;
          return (
            <li key={product.id} className="snap-start">
              {hidden.has(product.id) ? (
                <div role="status" className="flex h-full min-h-48 flex-col items-center justify-center gap-3 rounded-card border border-dashed border-line-strong p-4 text-center text-sm text-muted">
                  <p>{c.hidden(name)}</p>
                  <Button variant="ghost" size="sm" aria-label={c.undoFor(name)} disabled={feedback.isPending} onClick={() => change(product.id, false)}>{c.undo}</Button>
                </div>
              ) : (
                // The product's own link and the image over it; buttons inside the card are not an opening.
                <div className="h-full" onClickCapture={(event) => {
                  const link = (event.target as HTMLElement).closest("a");
                  if (countable && link?.getAttribute("href")?.startsWith("/products/")) countUse({ type: "CLICK", contextId, productId: product.id });
                }}>
                  <ProductCard
                    product={product}
                    footer={
                      <>
                        {isOwned ? <Badge tone="success" size="sm" className="w-fit">{c.owned}</Badge> : null}
                        {reasons[0] ? <p className="text-xs text-muted">{text(reasons[0], "text")}</p> : null}
                        {canHide && !OWN_LISTS.has(data.section) ? (
                          <Button variant="ghost" size="sm" className="w-fit" aria-label={c.notInterestedIn(name)} disabled={feedback.isPending} onClick={() => change(product.id, true)}>
                            <EyeOff aria-hidden="true" />
                            {c.notInterested}
                          </Button>
                        ) : null}
                      </>
                    }
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p role="alert" className={cn("text-sm text-danger", !feedback.isError && "hidden")}>{feedback.isError ? (reasonOf(feedback.error) === "PERSONALIZATION_NOT_ALLOWED" ? c.needsNotice : c.failed) : null}</p>
    </section>
  );
}
