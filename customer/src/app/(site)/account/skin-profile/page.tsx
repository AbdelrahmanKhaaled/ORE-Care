import type { Metadata } from "next";

import { RequireAuth } from "@/features/auth/components/route-guards";
import { SkinPageSkeleton, SkinProfileView } from "@/features/skin-profile/components/skin-profile-view";

export const metadata: Metadata = {
  title: "Skin Profile",
  robots: { index: false },
};

export default function SkinProfilePage() {
  return (
    <RequireAuth fallback={<SkinPageSkeleton page="profile" />}>
      <SkinProfileView />
    </RequireAuth>
  );
}
