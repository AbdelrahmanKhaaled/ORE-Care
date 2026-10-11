"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query";

import { NOTIFICATIONS_PAGE_SIZE } from "@/features/notifications/lib/notifications";
import { queryKeys } from "@/lib/query-keys";
import {
  getUnreadNotificationCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/services/notifications.service";
import { useAuthStore } from "@/stores/auth.store";
import type { CustomerNotification, NotificationFilter, NotificationPage } from "@/types/notification";

function useAuthenticated() {
  return useAuthStore((state) => state.status === "authenticated");
}

/** One page of the customer's notifications, newest first; the previous page stays visible while the next loads. */
export function useNotifications(filter: NotificationFilter, page: number) {
  const authenticated = useAuthenticated();
  return useQuery({
    queryKey: queryKeys.customer.notificationList(filter, page),
    queryFn: () => listNotifications({ page, limit: NOTIFICATIONS_PAGE_SIZE, filter }),
    enabled: authenticated,
    placeholderData: keepPreviousData,
  });
}

export function useUnreadNotificationCount() {
  const authenticated = useAuthenticated();
  return useQuery({
    queryKey: queryKeys.customer.unreadNotifications(),
    queryFn: getUnreadNotificationCount,
    enabled: authenticated,
  });
}

interface Snapshot {
  lists: [QueryKey, NotificationPage | undefined][];
  unread: number | undefined;
}

/** Marks matching notifications read in every cached page and lowers the unread count; returns what to restore on failure. */
async function markCachedAsRead(client: QueryClient, matches: (item: CustomerNotification) => boolean): Promise<Snapshot> {
  await client.cancelQueries({ queryKey: queryKeys.customer.notifications() });
  const lists = client.getQueriesData<NotificationPage>({ queryKey: queryKeys.customer.notificationLists() });
  const unread = client.getQueryData<number>(queryKeys.customer.unreadNotifications());
  const readAt = new Date().toISOString();

  let marked = 0;
  const seen = new Set<string>();
  for (const [key, page] of lists) {
    if (!page) continue;
    client.setQueryData<NotificationPage>(key, {
      ...page,
      items: page.items.map((item) => {
        if (item.isRead || !matches(item)) return item;
        if (!seen.has(item.id)) {
          seen.add(item.id);
          marked += 1;
        }
        return { ...item, isRead: true, readAt };
      }),
    });
  }
  if (unread !== undefined) client.setQueryData(queryKeys.customer.unreadNotifications(), Math.max(0, unread - marked));
  return { lists, unread };
}

function restore(client: QueryClient, snapshot: Snapshot | undefined) {
  if (!snapshot) return;
  for (const [key, page] of snapshot.lists) client.setQueryData(key, page);
  client.setQueryData(queryKeys.customer.unreadNotifications(), snapshot.unread);
}

/** `PATCH /notifications/:id/read`, shown at once and confirmed by refreshing the lists and unread count. */
export function useMarkNotificationRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onMutate: (id) => markCachedAsRead(client, (item) => item.id === id),
    onError: (_error, _id, snapshot) => restore(client, snapshot),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.customer.notifications() }),
  });
}

/** `PATCH /notifications/read-all` */
export function useMarkAllNotificationsRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => markAllNotificationsRead(),
    onMutate: async () => {
      const snapshot = await markCachedAsRead(client, () => true);
      client.setQueryData(queryKeys.customer.unreadNotifications(), snapshot.unread === undefined ? undefined : 0);
      return snapshot;
    },
    onError: (_error, _input, snapshot) => restore(client, snapshot),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.customer.notifications() }),
  });
}
