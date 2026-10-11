import { CouponEditView } from "@/features/coupons/components/coupon-editor-views";

export default async function EditCouponPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CouponEditView id={id} />;
}
