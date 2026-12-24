"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { updateOrderStatus, type UpdateOrderStatusInput } from "@/services/api/orders.api";
import { orderStatusLabel } from "@/design-system/components/badges";
import { notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import { describeOrderUpdateError } from "../utils/order-errors";

/** Confirming deducts stock, so inventory and product stock views are refreshed with orders. */
export function useUpdateOrderStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateOrderStatusInput }) => updateOrderStatus(id, input),
    onSuccess: (order) => {
      queryClient.setQueryData(adminKeys.orders.detail(order.id), order);
      queryClient.invalidateQueries({ queryKey: adminKeys.orders.all });
      queryClient.invalidateQueries({ queryKey: adminKeys.dashboard() });
      if (order.status === "CONFIRMED") {
        queryClient.invalidateQueries({ queryKey: adminKeys.inventory.all });
        queryClient.invalidateQueries({ queryKey: adminKeys.products.all });
      }
      notifySuccess(`Order ${order.orderNumber} is now ${orderStatusLabel(order.status).toLowerCase()}`);
    },
    onError: (error, { id }) => {
      const info = describeOrderUpdateError(error);
      if (info.refresh) {
        queryClient.invalidateQueries({ queryKey: adminKeys.orders.detail(id) });
        queryClient.invalidateQueries({ queryKey: adminKeys.orders.all });
      }
      // The ERP gate is explained by its own dialog (see OrderStatusActions), not a toast.
      if (info.kind !== "erpApproval") toast.error(info.message);
    },
  });
}
