import { describe, expect, it } from "vitest";
import { formatPointsDelta, loyaltyEntryLabel, toLoyaltyTransactionQuery } from "./loyalty-format";

describe("loyalty format", () => {
  it("signs point deltas", () => {
    expect(formatPointsDelta(80)).toBe("+80 points");
    expect(formatPointsDelta(-200)).toBe("-200 points");
    expect(formatPointsDelta(1)).toBe("+1 point");
    expect(formatPointsDelta(-1250)).toBe("-1,250 points");
  });

  it("labels each ledger entry", () => {
    expect(loyaltyEntryLabel({ type: "EARN", reversedType: null })).toBe("Order delivered");
    expect(loyaltyEntryLabel({ type: "REDEEM", reversedType: null })).toBe("Used on order");
    expect(loyaltyEntryLabel({ type: "REVERSAL", reversedType: "REDEEM" })).toBe("Points returned (order cancelled)");
    expect(loyaltyEntryLabel({ type: "REVERSAL", reversedType: "EARN" })).toBe("Earned points reversed");
  });

  it("builds whole-day UTC queries and drops empty filters", () => {
    expect(toLoyaltyTransactionQuery({ type: "", from: "", to: "" }, "  ")).toEqual({});
    expect(toLoyaltyTransactionQuery({ type: "EARN", from: "2026-10-01", to: "2026-10-02" }, " ORE-1 ")).toEqual({
      search: "ORE-1",
      type: "EARN",
      from: "2026-10-01T00:00:00.000Z",
      to: "2026-10-02T23:59:59.999Z",
    });
  });
});
