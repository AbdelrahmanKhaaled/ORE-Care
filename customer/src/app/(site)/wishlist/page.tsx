import type { Metadata } from "next";

import { RequireAuth } from "@/features/auth/components/route-guards";
import { HomeFeatured } from "@/features/home/components/home-featured";
import { WishlistPageSkeleton, WishlistView } from "@/features/wishlist/components/wishlist-view";

export const metadata: Metadata = {
  title: "My wishlist",
  robots: { index: false },
};

export default function WishlistPage() {
  return (
    <>
      <RequireAuth fallback={<WishlistPageSkeleton />}>
        <WishlistView />
      </RequireAuth>
      <div className="flex flex-col gap-14 py-12 sm:gap-20 sm:py-16">
        <HomeFeatured />
      </div>
    </>
  );
}
