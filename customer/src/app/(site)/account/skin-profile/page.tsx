import type { Metadata } from "next";

import { RequireAuth } from "@/features/auth/components/route-guards";
import { SkinProfilePageSkeleton, SkinProfileView } from "@/features/skin-profile/components/skin-profile-view";

export const metadata: Metadata = {
  title: "Skin profile",
  robots: { index: false },
};

export default function SkinProfilePage() {
  return (
    <RequireAuth fallback={<SkinProfilePageSkeleton />}>
      <SkinProfileView />
    </RequireAuth>
  );
}
