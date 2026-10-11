import { LoyaltyCustomerView } from "@/features/loyalty/components/loyalty-customer-view";

export default async function LoyaltyCustomerPage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  return <LoyaltyCustomerView userId={userId} />;
}
