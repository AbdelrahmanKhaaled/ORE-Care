import type { Metadata } from "next";

import { RequireAuth } from "@/features/auth/components/route-guards";
import { OrdersPageSkeleton, OrdersView } from "@/features/orders/components/orders-view";
import { scopeFromParam } from "@/features/orders/lib/orders";

export const metadata: Metadata = {
  title: "My orders",
  robots: { index: false },
};

export default async function OrdersPage({ searchParams }: PageProps<"/orders">) {
  const { tab } = await searchParams;
  return (
    <RequireAuth fallback={<OrdersPageSkeleton />}>
      <OrdersView initialScope={scopeFromParam(tab)} />
    </RequireAuth>
  );
}
