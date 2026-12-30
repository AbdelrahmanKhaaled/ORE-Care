"use client";

import * as React from "react";
import { ChevronDownIcon, ChevronUpIcon, PlusIcon, XIcon } from "lucide-react";
import { ErrorState } from "@/components/ui/errors";
import { fieldClass } from "@/components/shared/form-fields";
import { BrandButton } from "@/design-system/components/buttons";
import { StatusBadge, type StatusBadgeProps } from "@/design-system/components/badges";
import { SearchInput } from "@/design-system/components/inputs";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import { isApiError } from "@/types/api-error";
import type { CompatibilityOutcome, Ingredient, Named, ReviewStatus } from "@/types/product-intelligence";
import { useIngredients, useProductSearch } from "../hooks/use-product-intelligence";
import { useIntelligenceLanguage } from "../language";
import { errorText } from "../utils/state";

const REVIEW_VARIANT: Record<ReviewStatus, NonNullable<StatusBadgeProps["variant"]>> = {
  DRAFT: "draft",
  PENDING_REVIEW: "pending",
  APPROVED: "active",
  NEEDS_REVISION: "suspended",
};
export function ReviewBadge({ status }: { status: ReviewStatus }) {
  const { t } = useIntelligenceLanguage();
  return <StatusBadge variant={REVIEW_VARIANT[status]}>{t.reviewStatus[status]}</StatusBadge>;
}

const OUTCOME_VARIANT: Record<CompatibilityOutcome, NonNullable<StatusBadgeProps["variant"]>> = {
  BLOCK: "suspended",
  WARN: "pending",
  ALLOW: "active",
  UNKNOWN: "draft",
};
export function OutcomeBadge({ outcome, prefix }: { outcome: CompatibilityOutcome; prefix?: string }) {
  const { t } = useIntelligenceLanguage();
  return (
    <StatusBadge variant={OUTCOME_VARIANT[outcome]}>
      {prefix ? `${prefix}: ` : ""}
      {t.outcome[outcome]}
    </StatusBadge>
  );
}

export function ActiveBadge({ isActive }: { isActive: boolean }) {
  const { t } = useIntelligenceLanguage();
  return <StatusBadge variant={isActive ? "active" : "archived"}>{isActive ? t.common.active : t.common.inactive}</StatusBadge>;
}

/** Load failure in the current language. Retrying is only offered when it can help. */
export function LoadError({ error, onRetry, compact }: { error: unknown; onRetry: () => void; compact?: boolean }) {
  const { t, locale } = useIntelligenceLanguage();
  const retryable = !isApiError(error) || error.status === 0 || error.status >= 500;
  return (
    <ErrorState
      title={t.errors.title}
      message={errorText(error, t, locale)}
      compact={compact}
      action={
        retryable ? (
          <BrandButton variant="outline" size="sm" onClick={onRetry}>
            {t.errors.retry}
          </BrandButton>
        ) : null
      }
    />
  );
}

export function FormAlert({ tone = "danger", children }: { tone?: "danger" | "warning" | "info"; children: React.ReactNode }) {
  return (
    <div
      role={tone === "danger" ? "alert" : "note"}
      className={cn(
        "rounded-lg border p-3 text-xs leading-relaxed",
        tone === "danger" && "border-destructive/30 bg-destructive/5 text-destructive",
        tone === "warning" && "border-amber-300/70 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200",
        tone === "info" && "border-border bg-muted/40 text-muted-foreground"
      )}
    >
      {children}
    </div>
  );
}

