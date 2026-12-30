import { describe, expect, it } from "vitest";

import { notificationHref } from "@/features/notifications/lib/notifications";
import { ROUTINE_COPY } from "@/features/skin-routine/copy";
import { canAddDay, productsToBuy, weekdayName } from "@/features/skin-routine/lib/routine";
import { routine } from "@/test/routine-fixtures";

describe("routine helpers", () => {
  it("offers only days the approved frequency allows", () => {
    const everyOther = { frequency: "EVERY_OTHER_DAY", maxUsesPerWeek: null } as const;
    expect([0, 1, 2, 3, 4, 5, 6].filter((day) => canAddDay(everyOther, [0], day))).toEqual([0, 2, 3, 4, 5]); // Saturday touches Sunday
    const twice = { frequency: "WEEKLY_LIMIT", maxUsesPerWeek: 2 } as const;
    expect(canAddDay(twice, [1], 2)).toBe(true);
    expect(canAddDay(twice, [1, 4], 2)).toBe(false);
    expect(canAddDay(twice, [1, 4], 4)).toBe(true);
    expect(canAddDay({ frequency: "AS_NEEDED", maxUsesPerWeek: null }, [], 1)).toBe(false);
  });

  it("counts a product used twice once and leaves out owned ones", () => {
    expect(productsToBuy(routine())).toEqual(["p-wash", "p-serum"]);
  });

  it("names days in both languages", () => {
    expect([weekdayName(0, "en"), weekdayName(6, "en")]).toEqual(["Sunday", "Saturday"]);
    expect(weekdayName(0, "ar")).toBe("الأحد");
  });

  it("opens the routine from a reminder", () => {
    expect(notificationHref({ id: "n", type: "ROUTINE", title: "", message: "", data: { event: "ROUTINE_REMINDER" }, isRead: false, readAt: null, createdAt: "" } as never)).toBe("/account/routine");
  });

  it("has Arabic for every text", () => {
    const texts = (value: unknown): string[] =>
      typeof value === "string" ? [value] : typeof value === "function" ? [String((value as (a: number | string, b: number) => string)(3, 3))] : value && typeof value === "object" ? Object.values(value).flatMap(texts) : [];
    expect(texts(ROUTINE_COPY.ar)).toHaveLength(texts(ROUTINE_COPY.en).length);
    expect(texts(ROUTINE_COPY.ar).filter((text) => !/[\u0600-\u06ff]/.test(text))).toEqual(["3: 3"]); // "action: product"
  });
});
