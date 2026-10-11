"use client";

import type { ReactNode } from "react";
import { FilterIcon, PanelRightOpenIcon, ScrollTextIcon } from "lucide-react";
import {
  DataTableContainer,
  TableEmptyState,
  TablePagination,
  TableSkeletonRows,
  TableStateRow,
  tableHeadClass,
} from "@/design-system/components/tables";
import { BrandButton } from "@/design-system/components/buttons";
import { formatDate, formatTime } from "@/lib/format";
import type { AuditLogItem } from "../types/audit-log.types";
import { auditEntityLabel, summarizeAuditLog } from "../utils/audit-log-format";
import { AuditActionBadge, AuditActorLabel, AuditModuleBadge } from "./audit-log-badges";

const COLUMN_COUNT = 7;

interface AuditLogsTableProps {
  logs: AuditLogItem[];
  isLoading: boolean;
  isRefreshing?: boolean;
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onOpen: (log: AuditLogItem) => void;
  onFilterActor: (actor: NonNullable<AuditLogItem["actor"]>) => void;
  activeActorId?: string;
  emptyTitle: string;
  emptyDescription: string;
  emptyAction?: ReactNode;
}

export function AuditLogsTable({
  logs,
  isLoading,
  isRefreshing,
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  onOpen,
  onFilterActor,
  activeActorId,
  emptyTitle,
  emptyDescription,
  emptyAction,
}: AuditLogsTableProps) {
  return (
    <DataTableContainer label="Audit logs" isRefreshing={isRefreshing}>
      <table className="w-full min-w-[1080px] text-left text-xs">
        <thead className={tableHeadClass}>
          <tr>
            <th scope="col" className="p-4">Date / time</th>
            <th scope="col" className="p-4">Admin</th>
            <th scope="col" className="p-4">Action</th>
            <th scope="col" className="p-4">Module</th>
            <th scope="col" className="p-4">Entity</th>
            <th scope="col" className="p-4">Details</th>
            <th scope="col" className="p-4 text-right">
              <span className="sr-only">Open</span>
            </th>
          </tr>
        </thead>

        {isLoading ? (
          <TableSkeletonRows cols={COLUMN_COUNT} rows={8} />
        ) : logs.length === 0 ? (
          <TableStateRow colSpan={COLUMN_COUNT}>
            <TableEmptyState icon={ScrollTextIcon} title={emptyTitle} description={emptyDescription} action={emptyAction} />
          </TableStateRow>
        ) : (
          <tbody className="divide-y divide-border/60">
            {logs.map((log, index) => (
              <tr
                key={log.id}
                className="align-top transition-colors animate-in fade-in hover:bg-primary/[0.03]"
                style={{ animationDelay: `${Math.min(index, 10) * 25}ms`, animationFillMode: "backwards" }}
              >
                <td className="whitespace-nowrap p-4 text-muted-foreground">
                  <time dateTime={log.createdAt} className="flex flex-col">
                    <span className="text-foreground/85">{formatDate(log.createdAt)}</span>
                    <span className="text-[11px]">{formatTime(log.createdAt)}</span>
                  </time>
                </td>

                <td className="p-4">
                  <div className="flex items-center gap-1.5">
                    <AuditActorLabel actor={log.actor} />
                    {log.actor && log.actor.id !== activeActorId ? (
                      <button
                        type="button"
                        onClick={() => log.actor && onFilterActor(log.actor)}
                        aria-label={`Show only actions by ${log.actor.fullName}`}
                        title="Show only this admin's actions"
                        className="rounded-md p-1 text-muted-foreground opacity-60 hover:bg-primary/10 hover:text-primary hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <FilterIcon className="size-3" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                </td>

                <td className="p-4">
                  <AuditActionBadge action={log.action} />
                </td>

                <td className="p-4">
                  <AuditModuleBadge module={log.module} />
                </td>

                <td className="whitespace-nowrap p-4 font-mono text-[11px] text-foreground/80" title={log.entityId ?? undefined}>
                  {auditEntityLabel(log)}
                </td>

                <td className="max-w-[320px] p-4 leading-relaxed text-foreground/85">
                  <span className="line-clamp-2">{summarizeAuditLog(log)}</span>
                </td>

                <td className="p-4 text-right">
                  <BrandButton
                    variant="outline"
                    size="xs"
                    onClick={() => onOpen(log)}
                    leftIcon={<PanelRightOpenIcon className="size-3" />}
                    aria-label={`View details of ${log.action} on ${formatDate(log.createdAt)}`}
                  >
                    Details
                  </BrandButton>
                </td>
              </tr>
            ))}
          </tbody>
        )}
      </table>

      {!isLoading && totalItems > 0 && (
        <TablePagination
          currentPage={currentPage}
          totalPages={totalPages}
          totalItems={totalItems}
          pageSize={pageSize}
          onPageChange={onPageChange}
        />
      )}
    </DataTableContainer>
  );
}
