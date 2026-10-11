"use client";

import { MinusCircleIcon, PlusCircleIcon, ShieldCheckIcon } from "lucide-react";
import { ModalDialog } from "@/design-system/components/modals";
import { BrandButton } from "@/design-system/components/buttons";
import type { PermissionChanges } from "../types/permission.types";

function ChangeList({
  title,
  codes,
  names,
  tone,
}: {
  title: string;
  codes: string[];
  names: Map<string, { name: string; module: string }>;
  tone: "add" | "remove";
}) {
  if (codes.length === 0) return null;
  const Icon = tone === "add" ? PlusCircleIcon : MinusCircleIcon;
  return (
    <section className="flex flex-col gap-1.5">
      <h3
        className={
          tone === "add"
            ? "flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400"
            : "flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400"
        }
      >
        <Icon className="size-3.5" aria-hidden="true" />
        {title} ({codes.length})
      </h3>
      <ul className="flex flex-col gap-1 rounded-lg bg-muted/40 p-2.5 text-xs">
        {codes.map((code) => {
          const info = names.get(code);
          return (
            <li key={code} className="flex items-center justify-between gap-3">
              <span className="truncate font-medium text-foreground">{info?.name ?? code}</span>
              <span className="shrink-0 text-[11px] text-muted-foreground">{info?.module}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function PermissionsSaveDialog({
  fullName,
  changes,
  names,
  totalSelected,
  isSaving,
  onConfirm,
  onClose,
}: {
  fullName: string;
  changes: PermissionChanges;
  names: Map<string, { name: string; module: string }>;
  totalSelected: number;
  isSaving: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  function close() {
    if (!isSaving) onClose();
  }

  return (
    <ModalDialog
      isOpen
      onClose={close}
      title="Save permission changes?"
      description={`${fullName} will have ${totalSelected} permission${totalSelected === 1 ? "" : "s"} after saving.`}
      footer={
        <>
          <BrandButton variant="outline" size="sm" onClick={close} disabled={isSaving}>
            Keep editing
          </BrandButton>
          <BrandButton
            size="sm"
            onClick={onConfirm}
            isLoading={isSaving}
            leftIcon={<ShieldCheckIcon className="size-3.5" />}
            autoFocus
          >
            Save permissions
          </BrandButton>
        </>
      }
    >
      <div className="flex max-h-[50vh] flex-col gap-4 overflow-y-auto">
        <ChangeList title="Granting" codes={changes.added} names={names} tone="add" />
        <ChangeList title="Revoking" codes={changes.removed} names={names} tone="remove" />
        <p className="rounded-lg bg-primary/5 p-3 text-xs leading-relaxed text-foreground/80">
          Changes apply to {fullName}&apos;s next request — no sign-out needed. Every change is recorded in the audit log.
        </p>
      </div>
    </ModalDialog>
  );
}
