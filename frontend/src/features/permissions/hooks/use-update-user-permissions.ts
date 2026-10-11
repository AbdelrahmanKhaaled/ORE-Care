"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { updateUserPermissions } from "@/services/api/permissions.api";
import { notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import { updatePermissionsInputSchema, type UpdatePermissionsInput } from "../schemas/permission.schema";
import { describePermissionSaveError } from "../utils/permission-errors";

export function useUpdateUserPermissions(fullName: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: UpdatePermissionsInput) => {
      const { userId, permissions, expectedVersion } = updatePermissionsInputSchema.parse(input);
      return updateUserPermissions(userId, { permissions, expectedVersion });
    },
    onSuccess: (view) => {
      queryClient.setQueryData(adminKeys.permissions.user(view.userId), view);
      queryClient.invalidateQueries({ queryKey: adminKeys.permissions.user(view.userId) });
      queryClient.invalidateQueries({ queryKey: adminKeys.users.detail(view.userId) });
      queryClient.invalidateQueries({ queryKey: adminKeys.users.all });
      notifySuccess(
        `${fullName} now has ${view.permissions.length} permission${view.permissions.length === 1 ? "" : "s"}`
      );
    },
    onError: (error, { userId }) => {
      const info = describePermissionSaveError(error);
      if (info.refresh) {
        queryClient.invalidateQueries({ queryKey: adminKeys.permissions.user(userId) });
        queryClient.invalidateQueries({ queryKey: adminKeys.users.detail(userId) });
      }
      toast.error(info.message);
    },
  });
}
