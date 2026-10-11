"use client";

import * as React from "react";
import { AlertTriangleIcon, LockIcon, RotateCcwIcon, ShieldCheckIcon, ShieldOffIcon } from "lucide-react";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { BrandButton } from "@/design-system/components/buttons";
import { ApiErrorState, EmptyState } from "@/components/ui/errors";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { usePermissionCatalog, useUserPermissions } from "../hooks/use-permissions";
import { useUpdateUserPermissions } from "../hooks/use-update-user-permissions";
import { permissionSelectionSchema } from "../schemas/permission.schema";
import type { AdminPermissionView, PermissionModuleGroup as ModuleGroup } from "../types/permission.types";
import { catalogCodes, diffPermissions, hasChanges, permissionNames, sortModules } from "../utils/permission-catalog";
import { PermissionModuleGroup } from "./permission-module-group";
import { PermissionsSaveDialog } from "./permissions-save-dialog";

interface Draft {
  /** Server version the edits started from; sent as `expectedVersion`. */
  version: string;
  codes: Set<string>;
}

function PanelSkeleton() {
  return (
    <div className="grid gap-4 lg:grid-cols-2" aria-busy="true" aria-label="Loading permissions">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="space-y-3 rounded-xl border border-border p-4">
          <Skeleton className="h-4 w-28" />
          {Array.from({ length: 3 }, (_, row) => (
            <div key={row} className="flex items-center justify-between gap-3">
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-3 w-32" />
                <Skeleton className="h-3 w-48" />
              </div>
              <Skeleton className="h-5 w-9 rounded-full" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function PermissionsPanel({
  userId,
  fullName,
  editable,
  readOnlyReason,
}: {
  userId: string;
  fullName: string;
  editable: boolean;
  readOnlyReason?: string;
}) {
  const catalogQuery = usePermissionCatalog();
  const userQuery = useUserPermissions(userId);
  const error = catalogQuery.error ?? userQuery.error;
  const isPending = catalogQuery.isPending || userQuery.isPending;

  function retry() {
    if (catalogQuery.error) catalogQuery.refetch();
    if (userQuery.error) userQuery.refetch();
  }

  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading
        icon={ShieldCheckIcon}
        title="Permissions"
        description={editable ? "Choose what this admin can see and change" : "What this admin can see and change"}
        action={
          !editable && readOnlyReason ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
              <LockIcon className="size-3" aria-hidden="true" />
              Read only
            </span>
          ) : null
        }
      />

      {isPending ? (
        <PanelSkeleton />
      ) : error && !(catalogQuery.data && userQuery.data) ? (
        <ApiErrorState
          error={error}
          resource="permissions"
          onRetry={retry}
          isRetrying={catalogQuery.isFetching || userQuery.isFetching}
          compact
        />
      ) : catalogQuery.data && userQuery.data ? (
        catalogQuery.data.length === 0 ? (
          <EmptyState
            compact
            icon={ShieldOffIcon}
            title="No permissions are defined"
            description="The permission catalog is empty. Run the database seed to load it."
          />
        ) : (
          <PermissionsEditor
            catalog={catalogQuery.data}
            view={userQuery.data}
            fullName={fullName}
            editable={editable}
            readOnlyReason={readOnlyReason}
            isRefreshing={userQuery.isFetching}
            onReload={() => userQuery.refetch()}
          />
        )
      ) : null}
    </SurfaceCard>
  );
}

function PermissionsEditor({
  catalog,
  view,
  fullName,
  editable,
  readOnlyReason,
  isRefreshing,
  onReload,
}: {
  catalog: ModuleGroup[];
  view: AdminPermissionView;
  fullName: string;
  editable: boolean;
  readOnlyReason?: string;
  isRefreshing: boolean;
  onReload: () => void;
}) {
  const modules = React.useMemo(() => sortModules(catalog), [catalog]);
  const known = React.useMemo(() => catalogCodes(catalog), [catalog]);
  const names = React.useMemo(() => permissionNames(catalog), [catalog]);
  const baseline = React.useMemo(() => new Set(view.permissions.map((p) => p.code)), [view]);

  const [draft, setDraft] = React.useState<Draft | null>(null);
  const [confirming, setConfirming] = React.useState(false);
  const mutation = useUpdateUserPermissions(fullName);

  const selected = draft?.codes ?? baseline;
  const changes = diffPermissions(baseline, selected);
  const isDirty = draft !== null && hasChanges(changes);
  const isStale = draft !== null && draft.version !== view.version;
  const selection = permissionSelectionSchema(known).safeParse([...selected]);
  const disabled = !editable || mutation.isPending;

  React.useEffect(() => {
    if (!isDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  function update(mutate: (codes: Set<string>) => void) {
    setDraft((prev) => {
      const codes = new Set(prev?.codes ?? baseline);
      mutate(codes);
      return { version: prev?.version ?? view.version, codes };
    });
  }

  function save() {
    if (!draft || !selection.success) return;
    mutation.mutate(
      { userId: view.userId, permissions: selection.data, expectedVersion: draft.version },
      {
        onSuccess: () => setDraft(null),
        onSettled: () => setConfirming(false),
      }
    );
  }

  const total = known.size;

  return (
    <div className="flex flex-col gap-4">
      {!editable && readOnlyReason ? (
        <p className="flex items-center gap-2 rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
          <LockIcon className="size-3.5 shrink-0" aria-hidden="true" />
          {readOnlyReason}
        </p>
      ) : null}

      {isStale ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-lg border border-amber-300/70 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="flex items-start gap-2">
            <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            These permissions were changed elsewhere since you started editing. Discard your edits, or keep them and review against the latest permissions.
          </p>
          <div className="flex shrink-0 gap-2">
            <BrandButton variant="outline" size="xs" onClick={() => setDraft(null)}>
              Discard my edits
            </BrandButton>
            <BrandButton
              variant="primary"
              size="xs"
              onClick={() => setDraft((prev) => (prev ? { version: view.version, codes: prev.codes } : prev))}
            >
              Keep my edits
            </BrandButton>
          </div>
        </div>
      ) : null}

      {view.permissions.length === 0 && !draft ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
          {fullName} has no permissions yet and can sign in but not open any admin page.
          {editable ? " Turn on the permissions they need below." : ""}
        </p>
      ) : null}

      <div className={cn("grid gap-4 transition-opacity lg:grid-cols-2", isRefreshing && !draft && "opacity-70")}>
        {modules.map((group) => (
          <PermissionModuleGroup
            key={group.code}
            group={group}
            selected={selected}
            baseline={baseline}
            editable={editable}
            disabled={disabled}
            onToggle={(code, checked) => update((codes) => (checked ? codes.add(code) : codes.delete(code)))}
            onSetAll={(groupCodes, checked) =>
              update((codes) => groupCodes.forEach((code) => (checked ? codes.add(code) : codes.delete(code))))
            }
          />
        ))}
      </div>

      <div
        className={cn(
          "sticky bottom-3 z-10 flex flex-col gap-3 rounded-xl border bg-card/95 p-3 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between",
          isDirty ? "border-primary/40" : "border-border"
        )}
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" aria-live="polite">
          <span className="font-semibold tabular-nums text-foreground">
            {selected.size} of {total} selected
          </span>
          {isDirty ? (
            <span className="flex items-center gap-2 text-muted-foreground">
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                Unsaved changes
              </span>
              {changes.added.length > 0 ? <span className="text-emerald-700 dark:text-emerald-400">+{changes.added.length}</span> : null}
              {changes.removed.length > 0 ? <span className="text-rose-700 dark:text-rose-400">−{changes.removed.length}</span> : null}
            </span>
          ) : (
            <span className="text-muted-foreground">{editable ? "All changes saved" : "Read only"}</span>
          )}
          {!selection.success ? (
            <span role="alert" className="font-medium text-destructive">
              {selection.error.issues[0]?.message}
            </span>
          ) : null}
        </div>

        {editable ? (
          <div className="flex gap-2">
            <BrandButton
              variant="ghost"
              size="sm"
              onClick={() => {
                setDraft(null);
                onReload();
              }}
              disabled={!draft || mutation.isPending}
              leftIcon={<RotateCcwIcon className="size-3.5" />}
            >
              Discard
            </BrandButton>
            <BrandButton
              size="sm"
              onClick={() => setConfirming(true)}
              disabled={!isDirty || isStale || !selection.success || mutation.isPending}
              isLoading={mutation.isPending}
              leftIcon={<ShieldCheckIcon className="size-3.5" />}
            >
              Save changes
            </BrandButton>
          </div>
        ) : null}
      </div>

      {confirming ? (
        <PermissionsSaveDialog
          fullName={fullName}
          changes={changes}
          names={names}
          totalSelected={selected.size}
          isSaving={mutation.isPending}
          onConfirm={save}
          onClose={() => setConfirming(false)}
        />
      ) : null}
    </div>
  );
}
