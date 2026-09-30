"use client";

import { HistoryIcon } from "lucide-react";
import { SlideOver } from "@/design-system/components/modals";
import { BrandButton } from "@/design-system/components/buttons";
import { SkeletonList } from "@/components/ui/loading";
import { ApiErrorState, EmptyState } from "@/components/ui/errors";
import { formatDate, formatTime, humanizeEnum } from "@/lib/format";
import { useStockMovements } from "../hooks/use-inventory";

interface MovementsDrawerProps {
  variantId: string | null;
  onClose: () => void;
}

export function MovementsDrawer({ variantId, onClose }: MovementsDrawerProps) {
  const { data, isPending, error, refetch, isFetching } = useStockMovements(variantId);

  if (!variantId) return null;

  const movements = data?.items ?? [];

  return (
    <SlideOver
      isOpen={Boolean(variantId)}
      onClose={onClose}
      title="Stock movement history"
      description="Restocks, order deductions, returns, and manual corrections for this variant."
      footer={
        <BrandButton variant="outline" size="xs" onClick={onClose}>
          Close
        </BrandButton>
      }
    >
      {isPending ? (
        <SkeletonList rows={4} />
      ) : error ? (
        <ApiErrorState
          error={error}
          resource="stock movements"
          onRetry={() => refetch()}
          isRetrying={isFetching}
          compact
        />
      ) : movements.length === 0 ? (
        <EmptyState
          icon={HistoryIcon}
          title="No movements yet"
          description="Stock changes for this variant will appear here."
          compact
        />
      ) : (
        <ol className="space-y-3">
          {movements.map((mov) => (
            <li key={mov.id} className="space-y-1.5 rounded-xl border border-border bg-card p-3.5 text-xs shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-foreground">{humanizeEnum(mov.type)}</span>
                <span
                  className={`font-mono font-bold ${
                    mov.quantityDelta > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400"
                  }`}
                >
                  {mov.quantityDelta > 0 ? `+${mov.quantityDelta}` : mov.quantityDelta} units
                </span>
              </div>
              {mov.note ? <p className="text-[11px] text-muted-foreground">{mov.note}</p> : null}
              <div className="flex items-center justify-between border-t border-border/40 pt-1.5 text-[10px] text-muted-foreground">
                <span>Balance after: {mov.quantityAfter}</span>
                <time dateTime={mov.createdAt}>
                  {formatDate(mov.createdAt)} · {formatTime(mov.createdAt)}
                </time>
              </div>
            </li>
          ))}
        </ol>
      )}
    </SlideOver>
  );
}
