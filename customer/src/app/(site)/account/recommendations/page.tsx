import type { Metadata } from "next";

import { RequireAuth } from "@/features/auth/components/route-guards";
import { RecommendationsPageSkeleton, RecommendationsView } from "@/features/recommendations/components/recommendations-view";

export const metadata: Metadata = {
  title: "Suggestions for You",
  robots: { index: false },
};

export default function RecommendationsPage() {
  return (
    <RequireAuth fallback={<RecommendationsPageSkeleton />}>
      <RecommendationsView />
    </RequireAuth>
  );
}
