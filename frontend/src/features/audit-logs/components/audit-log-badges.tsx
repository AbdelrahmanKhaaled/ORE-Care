"use client";

import { UserAvatar } from "@/features/users/components/user-badges";
import { humanizeEnum } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AuditActor } from "../types/audit-log.types";
import { auditActionLabel, auditActionTone, auditModuleLabel, type AuditTone } from "../utils/audit-log-format";

const TONE_CLASS: Record<AuditTone, string> = {
  created: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300",
  updated: "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300",
  removed: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300",
  neutral: "border-border bg-muted/60 text-foreground/80",
};

export function AuditActionBadge({ action, className }: { action: string; className?: string }) {
  return (
    <span
      title={action}
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold",
        TONE_CLASS[auditActionTone(action)],
        className
      )}
    >
      {auditActionLabel(action)}
    </span>
  );
}

export function AuditModuleBadge({ module }: { module: string }) {
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-md bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
      {auditModuleLabel(module)}
    </span>
  );
}

export function AuditActorLabel({ actor, size = "sm" }: { actor: AuditActor | null; size?: "sm" | "default" }) {
  if (!actor) {
    return <span className="text-xs italic text-muted-foreground">Deleted account</span>;
  }
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <UserAvatar name={actor.fullName} size={size} />
      <span className="flex min-w-0 flex-col">
        <span className="max-w-[180px] truncate font-semibold text-foreground">{actor.fullName}</span>
        <span className="text-[11px] text-muted-foreground">{humanizeEnum(actor.role)}</span>
      </span>
    </span>
  );
}
