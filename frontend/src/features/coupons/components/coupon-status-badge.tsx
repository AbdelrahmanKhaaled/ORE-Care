import { StatusBadge } from "@/design-system/components/badges";
import type { CouponStatus } from "../types/coupon.types";
import { COUPON_STATUS_HINT, COUPON_STATUS_LABEL } from "../utils/coupon-format";

const VARIANT: Record<CouponStatus, "active" | "pending" | "archived" | "cancelled" | "draft"> = {
  ACTIVE: "active",
  SCHEDULED: "pending",
  EXPIRED: "archived",
  EXHAUSTED: "cancelled",
  INACTIVE: "draft",
};

export function CouponStatusBadge({ status }: { status: CouponStatus }) {
  return (
    <StatusBadge variant={VARIANT[status]} title={COUPON_STATUS_HINT[status]}>
      {COUPON_STATUS_LABEL[status]}
    </StatusBadge>
  );
}
