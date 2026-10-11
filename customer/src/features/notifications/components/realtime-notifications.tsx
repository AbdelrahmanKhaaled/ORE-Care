"use client";

import { useRealtimeNotifications } from "@/features/notifications/hooks/use-realtime-notifications";

/** Mounted once inside the auth provider; renders nothing. */
export function RealtimeNotifications() {
  useRealtimeNotifications();
  return null;
}
