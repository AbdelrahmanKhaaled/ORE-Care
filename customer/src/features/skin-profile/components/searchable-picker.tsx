"use client";

import { Plus, Search } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

const DEBOUNCE_MS = 300;

/** The typed text, and the settled text to search for. */
export function useSearchTerm() {
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return { text, setText, term: text.trim().length < 2 ? "" : term };
}

interface PickerProps {
  search: ReturnType<typeof useSearchTerm>;
  label: string;
  hint: string;
  resultsLabel: string;
  emptyText: string;
  errorText: string;
  results: { id: string; name: string; detail?: string | null }[] | undefined;
  loading: boolean;
  failed: boolean;
  addLabel: (name: string) => string;
  onAdd: (id: string) => void;
  disabled?: boolean;
}

/** A search box with a list of buttons that add a result. */
export function SearchablePicker({ search, label, hint, resultsLabel, emptyText, errorText, results, loading, failed, addLabel, onAdd, disabled }: PickerProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-semibold text-ink">
        {label}
      </label>
      <Input
        id={id}
        type="search"
        autoComplete="off"
        maxLength={100}
        value={search.text}
        onChange={(event) => search.setText(event.target.value)}
        onKeyDown={(event) => {
          // Enter must not submit the questionnaire around this field.
          if (event.key === "Enter") event.preventDefault();
        }}
        aria-describedby={`${id}-hint`}
        leading={<Search aria-hidden="true" />}
        trailing={loading ? <Spinner /> : null}
      />
      <p id={`${id}-hint`} className="text-xs text-muted">
        {hint}
      </p>
      <div role="status" className="text-sm text-muted">
        {failed ? errorText : results?.length === 0 ? emptyText : null}
      </div>
      {results && results.length > 0 ? (
        <ul aria-label={resultsLabel} className="flex max-h-72 flex-col gap-1.5 overflow-y-auto">
          {results.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                disabled={disabled}
                aria-label={addLabel(item.name)}
                onClick={() => onAdd(item.id)}
                className="flex min-h-12 w-full items-center gap-3 rounded-card border border-line bg-surface px-4 py-2 text-start text-sm transition-colors hover:border-brand-300 focus-visible:outline-2 focus-visible:outline-brand-500 disabled:opacity-55"
              >
                <Plus aria-hidden="true" className="size-4 shrink-0 text-brand-600" />
                <span className="flex min-w-0 flex-col">
                  <span className="font-semibold break-words text-ink">{item.name}</span>
                  {item.detail ? <span className="text-xs text-muted">{item.detail}</span> : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
