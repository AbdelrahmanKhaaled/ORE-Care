"use client";

import { CheckIcon, MinusIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PermissionModuleGroup } from "@/types/admin";

const linkButton =
  "rounded-md px-2 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40";

/** Module cards with a checkbox per action; `locked` shows every permission granted and read-only. */
export function AdminPermissionGrid({
  catalog,
  selected,
  locked,
  disabled,
  onChange,
}: {
  catalog: PermissionModuleGroup[];
  selected: ReadonlySet<string>;
  locked: boolean;
  disabled?: boolean;
  onChange: (next: Set<string>) => void;
}) {
  function setCodes(codes: string[], checked: boolean) {
    const next = new Set(selected);
    for (const code of codes) {
      if (checked) next.add(code);
      else next.delete(code);
    }
    onChange(next);
  }

  return (
    <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
      {catalog.map((group) => {
        const codes = group.permissions.map((p) => p.code);
        const count = locked ? codes.length : codes.filter((code) => selected.has(code)).length;
        const all = count === codes.length;
        const headingId = `admin-perm-module-${group.code}`;
        return (
          <section
            key={group.code}
            aria-labelledby={headingId}
            className={cn(
              "flex flex-col rounded-xl border bg-card p-4 transition-colors",
              count > 0 ? "border-primary/40" : "border-border"
            )}
          >
            <header className="flex items-start justify-between gap-2">
              <h3 id={headingId} className="text-xs font-bold uppercase tracking-wide text-foreground">
                {group.module}{" "}
                <span className="font-semibold text-muted-foreground">
                  ({codes.length} {codes.length === 1 ? "ACTION" : "ACTIONS"})
                </span>
              </h3>
              {!locked ? (
                <button
                  type="button"
                  className={cn(linkButton, "shrink-0 text-primary hover:bg-primary/10")}
                  disabled={disabled}
                  onClick={() => setCodes(codes, !all)}
                  aria-label={`${all ? "Clear" : "Select"} all ${group.module} permissions`}
                >
                  {all ? "Clear" : "Select all"}
                </button>
              ) : null}
            </header>

            <ul className="mt-3 flex flex-col gap-2.5">
              {group.permissions.map((permission) => {
                const checked = locked || selected.has(permission.code);
                const id = `admin-perm-${permission.code}`;
                return (
                  <li key={permission.code}>
                    <label
                      htmlFor={id}
                      title={permission.description ?? undefined}
                      className={cn(
                        "flex items-center gap-2.5 text-xs text-foreground",
                        locked || disabled ? "cursor-not-allowed" : "cursor-pointer"
                      )}
                    >
                      <input
                        id={id}
                        type="checkbox"
                        className="peer sr-only"
                        checked={checked}
                        disabled={locked || disabled}
                        onChange={(e) => setCodes([permission.code], e.target.checked)}
                      />
                      <span
                        aria-hidden="true"
                        className={cn(
                          "flex size-4 shrink-0 items-center justify-center rounded border transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ring",
                          checked ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card",
                          locked && "opacity-70"
                        )}
                      >
                        {checked ? <CheckIcon className="size-3" strokeWidth={3} /> : null}
                      </span>
                      <span className="min-w-0">{permission.name}</span>
                    </label>
                  </li>
                );
              })}
            </ul>

            {!locked && count > 0 && !all ? (
              <p className="mt-3 flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                <MinusIcon className="size-3" aria-hidden="true" />
                {count} of {codes.length} selected
              </p>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}
