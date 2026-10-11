import { CouponDetailView } from "@/features/coupons/components/coupon-detail-view";

export default async function CouponPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CouponDetailView id={id} />;
}
