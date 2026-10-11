import type { Metadata } from "next";

import { AccountOverview, AccountOverviewSkeleton } from "@/features/account/components/account-overview";
import { RequireAuth } from "@/features/auth/components/route-guards";

export const metadata: Metadata = {
  title: "My account",
  robots: { index: false },
};

export default function AccountPage() {
  return (
    <div className="container-page py-10 sm:py-14">
      <RequireAuth fallback={<AccountOverviewSkeleton />}>
        <AccountOverview />
      </RequireAuth>
    </div>
  );
}
