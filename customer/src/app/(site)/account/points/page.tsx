import type { Metadata } from "next";

import { RequireAuth } from "@/features/auth/components/route-guards";
import { LoyaltyPageSkeleton, LoyaltyView } from "@/features/loyalty/components/loyalty-view";

export const metadata: Metadata = {
  title: "Loyalty points",
  robots: { index: false },
};

export default function LoyaltyPointsPage() {
  return (
    <RequireAuth fallback={<LoyaltyPageSkeleton />}>
      <LoyaltyView />
    </RequireAuth>
  );
}
