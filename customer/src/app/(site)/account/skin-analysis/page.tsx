import type { Metadata } from "next";
import { Suspense } from "react";

import { RequireAuth } from "@/features/auth/components/route-guards";
import { SkinAnalysisView } from "@/features/skin-analysis/components/skin-analysis-view";
import { SkinPageSkeleton } from "@/features/skin-profile/components/skin-profile-view";

export const metadata: Metadata = {
  title: "Skin Analysis",
  robots: { index: false },
};

export default function SkinAnalysisPage() {
  return (
    <RequireAuth fallback={<SkinPageSkeleton page="analysis" />}>
      <Suspense fallback={<SkinPageSkeleton page="analysis" />}>
        <SkinAnalysisView />
      </Suspense>
    </RequireAuth>
  );
}
