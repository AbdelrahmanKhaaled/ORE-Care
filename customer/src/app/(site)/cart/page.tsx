import type { Metadata } from "next";

import { RequireAuth } from "@/features/auth/components/route-guards";
import { CartSkeleton, CartView } from "@/features/cart/components/cart-view";
import { HomeJourney } from "@/features/home/components/home-journey";

export const metadata: Metadata = {
  title: "My cart",
  robots: { index: false },
};

export default function CartPage() {
  return (
    <>
      <RequireAuth fallback={<CartSkeleton />}>
        <CartView />
      </RequireAuth>
      <HomeJourney />
    </>
  );
}
