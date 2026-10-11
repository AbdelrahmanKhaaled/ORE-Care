"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getUsers, getUserById, type UserListQuery } from "@/services/api/users.api";
import { adminKeys } from "@/lib/query-keys";
import type { PaginatedResult, UserSummary, UserDetail } from "@/types/admin";

export function useUsers(query: UserListQuery) {
  return useQuery<PaginatedResult<UserSummary>>({
    queryKey: adminKeys.users.list(query),
    queryFn: () => getUsers(query),
    placeholderData: keepPreviousData,
    staleTime: 1000 * 30,
  });
}

export function useUserDetail(id: string | null) {
  return useQuery<UserDetail>({
    queryKey: adminKeys.users.detail(id),
    queryFn: () => getUserById(id as string),
    enabled: Boolean(id),
  });
}
