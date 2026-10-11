import type { Metadata } from "next";

import { RequireAuth } from "@/features/auth/components/route-guards";
import { OrderSuccessSkeleton, OrderSuccessView } from "@/features/checkout/components/order-success-view";

export const metadata: Metadata = {
  title: "Order placed",
  robots: { index: false },
};

export default async function OrderSuccessPage({ params }: PageProps<"/checkout/success/[orderId]">) {
  const { orderId } = await params;
  return (
    <RequireAuth fallback={<OrderSuccessSkeleton />}>
      <OrderSuccessView orderId={decodeURIComponent(orderId)} />
    </RequireAuth>
  );
}