export function Pager({ page, totalPages, onChange }: { page: number; totalPages: number; onChange: (page: number) => void }) {
  const { t } = useIntelligenceLanguage();
  if (totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-end gap-2 text-xs text-muted-foreground">
      <BrandButton variant="outline" size="xs" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        {t.common.previous}
      </BrandButton>
      <span className="tabular-nums">{t.common.page(page, totalPages)}</span>
      <BrandButton variant="outline" size="xs" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>
        {t.common.next}
      </BrandButton>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Ingredient names: state only holds ids, so the names met on the way are remembered for display.
// -----------------------------------------------------------------------------

export type KnownIngredient = Named & { isAllergen?: boolean; isActive?: boolean };
interface IngredientNames {
  get: (id: string) => KnownIngredient | undefined;
  remember: (items: KnownIngredient[]) => void;
}
const IngredientNamesContext = React.createContext<IngredientNames>({ get: () => undefined, remember: () => undefined });
export const useIngredientNames = () => React.useContext(IngredientNamesContext);

export function IngredientNamesProvider({ initial, children }: { initial?: KnownIngredient[]; children: React.ReactNode }) {
  const [picked, setPicked] = React.useState<Record<string, KnownIngredient>>({});
  const value = React.useMemo<IngredientNames>(
    () => ({
      get: (id) => initial?.find((item) => item.id === id) ?? picked[id],
      remember: (items) => setPicked((current) => ({ ...current, ...Object.fromEntries(items.map((item) => [item.id, item])) })),
    }),
    [initial, picked]
  );
  return <IngredientNamesContext.Provider value={value}>{children}</IngredientNamesContext.Provider>;
}

// -----------------------------------------------------------------------------
// Search-and-add pickers
// -----------------------------------------------------------------------------

function PickerResults<T extends { id: string }>({
  query,
  excluded,
  label,
  onPick,
  empty,
}: {
  query: { data?: { items: T[] }; isPending: boolean; error: unknown; refetch: () => unknown };
  excluded: readonly string[];
  label: (item: T) => React.ReactNode;
  onPick: (item: T) => void;
  empty: string;
}) {
  const { t } = useIntelligenceLanguage();
  if (query.error && !query.data) return <LoadError error={query.error} onRetry={() => query.refetch()} compact />;
  if (query.isPending) return <p className="text-[11px] text-muted-foreground" role="status">{t.common.loading}</p>;
  const items = (query.data?.items ?? []).filter((item) => !excluded.includes(item.id));
  if (items.length === 0) return <p className="text-[11px] text-muted-foreground" role="status">{empty}</p>;
  return (
    <ul className="max-h-52 divide-y divide-border/60 overflow-y-auto rounded-lg border border-border bg-card">
      {items.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            onClick={() => onPick(item)}
            className="flex w-full items-center gap-2 px-3 py-2 text-start text-xs hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
          >
            <PlusIcon className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span className="min-w-0 flex-1">{label(item)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function IngredientPicker({
  excluded,
  onPick,
  allergensOnly = false,
}: {
  excluded: readonly string[];
  onPick: (ingredient: Ingredient) => void;
  allergensOnly?: boolean;
}) {
  const { t, nameOf } = useIntelligenceLanguage();
  const { remember } = useIngredientNames();
  const [search, setSearch] = React.useState("");
  const term = useDebouncedValue(search.trim(), 250);
  const query = useIngredients({ search: term, limit: 20, isActive: true, ...(allergensOnly && { isAllergen: true }) }, term.length > 0);
  const label = allergensOnly ? t.ingredients.searchAllergens : t.ingredients.search;
  return (
    <div className="flex flex-col gap-2">
      <SearchInput value={search} onChange={setSearch} placeholder={label} />
      {term ? (
        <PickerResults
          query={query}
          excluded={excluded}
          empty={t.ingredients.notFound}
          onPick={(ingredient) => {
            remember([ingredient]);
            onPick(ingredient);
            setSearch("");
          }}
          label={(item) => (
            <>
              <span className="font-medium text-foreground">{nameOf(item)}</span>
              {item.aliases.length > 0 ? <span className="ms-1 text-muted-foreground">({item.aliases.slice(0, 3).join(", ")})</span> : null}
            </>
          )}
        />
      ) : null}
    </div>
  );
}

export interface PickedProduct {
  id: string;
  name: string;
  nameAr: string | null;
  nameEn: string | null;
  sku: string | null;
}

export function ProductPicker({ excluded, onPick }: { excluded: readonly string[]; onPick: (product: PickedProduct) => void }) {
  const { t, nameOf } = useIntelligenceLanguage();
  const [search, setSearch] = React.useState("");
  const term = useDebouncedValue(search.trim(), 250);
  const query = useProductSearch(term);
  return (
    <div className="flex flex-col gap-2">
      <SearchInput value={search} onChange={setSearch} placeholder={t.relations.search} />
      {term ? (
        <PickerResults
          query={query}
          excluded={excluded}
          empty={t.common.noResults}
          onPick={({ id, name, nameAr, nameEn, sku }) => {
            onPick({ id, name, nameAr, nameEn, sku });
            setSearch("");
          }}
          label={(item) => (
            <>
              <span className="font-medium text-foreground">{nameOf(item)}</span>
              {item.sku ? <span className="ms-2 font-mono text-[10px] text-muted-foreground">{item.sku}</span> : null}
            </>
          )}
        />
      ) : null}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Small controls
// -----------------------------------------------------------------------------

export function RemoveButton({ name, onClick }: { name: string; onClick: () => void }) {
  const { t } = useIntelligenceLanguage();
  return (
    <button
      type="button"
      aria-label={t.common.removeItem(name)}
      onClick={onClick}
      className="rounded-md p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
    >
      <XIcon className="size-3.5" aria-hidden="true" />
    </button>
  );
}

export function MoveButtons({ name, index, count, onMove }: { name: string; index: number; count: number; onMove: (to: number) => void }) {
  const { t } = useIntelligenceLanguage();
  const button = "rounded p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30";
  return (
    <span className="inline-flex">
      <button type="button" className={button} disabled={index === 0} aria-label={`${t.common.moveUp}: ${name}`} onClick={() => onMove(index - 1)}>
        <ChevronUpIcon className="size-3.5" aria-hidden="true" />
      </button>
      <button type="button" className={button} disabled={index === count - 1} aria-label={`${t.common.moveDown}: ${name}`} onClick={() => onMove(index + 1)}>
        <ChevronDownIcon className="size-3.5" aria-hidden="true" />
      </button>
    </span>
  );
}

export function CheckboxField({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex items-start gap-2 text-xs text-foreground">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 size-4 shrink-0 accent-primary"
      />
      <span>
        {label}
        {hint ? <span className="block text-[11px] text-muted-foreground">{hint}</span> : null}
      </span>
    </label>
  );
}

export function NumberInput({ value, onChange, className, ...props }: Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & { value: number | null; onChange: (value: number | null) => void }) {
  return (
    <input
      {...props}
      type="number"
      inputMode="numeric"
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value === "" ? null : Number(event.target.value))}
      className={cn(fieldClass, className)}
    />
  );
}
