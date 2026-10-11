import type { Metadata } from "next";

import { RequireAuth } from "@/features/auth/components/route-guards";
import { CheckoutSkeleton, CheckoutView } from "@/features/checkout/components/checkout-view";

export const metadata: Metadata = {
  title: "Checkout",
  robots: { index: false },
};

export default function CheckoutPage() {
  return (
    <RequireAuth fallback={<CheckoutSkeleton />}>
      <CheckoutView />
    </RequireAuth>
  );
}
