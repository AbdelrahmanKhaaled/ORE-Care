"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createAdmin, type CreateAdminInput } from "@/services/api/users.api";
import { notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";

export function useCreateAdmin() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreateAdminInput) => createAdmin(input),
    onSuccess: (admin) => {
      queryClient.invalidateQueries({ queryKey: adminKeys.users.all });
      notifySuccess(
        admin.role === "SUPER_ADMIN"
          ? `${admin.fullName} was added as a super admin`
          : `${admin.fullName} was added as an admin`
      );
    },
  });
}
