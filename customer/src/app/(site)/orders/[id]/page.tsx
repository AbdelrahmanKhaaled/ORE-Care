import type { Metadata } from "next";

import { RequireAuth } from "@/features/auth/components/route-guards";
import { OrderDetailSkeleton, OrderDetailView } from "@/features/orders/components/order-detail-view";

export const metadata: Metadata = {
  title: "Order details",
  robots: { index: false },
};

export default async function OrderDetailPage({ params }: PageProps<"/orders/[id]">) {
  const { id } = await params;
  return (
    <RequireAuth fallback={<OrderDetailSkeleton />}>
      <OrderDetailView orderId={decodeURIComponent(id)} />
    </RequireAuth>
  );
}
