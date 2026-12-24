"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { io } from "socket.io-client";
import { toast } from "sonner";

import { notificationHref } from "@/features/notifications/lib/notifications";
import { publicEnv } from "@/lib/env";
import { queryKeys } from "@/lib/query-keys";
import { refreshAccessToken } from "@/services/api";
import { useAuthStore } from "@/stores/auth.store";
import type { CustomerNotification } from "@/types/notification";

/** Events pushed by the backend `RealtimeGateway` to the signed-in customer's room. */
export const REALTIME_EVENTS = {
  notificationNew: "notification:new",
  unreadCount: "notification:unread-count",
  orderStatus: "order:status",
} as const;

/** Handshake rejections that a fresh access token can fix; anything else (suspended, deleted) stays disconnected. */
const TOKEN_ERRORS = new Set(["Invalid token", "Token has expired", "Authentication token is required"]);

interface NotificationNewPayload {
  notification: CustomerNotification;
  unreadCount: number;
}

/** The Socket.IO server listens on the API origin, not under `/api/v1`. */
export function realtimeUrl(apiUrl: string = publicEnv.NEXT_PUBLIC_API_URL): string {
  return new URL(apiUrl).origin;
}

function isUnreadCount(value: unknown): value is { unreadCount: number } {
  return typeof value === "object" && value !== null && "unreadCount" in value && typeof value.unreadCount === "number";
}

function isNewNotification(value: unknown): value is NotificationNewPayload {
  if (!isUnreadCount(value) || !("notification" in value)) return false;
  const notification = value.notification;
  return typeof notification === "object" && notification !== null && "id" in notification && "title" in notification;
}

/**
 * Keeps the bell, the notifications page and the order pages live while the customer is signed in:
 * a new notification updates the unread count and shows a toast, and an order status change
 * refreshes the cached orders. The stored notifications stay the source of truth.
 */
export function useRealtimeNotifications() {
  const client = useQueryClient();
  const router = useRouter();
  const userId = useAuthStore((state) => (state.status === "authenticated" ? (state.user?.id ?? null) : null));

  useEffect(() => {
    if (!userId) return;

    let refreshTried = false;
    const socket = io(realtimeUrl(), {
      auth: (send) => send({ token: useAuthStore.getState().accessToken ?? "" }),
      transports: ["websocket", "polling"],
      withCredentials: true,
    });

    socket.on("connect", () => {
      refreshTried = false;
    });

    socket.on("connect_error", (error) => {
      // An active socket retries on its own; a rejected handshake needs a new token first.
      if (socket.active || refreshTried || !TOKEN_ERRORS.has(error.message)) return;
      refreshTried = true;
      refreshAccessToken()
        .then((token) => {
          if (token) socket.connect();
        })
        .catch(() => undefined);
    });

    socket.on(REALTIME_EVENTS.notificationNew, (payload: unknown) => {
      if (!isNewNotification(payload)) return;
      client.setQueryData(queryKeys.customer.unreadNotifications(), payload.unreadCount);
      void client.invalidateQueries({ queryKey: queryKeys.customer.notificationLists() });

      const { notification } = payload;
      // Order and refund-request notifications change the order page (status notes, refund status).
      if (notification.type === "ORDER_STATUS") void client.invalidateQueries({ queryKey: queryKeys.customer.orders() });
      const href = notificationHref(notification);
      toast.info(notification.title, {
        description: notification.message,
        ...(href && { action: { label: "View", onClick: () => router.push(href) } }),
      });
    });

    socket.on(REALTIME_EVENTS.unreadCount, (payload: unknown) => {
      if (!isUnreadCount(payload)) return;
      client.setQueryData(queryKeys.customer.unreadNotifications(), payload.unreadCount);
      void client.invalidateQueries({ queryKey: queryKeys.customer.notificationLists() });
    });

    socket.on(REALTIME_EVENTS.orderStatus, () => {
      void client.invalidateQueries({ queryKey: queryKeys.customer.orders() });
    });

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [client, router, userId]);
}
