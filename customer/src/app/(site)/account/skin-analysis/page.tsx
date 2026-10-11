import type { Metadata } from "next";
import { Suspense } from "react";

import { RequireAuth } from "@/features/auth/components/route-guards";
import { SkinAnalysisPageSkeleton, SkinAnalysisView } from "@/features/skin-analysis/components/skin-analysis-view";

export const metadata: Metadata = {
  title: "AI skin analysis",
  robots: { index: false },
};

export default function SkinAnalysisPage() {
  return (
    <RequireAuth fallback={<SkinAnalysisPageSkeleton />}>
      <Suspense fallback={<SkinAnalysisPageSkeleton />}>
        <SkinAnalysisView />
      </Suspense>
    </RequireAuth>
  );
}
