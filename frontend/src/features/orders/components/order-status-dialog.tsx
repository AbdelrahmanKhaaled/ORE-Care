"use client";

import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangleIcon, ArrowRightIcon } from "lucide-react";
import { ModalDialog } from "@/design-system/components/modals";
import { BrandButton } from "@/design-system/components/buttons";
import { OrderStatusBadge } from "@/design-system/components/badges";
import { FormField, describedBy, fieldClass } from "@/components/shared/form-fields";
import { applyApiFieldErrors } from "@/lib/form-errors";
import { apiErrorReason } from "@/types/api-error";
import { cn } from "@/lib/utils";
import type { OrderStatus } from "@/types/admin";
import { useUpdateOrderStatus } from "../hooks/use-update-order-status";
import { ORDER_NOTE_MAX, orderStatusNoteSchema, type OrderStatusNoteValues } from "../schemas/order.schema";
import type { OrderStatusAction } from "../types/order.types";

interface OrderStatusDialogProps {
  order: { id: string; orderNumber: string; status: OrderStatus };
  action: OrderStatusAction;
  onClose: () => void;
  onUpdated?: () => void;
  /** The API refused the move because INBUCO ERP has not approved the order (stale local state). */
  onErpApprovalRequired?: () => void;
}

export function OrderStatusDialog({ order, action, onClose, onUpdated, onErpApprovalRequired }: OrderStatusDialogProps) {
  const mutation = useUpdateOrderStatus();
  const isCancel = action.target === "CANCELLED";
  const noteId = `order-status-note-${order.id}`;

  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors },
  } = useForm<OrderStatusNoteValues>({
    resolver: zodResolver(orderStatusNoteSchema),
    defaultValues: { note: "" },
  });
  const noteLength = useWatch({ control, name: "note" })?.length ?? 0;

  function close() {
    if (!mutation.isPending) onClose();
  }

  const onSubmit = handleSubmit((values) => {
    mutation.mutate(
      { id: order.id, input: { status: action.target, note: values.note || undefined } },
      {
        onSuccess: () => {
          onUpdated?.();
          onClose();
        },
        onError: (error) => {
          if (apiErrorReason(error) === "ERP_ORDER_APPROVAL_REQUIRED" && onErpApprovalRequired) {
            onErpApprovalRequired();
            return;
          }
          applyApiFieldErrors(error, setError, ["note"]);
        },
      }
    );
  });

  const noteHint = isCancel
    ? "Saved as the cancellation reason. Shown in the customer's order tracking and sent in their notification."
    : "Optional. Shown in the customer's order tracking and sent in their notification.";

  return (
    <ModalDialog
      isOpen
      onClose={close}
      title={action.confirmTitle}
      description={`Order ${order.orderNumber}`}
      footer={
        <>
          <BrandButton variant="outline" size="sm" onClick={close} disabled={mutation.isPending}>
            Keep as is
          </BrandButton>
          <BrandButton
            type="submit"
            form={`${noteId}-form`}
            variant={action.tone === "danger" ? "destructive" : action.tone}
            size="sm"
            isLoading={mutation.isPending}
          >
            {action.confirmLabel}
          </BrandButton>
        </>
      }
    >
      <form id={`${noteId}-form`} onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/40 p-3">
          <OrderStatusBadge status={order.status} />
          <ArrowRightIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
          <OrderStatusBadge status={action.target} />
        </div>

        <p
          className={cn(
            "flex items-start gap-2 rounded-lg p-3 text-xs leading-relaxed",
            isCancel
              ? "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
              : "bg-primary/5 text-foreground/80"
          )}
        >
          {isCancel ? <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> : null}
          {action.confirmDescription}
        </p>

        <FormField id={noteId} label={isCancel ? "Cancellation reason" : "Note (visible to the customer)"} hint={noteHint} error={errors.note?.message}>
          <textarea
            {...register("note")}
            {...describedBy(noteId, errors.note?.message, noteHint)}
            rows={3}
            placeholder={isCancel ? "e.g. Customer asked to cancel by phone" : "e.g. Courier picked up at 3 PM"}
            className={cn(fieldClass, "resize-none")}
          />
        </FormField>
        <span
          className={cn(
            "-mt-3 self-end text-[10px] tabular-nums text-muted-foreground",
            noteLength > ORDER_NOTE_MAX && "font-semibold text-destructive"
          )}
        >
          {noteLength}/{ORDER_NOTE_MAX}
        </span>
      </form>
    </ModalDialog>
  );
}
