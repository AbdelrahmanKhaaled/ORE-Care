"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getShippingSettings, updateShippingSettings, type ShippingSettingsInput } from "@/services/api/settings.api";
import { notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import type { ShippingSettings } from "@/types/admin";

export function useShippingSettings() {
  return useQuery<ShippingSettings>({
    queryKey: adminKeys.settings.shipping(),
    queryFn: getShippingSettings,
  });
}

/** Errors are handled by the form (field messages / banner). */
export function useUpdateShippingSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ShippingSettingsInput) => updateShippingSettings(input),
    onSuccess: (settings) => {
      queryClient.setQueryData(adminKeys.settings.shipping(), settings);
      notifySuccess("Shipping settings saved. New orders use them right away.");
    },
  });
}
