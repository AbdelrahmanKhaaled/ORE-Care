export type { AuditActor, AuditJson, AuditLogItem } from "@/types/admin";

/** Filter form state; empty strings mean "any". Dates are `YYYY-MM-DD` in UTC. */
export interface AuditFilterValues {
  search: string;
  module: string;
  action: string;
  actor: string;
  from: string;
  to: string;
}

/** Name shown on the actor chip; the filter itself only carries the id. */
export interface ActorFilterLabel {
  id: string;
  fullName: string;
}

export interface AuditChange {
  key: string;
  before: unknown;
  after: unknown;
  changed: boolean;
}
