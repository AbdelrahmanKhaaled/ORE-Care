"use client";

import { useQuery } from "@tanstack/react-query";
import { getBranches } from "@/services/api/catalog.api";
import { adminKeys } from "@/lib/query-keys";
import type { AdminBranch } from "@/types/admin";

/** ERP branches (default first, then by name). Branches change only through a sync, so they stay fresh for a while. */
export function useBranches(options: { enabled?: boolean } = {}) {
  return useQuery<AdminBranch[]>({
    queryKey: adminKeys.branches.list(),
    queryFn: getBranches,
    enabled: options.enabled ?? true,
    staleTime: 5 * 60_000,
  });
}

/** Label for branch pickers: "Riyadh Olaya (RY01)". */
export function branchLabel(branch: Pick<AdminBranch, "name" | "code">): string {
  return branch.code ? `${branch.name} (${branch.code})` : branch.name;
}
