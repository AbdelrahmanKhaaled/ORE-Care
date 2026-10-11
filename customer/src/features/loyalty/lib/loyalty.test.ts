import { describe, expect, it } from "vitest";

import { formatPoints, formatPointsDelta, transactionLabel } from "@/features/loyalty/lib/loyalty";

describe("loyalty formatting", () => {
  it("formats points with grouping and the right noun", () => {
    expect(formatPoints(1250)).toBe("1,250 points");
    expect(formatPoints(1)).toBe("1 point");
    expect(formatPoints(0)).toBe("0 points");
  });

  it("signs point changes", () => {
    expect(formatPointsDelta(80)).toBe("+80 points");
    expect(formatPointsDelta(-200)).toBe("-200 points");
    expect(formatPointsDelta(-1)).toBe("-1 point");
  });

  it("labels each kind of change", () => {
    expect(transactionLabel({ type: "EARN", reversedType: null })).toBe("Order delivered");
    expect(transactionLabel({ type: "REDEEM", reversedType: null })).toBe("Used on order");
    expect(transactionLabel({ type: "REVERSAL", reversedType: "EARN" })).toBe("Order reversal");
    expect(transactionLabel({ type: "REVERSAL", reversedType: "REDEEM" })).toBe("Points returned");
  });
});
