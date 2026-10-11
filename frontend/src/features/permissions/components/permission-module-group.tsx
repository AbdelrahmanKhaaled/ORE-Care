"use client";

import { CheckCheckIcon, XIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PermissionModuleGroup as ModuleGroup } from "../types/permission.types";
import { PermissionToggle } from "./permission-toggle";

const linkButton =
  "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40";

export function PermissionModuleGroup({
  group,
  selected,
  baseline,
  editable,
  disabled,
  onToggle,
  onSetAll,
}: {
  group: ModuleGroup;
  selected: ReadonlySet<string>;
  baseline: ReadonlySet<string>;
  editable: boolean;
  disabled: boolean;
  onToggle: (code: string, checked: boolean) => void;
  onSetAll: (codes: string[], checked: boolean) => void;
}) {
  const codes = group.permissions.map((p) => p.code);
  const selectedCount = codes.filter((code) => selected.has(code)).length;
  const allSelected = selectedCount === codes.length;
  const headingId = `perm-module-${group.code}`;

  return (
    <section aria-labelledby={headingId} className="flex flex-col rounded-xl border border-border bg-card/60">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-3">
        <div className="min-w-0">
          <h3 id={headingId} className="flex items-center gap-2 text-sm font-semibold text-foreground">
            {group.module}
            <span
              className={cn(
                "rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums",
                selectedCount === 0
                  ? "bg-muted text-muted-foreground"
                  : allSelected
                    ? "bg-primary text-primary-foreground"
                    : "bg-primary/10 text-primary"
              )}
            >
              {selectedCount}/{codes.length}
            </span>
          </h3>
          {group.description ? <p className="truncate text-[11px] text-muted-foreground">{group.description}</p> : null}
        </div>
        {editable ? (
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              className={cn(linkButton, "text-primary hover:bg-primary/10")}
              onClick={() => onSetAll(codes, true)}
              disabled={disabled || allSelected}
              aria-label={`Select all ${group.module} permissions`}
            >
              <CheckCheckIcon className="size-3" aria-hidden="true" />
              Select all
            </button>
            <button
              type="button"
              className={cn(linkButton, "text-muted-foreground hover:bg-muted hover:text-foreground")}
              onClick={() => onSetAll(codes, false)}
              disabled={disabled || selectedCount === 0}
              aria-label={`Clear all ${group.module} permissions`}
            >
              <XIcon className="size-3" aria-hidden="true" />
              Clear
            </button>
          </div>
        ) : null}
      </header>

      <ul className="divide-y divide-border/50">
        {group.permissions.map((permission) => {
          const isOn = selected.has(permission.code);
          const changed = isOn !== baseline.has(permission.code);
          const labelId = `perm-${permission.code}-label`;
          const descId = `perm-${permission.code}-desc`;
          return (
            <li
              key={permission.code}
              className={cn(
                "flex items-start justify-between gap-3 px-4 py-3 transition-colors",
                changed && (isOn ? "bg-emerald-50/70 dark:bg-emerald-950/20" : "bg-rose-50/70 dark:bg-rose-950/20")
              )}
            >
              <div className="min-w-0">
                <p id={labelId} className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-foreground">
                  {permission.name}
                  {changed ? (
                    <span
                      className={cn(
                        "rounded px-1 py-px text-[9px] font-bold uppercase tracking-wide",
                        isOn
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300"
                          : "bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300"
                      )}
                    >
                      {isOn ? "Adding" : "Removing"}
                    </span>
                  ) : null}
                </p>
                <p id={descId} className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                  {permission.description ?? "No description"}
                  <span className="ms-1.5 font-mono text-[10px] text-muted-foreground/70">{permission.code}</span>
                </p>
              </div>
              <PermissionToggle
                checked={isOn}
                disabled={!editable || disabled}
                onChange={(checked) => onToggle(permission.code, checked)}
                labelledBy={labelId}
                describedBy={descId}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
