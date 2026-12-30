import { get } from "./client";
import type { AuditLogItem, PaginatedResult } from "@/types/admin";

export interface AuditLogListQuery {
  page?: number;
  limit?: number;
  /** Action, module, entity, actor name or email. */
  search?: string;
  module?: string;
  /** Everything about one part of the dashboard. */
  area?: "SKIN_INTELLIGENCE";
  action?: string;
  /** Acting admin id. */
  actor?: string;
  /** ISO date-time, inclusive. */
  from?: string;
  /** ISO date-time, inclusive. */
  to?: string;
}

export async function getAuditLogs(query?: AuditLogListQuery): Promise<PaginatedResult<AuditLogItem>> {
  return get<PaginatedResult<AuditLogItem>>("/admin/audit-logs", query as Record<string, unknown>);
}

export async function getAuditLog(id: string): Promise<AuditLogItem> {
  return get<AuditLogItem>(`/admin/audit-logs/${id}`);
}
