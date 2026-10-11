"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { updateUserStatus } from "@/services/api/users.api";
import { notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import type { UserStatus } from "@/types/admin";
import { userStatusSchema } from "../schemas/user.schema";
import { describeUserStatusError } from "../utils/user-errors";

export function useUpdateUserStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: UserStatus }) =>
      updateUserStatus(id, userStatusSchema.parse({ status }).status),
    onSuccess: (user) => {
      queryClient.setQueryData(adminKeys.users.detail(user.id), user);
      queryClient.invalidateQueries({ queryKey: adminKeys.users.all });
      queryClient.invalidateQueries({ queryKey: adminKeys.dashboard() });
      notifySuccess(
        user.status === "SUSPENDED"
          ? `${user.fullName} was suspended and signed out of all devices`
          : `${user.fullName} can sign in again`
      );
    },
    onError: (error, { id }) => {
      const info = describeUserStatusError(error);
      if (info.refresh) {
        queryClient.invalidateQueries({ queryKey: adminKeys.users.detail(id) });
        queryClient.invalidateQueries({ queryKey: adminKeys.users.all });
      }
      toast.error(info.message);
    },
  });
}
