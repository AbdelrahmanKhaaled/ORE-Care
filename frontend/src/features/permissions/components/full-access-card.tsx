"use client";

import { CrownIcon, ShieldCheckIcon } from "lucide-react";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { Skeleton } from "@/components/ui/skeleton";
import { usePermissionCatalog } from "../hooks/use-permissions";
import { sortModules } from "../utils/permission-catalog";

export function FullAccessCard() {
  const { data: catalog, isPending } = usePermissionCatalog();
  const modules = catalog ? sortModules(catalog) : [];
  const total = modules.reduce((sum, group) => sum + group.permissions.length, 0);

  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading icon={ShieldCheckIcon} title="Permissions" description="What this account can do in the admin dashboard" />

      <div className="flex items-start gap-3 rounded-xl bg-gradient-to-br from-primary/10 via-primary/5 to-[#8B5CF6]/10 p-4 ring-1 ring-primary/15">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm" aria-hidden="true">
          <CrownIcon className="size-5" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-bold text-foreground">Full Access</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            All permissions are automatically granted. Super admin access can&apos;t be limited or removed.
          </p>
        </div>
      </div>

      {isPending ? (
        <div className="flex flex-wrap gap-2" aria-busy="true" aria-label="Loading permission modules">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-6 w-24 rounded-full" />
          ))}
        </div>
      ) : modules.length > 0 ? (
        <div className="flex flex-col gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Includes all {total} permissions across {modules.length} modules
          </p>
          <ul className="flex flex-wrap gap-1.5">
            {modules.map((group) => (
              <li
                key={group.code}
                className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-foreground"
              >
                {group.module}
                <span className="tabular-nums text-muted-foreground">· {group.permissions.length}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </SurfaceCard>
  );
}
