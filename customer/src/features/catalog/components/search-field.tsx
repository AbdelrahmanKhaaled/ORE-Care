"use client";

import { Search, X } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { Input } from "@/components/ui/input";
import { SEARCH_MAX_LENGTH } from "@/features/catalog/lib/product-filters";
import { cn } from "@/lib/utils";

interface SearchFieldProps {
  /** The committed term (usually from the URL). */
  value: string;
  onSearch: (term: string) => void;
  label: string;
  placeholder: string;
  /** Commit while typing after this pause; `null` commits only on Enter. */
  debounceMs?: number | null;
  className?: string;
}

/** The app's rounded search bar. Keeps its own draft so typing stays responsive while the URL catches up. */
export function SearchField({ value, onSearch, label, placeholder, debounceMs = 400, className }: SearchFieldProps) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  const [committed, setCommitted] = useState(value);

  // Follow external changes (Back button, "clear filters") without clobbering a trailing space mid-typing.
  if (value !== committed) {
    setCommitted(value);
    if (value !== draft.trim()) setDraft(value);
  }

  useEffect(() => {
    if (debounceMs === null || draft.trim() === value) return;
    const timer = setTimeout(() => onSearch(draft.trim()), debounceMs);
    return () => clearTimeout(timer);
  }, [draft, value, debounceMs, onSearch]);

  return (
    <form
      role="search"
      className={cn("w-full", className)}
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(draft.trim());
      }}
    >
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Input
        id={id}
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        maxLength={SEARCH_MAX_LENGTH}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        placeholder={placeholder}
        containerClassName="rounded-full pl-5 pr-2"
        className="[&::-webkit-search-cancel-button]:hidden"
        leading={<Search aria-hidden="true" />}
        trailing={
          draft ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setDraft("");
                onSearch("");
              }}
              className="flex size-9 items-center justify-center rounded-full text-muted transition-colors hover:bg-lavender hover:text-brand-700 [&_svg]:size-4"
            >
              <X aria-hidden="true" />
            </button>
          ) : null
        }
      />
    </form>
  );
}
