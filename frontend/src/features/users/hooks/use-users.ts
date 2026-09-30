"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getUsers,
  getUserById,
  updateUserStatus,
  type UserListQuery,
} from "@/services/api/users.api";
import { notifyError, notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import type { PaginatedResult, UserSummary, UserDetail, UserStatus } from "@/types/admin";

export function useUsers(query: UserListQuery) {
  return useQuery<PaginatedResult<UserSummary>>({
    queryKey: adminKeys.users.list(query),
    queryFn: () => getUsers(query),
    placeholderData: keepPreviousData,
  });
}

export function useUserDetail(id: string | null) {
  return useQuery<UserDetail>({
    queryKey: adminKeys.users.detail(id),
    queryFn: () => getUserById(id as string),
    enabled: Boolean(id),
  });
}

export function useUpdateUserStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: UserStatus }) => updateUserStatus(id, status),
    onSuccess: (data) => {
      notifySuccess(`User ${data.fullName} is now ${data.status}`);
      queryClient.invalidateQueries({ queryKey: adminKeys.users.all });
      queryClient.invalidateQueries({ queryKey: adminKeys.dashboard() });
    },
    onError: (error) => {
      notifyError(error, "Failed to update user status");
    },
  });
}
