"use client";

import { X } from "lucide-react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { useProducts } from "@/features/catalog/hooks/use-catalog";
import { SearchablePicker, useSearchTerm } from "@/features/skin-profile/components/searchable-picker";
import { useChangeOwnedProduct, useOwnedProducts, useOwnedProductSuggestions } from "@/features/skin-profile/hooks/use-skin-profile";
import { useSkinLanguage } from "@/features/skin-profile/language";

/** Products from the store the customer has at home. Every change is saved at once, separately from the answers. */
export function OwnedProductsEditor() {
  const { t, locale } = useSkinLanguage();
  const owned = useOwnedProducts();
  const suggestions = useOwnedProductSuggestions();
  const change = useChangeOwnedProduct();
  const search = useSearchTerm();
  const found = useProducts({ search: search.term, limit: 10 }, { enabled: search.term.length >= 2 });

  const nameOf = (product: { name: string; nameAr: string | null; nameEn: string | null }) =>
    (locale === "ar" ? product.nameAr : product.nameEn) || product.name;

  if (owned.isError && !owned.data) {
    return (
      <Alert tone="danger" title={t.owned.failed}>
        <button type="button" className="font-semibold underline" onClick={() => void owned.refetch()}>
          {t.retry}
        </button>
      </Alert>
    );
  }
  if (!owned.data) return <Skeleton className="h-24 rounded-card" />;

  const { items, limit } = owned.data;
  const ownedIds = new Set(items.map((item) => item.product.id));
  const full = items.length >= limit;
  const add = (productId: string) => {
    change.mutate({ productId, usage: "IN_USE" });
    search.setText("");
  };

  return (
    <div className="flex flex-col gap-4">
      {change.isError ? <Alert tone="danger">{full ? t.owned.limit(limit) : t.owned.changeFailed}</Alert> : null}
      {items.length === 0 ? (
        <p className="text-sm text-muted">{t.owned.empty}</p>
      ) : (
        <ul aria-label={t.owned.title} className="flex flex-col gap-2">
          {items.map(({ product, usage }) => {
            const name = nameOf(product);
            return (
              <li key={product.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card border border-line bg-surface px-4 py-3">
                <span className="flex min-w-40 flex-1 flex-col">
                  <span className="text-sm font-semibold break-words text-ink">{name}</span>
                  <span className="text-xs text-muted">{[product.brand, product.isAvailable ? null : t.owned.unavailable].filter(Boolean).join(" · ")}</span>
                </span>
                <Checkbox
                  id={`owned-${product.id}`}
                  label={t.owned.inUse}
                  aria-label={t.owned.usageOf(name)}
                  checked={usage === "IN_USE"}
                  disabled={change.isPending}
                  onChange={(event) => change.mutate({ productId: product.id, usage: event.target.checked ? "IN_USE" : "NOT_IN_USE" })}
                />
                <Button variant="ghost" size="icon-sm" aria-label={t.owned.remove(name)} disabled={change.isPending} onClick={() => change.mutate({ productId: product.id, usage: null })}>
                  <X aria-hidden="true" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {full ? (
        <p className="text-sm text-muted">{t.owned.limit(limit)}</p>
      ) : (
        <>
          {suggestions.data && suggestions.data.length > 0 ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-semibold text-ink">{t.owned.suggestions}</p>
              <ul className="flex flex-wrap gap-2">
                {suggestions.data.map((product) => (
                  <li key={product.id}>
                    <Button variant="outline" size="sm" className="h-auto min-h-9 py-1.5 whitespace-normal" aria-label={t.owned.add(nameOf(product))} disabled={change.isPending} onClick={() => add(product.id)}>
                      + {nameOf(product)}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <SearchablePicker
            search={search}
            label={t.owned.search}
            hint={t.owned.searchHint}
            resultsLabel={t.owned.results}
            emptyText={t.owned.noResults}
            errorText={t.owned.failed}
            results={search.term ? found.data?.items.filter((p) => !ownedIds.has(p.id)).map((p) => ({ id: p.id, name: nameOf(p), detail: p.brand?.name })) : undefined}
            loading={search.term !== "" && found.isFetching}
            failed={found.isError}
            addLabel={t.owned.add}
            onAdd={add}
            disabled={change.isPending}
          />
        </>
      )}
    </div>
  );
}
