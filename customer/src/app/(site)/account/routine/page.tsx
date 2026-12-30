import type { Metadata } from "next";

import { RequireAuth } from "@/features/auth/components/route-guards";
import { RoutinePageSkeleton, RoutineView } from "@/features/skin-routine/components/routine-view";

export const metadata: Metadata = {
  title: "My Skin Routine",
  robots: { index: false },
};

export default function RoutinePage() {
  return (
    <RequireAuth fallback={<RoutinePageSkeleton />}>
      <RoutineView />
    </RequireAuth>
  );
}
