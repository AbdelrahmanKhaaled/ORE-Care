import type { Metadata } from "next";

import { RequireAuth } from "@/features/auth/components/route-guards";
import { NotificationsPageSkeleton, NotificationsView } from "@/features/notifications/components/notifications-view";

export const metadata: Metadata = {
  title: "Notifications",
  robots: { index: false },
};

export default function NotificationsPage() {
  return (
    <RequireAuth fallback={<NotificationsPageSkeleton />}>
      <NotificationsView />
    </RequireAuth>
  );
}
