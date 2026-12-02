import { describe, expect, it } from "vitest";

import { getOrderActions } from "./order-status";

const targets = (...args: Parameters<typeof getOrderActions>) => getOrderActions(...args).map((action) => action.target);

describe("getOrderActions", () => {
  it("offers cancellation for PENDING orders", () => {
    expect(targets("PENDING")).toContain("CANCELLED");
  });

  it("offers an INBUCO cancellation for CONFIRMED and PREPARING orders, explaining that INBUCO is asked first", () => {
    for (const status of ["CONFIRMED", "PREPARING"] as const) {
      const cancel = getOrderActions(status, "DELIVERY").find((action) => action.target === "CANCELLED");
      expect(cancel?.confirmDescription).toMatch(/INBUCO is asked to cancel the order first/);
    }
  });

  it("never offers cancellation once the goods left the store or the order finished", () => {
    for (const status of ["READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "DELIVERED", "PICKED_UP", "CANCELLED"] as const) {
      expect(targets(status, status === "READY_FOR_PICKUP" ? "PICKUP" : "DELIVERY")).not.toContain("CANCELLED");
    }
  });
});
