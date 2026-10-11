"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getAuditLog, getAuditLogs, type AuditLogListQuery } from "@/services/api/audit.api";
import { adminKeys } from "@/lib/query-keys";
import type { AuditLogItem, PaginatedResult } from "@/types/admin";

export function useAuditLogs(query: AuditLogListQuery) {
  return useQuery<PaginatedResult<AuditLogItem>>({
    queryKey: adminKeys.audit.list(query),
    queryFn: () => getAuditLogs(query),
    placeholderData: keepPreviousData,
    staleTime: 1000 * 15,
  });
}

/** Full entry for the detail drawer, seeded with the row already loaded in the table. */
export function useAuditLog(id: string | null, initial?: AuditLogItem) {
  return useQuery<AuditLogItem>({
    queryKey: adminKeys.audit.detail(id),
    queryFn: () => getAuditLog(id as string),
    enabled: Boolean(id),
    initialData: initial && initial.id === id ? initial : undefined,
    staleTime: 1000 * 60,
  });
}
